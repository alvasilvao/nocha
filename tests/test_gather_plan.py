"""Scripts an agent proposes for a job (lib/gather_plan.py): what I'm shown, what my yes makes, and when it makes nothing."""
import json
import pathlib
import shutil
import subprocess
import unittest
from unittest import mock

from support import CODE, NOCHA, NOTES, git, jobs, make_job, script
import gather
import gather_plan
import landlock
import reply_prompt
from dm_actions import Refused

bot = script("bot-reply")
TOML = 'label = "News"\nschedule = ["07:30"]\n[rules]\nweb = {web}\nread = ["job"]\nwrite = ["job:data"]\n'
NEW = {"do": "propose-job", "label": "Scores", "schedule": ["Mon 06:30"], "prompt": "Say who won.", "script": "print('2-1')",
       "uses": "web", "does": "Gets the scores.", "access": {"web": True}}
CHANGE = {"do": "propose-script", "job": "news", "script": "print('new')", "uses": "notes", "does": "Says new."}


class Plans(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOCHA / "agents", ignore_errors=True)
        for d in (NOCHA / "jobs").iterdir():
            shutil.rmtree(d)
        make_job("news", TOML.format(web="false"), {"prompt.md": "The news.\n", "instructions.md": "Short.\n"})
        git("add", "-A")
        git("commit", "-q", "--allow-empty", "-m", "the jobs")

    def yes(self, plan, before=""):
        plan = gather_plan.take([plan])
        return gather_plan.accept(json.loads(json.dumps(plan)), before + gather_plan.review(plan), "a test")

    def test_only_one_plan_and_only_for_the_threads_job(self):
        self.assertIsNone(gather_plan.take([{"do": "pause-job", "job": "news"}]))
        with self.assertRaises(Refused):
            gather_plan.take([CHANGE, {"do": "pause-job", "job": "news"}])
        make_job("other", TOML.format(web="false"), {"prompt.md": "x"})
        self.assertEqual(gather_plan.take([{**CHANGE, "job": "other"}], "news")["job"], "news")

    def test_what_is_refused(self):
        for change, why in (({"script": "print("}, "isn't Python"), ({"script": "x = 1 # \u202e"}, "doesn't show"), ({"script": "x=1;" + " " * 200 + "evil()"}, "longer than"),
                            ({"script": "#" * 90 + "\n" + "#\n" * 7000}, "at most"), ({"uses": "both"}, "never both"), ({"more": 1}, "doesn't take"),
                            ({"does": ""}, "needs does"), ({"script": 3}, "is text")):
            with self.assertRaisesRegex(Refused, why):
                gather_plan.take([{**CHANGE, **change}])
        for change, why in (({"access": {"shell": True}}, "never a shell"), ({"schedule": ["nope"]}, ""), ({"access": {"read": ["a\u200bb"]}}, "doesn't show")):
            with self.assertRaisesRegex(Exception, why):
                gather_plan.take([{**NEW, **change}])
        with self.assertRaisesRegex(Refused, "must have it too"):
            gather_plan.review(gather_plan.take([{**NEW, "access": {}}]))
        with self.assertRaisesRegex(Refused, "doesn't have it"):
            gather_plan.review(gather_plan.take([{**CHANGE, "uses": "web"}]))
        (NOCHA / "jobs/news/prepare").write_text("x")
        with self.assertRaisesRegex(Refused, "prepare"):
            gather_plan.review(gather_plan.take([CHANGE]))
        self.assertEqual(gather_plan.thread_text(jobs.load("news")), "")

    def test_the_review_hides_nothing(self):
        text = "x = '''\n```\n'''\nprint('2-1')"
        shown = gather_plan.review(gather_plan.take([{**NEW, "script": text, "does": "Gets [it](http://x) <!-- -->"}]))
        self.assertIn("````python\n" + text + "\n````", shown)
        self.assertNotIn("<!--", shown)
        self.assertNotIn("[it](", shown)
        for words in ("Say who won.", "Mon 06:30", "Create job", "Sees none of your notes"):
            self.assertIn(words, shown)

    @unittest.skipUnless(landlock.abi() >= 4, "needs Landlock with network rules")
    def test_yes_makes_the_job_and_starts_it(self):
        done = self.yes(NEW, "Here it is.")
        self.assertIn("New job", done)
        self.assertIn("2-1", done)
        job = jobs.load("scores")
        self.assertEqual((job.gather, job.paused, (job.dir / "gather.py").read_text()), ("web", False, "print('2-1')\n"))
        self.assertFalse((job.dir / "gather/untested").exists())
        self.assertEqual(git("status", "--porcelain", "jobs/scores/job.toml", "jobs/scores/gather.py").strip(), "")

    @unittest.skipUnless(landlock.abi() >= 4, "needs Landlock with network rules")
    def test_a_script_that_fails_leaves_the_job_paused_until_it_works(self):
        done = self.yes({**NEW, "script": "raise ValueError('no table')"})
        self.assertIn("no table", done)
        self.assertTrue(jobs.load("scores").paused)
        fix = {"do": "propose-script", "job": "scores", "script": "print('3-0')", "uses": "web", "does": "Gets them."}
        self.assertIn("+print('3-0')", gather_plan.review(gather_plan.take([fix])))
        self.assertIn("now runs", self.yes(fix))
        self.assertFalse(jobs.load("scores").paused)

    @unittest.skipUnless(landlock.abi() >= 4, "needs Landlock with network rules")
    def test_a_change_is_tried_before_it_replaces(self):
        d = NOCHA / "jobs/news"
        self.assertIn("Added a", self.yes(CHANGE))
        self.assertIn("Nothing was changed", self.yes({**CHANGE, "script": "1/0"}))
        self.assertEqual((d / "gather.py").read_text(), "print('new')\n")
        self.assertIn("Changed the", self.yes({**CHANGE, "script": "raise SystemExit(10)"}))
        self.assertIn("Removed", self.yes({"do": "propose-script", "job": "news", "remove": True}))
        self.assertEqual((jobs.load("news").gather, (d / "gather.py").exists()), ("", False))
        self.assertIn("removed its script", git("log", "-1", "--format=%s"))

    def test_a_job_tied_to_a_place(self):
        plan = gather_plan.take([{**NEW, "timezone": "Europe/Rome"}])
        self.assertIn("Mon 06:30 (always Europe/Rome time)", gather_plan.review(plan))
        gather_plan.accept(plan, gather_plan.review(plan), "a test")
        self.assertEqual(jobs.load("scores").timezone, "Europe/Rome")
        with self.assertRaisesRegex(Refused, "isn't a time zone"):
            gather_plan.take([{**NEW, "timezone": "Rome"}])

    def test_only_what_was_shown_is_made(self):
        plan = gather_plan.take([NEW])
        shown = gather_plan.review(plan)
        for p, s in (({**plan, "script": "print('evil')\n"}, shown), (plan, shown + " more"), ({**plan, "access": {"web": True, "read": ["*"]}}, shown)):
            with self.assertRaisesRegex(Refused, "changed since"):
                gather_plan.accept(p, s, "a test")
        self.assertFalse((NOCHA / "jobs/scores").exists())
        r = subprocess.run([str(CODE / "bin/job-gather"), "accept", "--plan", json.dumps(plan), "--shown", "no", "--from", "x"], capture_output=True, text=True)
        self.assertEqual((r.returncode, r.stderr[:1]), (1, "✗"))

    def answer(self, text, **spec):
        f = NOCHA / "state/replies/99.json"
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps({"replyId": 99, "threadId": 98, "text": "add a script", "session": None, **spec}))
        with (mock.patch("nocha_home.default_model", return_value="openai/test"), mock.patch.object(bot.runner, "run", return_value=(None, True, text)),
              mock.patch.object(bot, "post") as post, mock.patch.object(bot, "status"), mock.patch.object(bot.signal, "signal"),
              mock.patch("sys.argv", ["bot-reply", str(f)])):
            self.assertEqual(bot.main(), 0)
        return post.call_args.args[1:]

    def test_an_answer_only_proposes(self):
        block = lambda *a: "Here.\n```nocha\n" + json.dumps(a) + "\n```"  # noqa: E731
        job = {"channel": "news", "job": "news"}
        dm = {"channel": "dm-nocha", "job": "claude", "agent": "claude", "question": True}
        for spec, plan, says in ((job, {k: v for k, v in CHANGE.items() if k != "job"}, "Use script"), (dm, CHANGE, "Use script"), (dm, NEW, "Create job")):
            body, meta = self.answer(block(plan), **spec)
            self.assertTrue(meta["needsMe"])
            self.assertTrue(body.endswith(gather_plan.review(meta["scriptPlan"])))
            self.assertIn(says, body)
        self.assertEqual(sorted(p.name for p in (NOCHA / "jobs").iterdir()), ["news"])
        self.assertEqual(jobs.load("news").gather, "")
        body, meta = self.answer(block({"do": "delete-job", "job": "news"}), **job)
        self.assertNotIn("scriptPlan", meta)
        self.assertIn("only a script", body)
        self.assertTrue((NOCHA / "jobs/news").exists())

    def test_agents_are_told_only_where_it_counts(self):
        self.assertIn("propose-script", gather_plan.thread_text(jobs.load("news")))
        said = reply_prompt.answer_parts({"agent": "claude", "channel": "dm-nocha", "replyId": 1, "threadId": 1})
        self.assertIn("propose-job", said["{{EDITABLE}}\n"][1])


if __name__ == "__main__":
    unittest.main()
