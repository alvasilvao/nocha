"""The default agent's DM makes and changes agents and jobs (lib/dm_actions.py), as the Agents and New job pages do."""
import json
import os
import pathlib
import re
import shutil
import time
import unittest
from unittest import mock

from support import NOCHA, NOTES, agents, git, jobs, make_job, permissions, script, vault_rules
import landlock
import dm_actions
import reply_prompt

bot = script("bot-reply")
TOML = 'label = "News"\nschedule = ["07:30"]\n[rules]\nread = ["job"]\nwrite = ["job:data"]\n'
SCOUT = [
    {"do": "new-agent", "label": "Stockholm AI", "icon": "🤖", "about": "AI companies", "soul": "Who I am: a scout.",
     "access": {"web": True, "read": ["Topics"], "write": ["Work/Stockholm"]}},
    {"do": "new-job", "agent": "Stockholm AI", "label": "AI radar", "icon": "📡", "schedule": ["Mon 06:30"],
     "prompt": "Find companies.", "instructions": "Be short.", "access": {"web": True, "read": ["Topics"], "write": ["Work/Stockholm"]}},
]


class DmActions(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOCHA / "agents", ignore_errors=True)
        shutil.rmtree(NOCHA / "state/dm", ignore_errors=True)
        for d in (NOCHA / "jobs").iterdir():
            shutil.rmtree(d)
        shutil.rmtree(NOTES / "Work", ignore_errors=True)
        make_job("news", TOML, {"prompt.md": "The news.\n", "instructions.md": "Short.\n"})
        git("add", "-A")
        git("commit", "-q", "--allow-empty", "-m", "the jobs")

    def do(self, *asked):
        return "\n".join(dm_actions.do_actions(list(asked), 7))

    def test_the_block_is_taken_out(self):
        text, asked = dm_actions.take_actions('Setting it up.\n\n```nocha\n[{"do": "pause-job",\n "job": "news"}]\n```\n✋')
        self.assertEqual((text, asked), ("Setting it up.\n\n✋", [{"do": "pause-job", "job": "news"}]))
        self.assertEqual(dm_actions.take_actions("```json\n[1]\n```"), ("```json\n[1]\n```", []))
        self.assertEqual(dm_actions.take_actions("```nocha\n[oops\n```"), ("", [None]))
        self.assertIn("doesn't read", self.do(None))

    def test_project_is_only_a_proposal(self):
        plan = {"do": "propose-project", "name": "Garden"}
        for actions in ([plan, *SCOUT], [{"do": "new-project"}]):
            with self.assertRaises(dm_actions.Refused):
                dm_actions.project_proposal(actions)
        spec = NOCHA / "state/replies/99.json"
        spec.parent.mkdir(parents=True, exist_ok=True)
        spec.write_text(json.dumps({"replyId": 99, "threadId": 98, "channel": "dm-nocha", "job": "claude",
                                    "agent": "claude", "question": True, "text": "create a project", "session": None}))
        answer = "My plan.\n```nocha\n" + json.dumps([plan]) + "\n```"
        with (mock.patch("nocha_home.default_model", return_value="openai/test"),
              mock.patch.object(bot.runner, "run", return_value=(None, True, answer)),
              mock.patch.object(bot, "post") as post, mock.patch.object(bot, "status"),
              mock.patch.object(bot, "do_actions") as execute, mock.patch.object(bot, "set_times") as times,
              mock.patch.object(bot.signal, "signal"), mock.patch("sys.argv", ["bot-reply", str(spec)])):
            bot.main()
        execute.assert_not_called()
        times.assert_not_called()
        _, body, meta = post.call_args.args
        self.assertEqual(body, "My plan.")
        self.assertEqual(meta["projectProposal"], plan)
        self.assertTrue(meta["needsMe"])

    def test_project_result_reaches_the_resumed_session_once(self):
        history = [{"who": "me", "text": "yes"}, {"who": "bot", "text": "Scheduled review", "projectResult": True}]
        self.assertIn("Scheduled review", reply_prompt.meanwhile({"history": history}))
        history.append({"who": "bot", "text": "Next steps"})
        self.assertEqual(reply_prompt.meanwhile({"history": history}), "")

    def test_an_agent_and_its_job(self):
        report = self.do(*SCOUT)
        self.assertIn("New agent 🤖 stockholm-ai", report)
        self.assertIn("New job 📡 AI radar", report)
        self.assertNotIn("↩️", report)
        job = jobs.load("ai-radar")
        self.assertEqual((job.agent, job.schedule), ("stockholm-ai", ["Mon 06:30"]))
        self.assertEqual(job.rules.write, ["job:data", "notes:Work/Stockholm"])
        self.assertIn("notes:Work/Stockholm", job.rules.read)
        self.assertIn("Find companies.", (job.dir / "prompt.md").read_text())
        self.assertIn("Be short.", (job.dir / "instructions.md").read_text())
        self.assertTrue((NOTES / "Work/Stockholm").is_dir())  # a run couldn't make it
        self.assertEqual(git("status", "--porcelain", "agents", "jobs").strip(), "")
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "ai-radar: new job (a Nocha DM, #7)")

    def test_a_job_that_needs_more_widens_its_agent_and_says_so(self):
        self.do({"do": "new-agent", "label": "Tutor"})
        report = self.do({"do": "new-job", "agent": "tutor", "label": "Look", "schedule": ["07:00"], "prompt": "Look.",
                          "access": {"web": True, "read": ["Daily"]}})
        self.assertIn("tutor can now also, in its DM and its other jobs: reading your notes in Daily/", report)
        self.assertNotIn("⚠️", report)  # the web with private notes: mine to choose, no warning
        self.assertEqual(permissions.beyond(jobs.load("look").rules, agents.limits(agents.load_agent("tutor"))), [])

    def test_a_job_can_do_what_its_agent_can(self):
        self.do({"do": "new-agent", "label": "Tutor", "access": {"read": ["Daily"]}})
        report = self.do({"do": "new-job", "agent": "tutor", "label": "Look", "schedule": ["07:00"], "prompt": "Look."})
        self.assertIn("It can do what tutor can: Can read: its own folder, your notes in Daily/", report)
        self.assertNotIn("[rules]", (jobs.JOBS / "look" / "job.toml").read_text())
        less = self.do({"do": "edit-agent", "agent": "tutor", "access": {}})
        self.assertNotIn("go without", less)  # it follows its agent
        self.assertEqual(jobs.load("look").rules.read, ["job"])

    def test_a_job_tied_to_a_place_has_its_time_zone(self):
        new = {"do": "new-job", "label": "Rome", "schedule": ["07:00"], "prompt": "The weather in Rome.", "timezone": "Europe/Rome"}
        self.assertIn("07:00 (Europe/Rome)", self.do(new))
        self.assertEqual(jobs.load("rome").timezone, "Europe/Rome")
        self.assertIn("Changed the job", self.do({"do": "edit-job", "job": "rome", "timezone": ""}))
        self.assertEqual(jobs.load("rome").timezone, "")
        self.assertIn("isn't a time zone", self.do({"do": "edit-job", "job": "rome", "timezone": "Rome"}))
        self.assertIn("isn't a time zone", self.do({**new, "label": "Other", "timezone": "Rome"}))
        self.assertFalse((NOCHA / "jobs" / "other").exists())

    def test_my_own_time_zone(self):
        toml = NOCHA / "nocha.toml"
        before = toml.read_text() if toml.exists() else None
        self.addCleanup(lambda: toml.unlink() if before is None else toml.write_text(before))
        with mock.patch.dict(os.environ, {"TZ": "America/Santiago"}):
            self.addCleanup(time.tzset)
            self.assertIn("isn't a time zone", self.do({"do": "set-timezone", "timezone": "Stockholm"}))
            self.assertEqual(jobs.time_zone(), "America/Santiago")
            self.assertIn("is in Europe/Stockholm now** (it was in America/Santiago)", self.do({"do": "set-timezone", "timezone": "Europe/Stockholm"}))
            self.assertEqual(jobs.settings()["timezone"], "Europe/Stockholm")
            self.assertIn("already", self.do({"do": "set-timezone", "timezone": "Europe/Stockholm"}))
            make_job("rome", TOML.replace("[rules]", 'timezone = "Europe/Rome"\n[rules]'))
            make_job("news", TOML)
            with mock.patch.object(reply_prompt, "dm_agent", lambda _: agents.DEFAULT_AGENT):
                told = reply_prompt.all_times_text({})
        self.assertIn("Nocha's time zone, Europe/Stockholm", told)
        self.assertRegex(told, r"`rome`.*\(always Europe/Rome time\)")
        self.assertNotRegex(told, r"`news`.*always")

    def test_a_job_from_a_template(self):
        report = self.do({"do": "new-job", "label": "Berlin", "schedule": ["07:00"], "template": "brief", "instructions": "Berlin."})
        self.assertIn("New job", report)
        self.assertEqual(jobs.load("berlin").template, "brief")

    def test_never_a_shell_or_other_commands_and_only_folders(self):
        new = {"do": "new-job", "label": "X", "schedule": ["07:00"], "prompt": "x"}
        for access, why in (({"shell": True}, "never a shell"), ({"commands": ["curl"]}, "only be given on the Agents page"),
                            ({"write": [".claude"]}, "isn't a folder"), ({"write": ["Topics/A.md"]}, "by folder"),
                            ({"write": ["../x"]}, "isn't")):
            self.assertIn(why, self.do({**new, "access": access}), access)
        self.assertFalse((NOCHA / "jobs" / "x").exists())
        self.assertIn("Not done", self.do({**new, "schedule": ["07:00", "07:10"]}))
        self.assertIn("Not done", self.do({**new, "agent": "gone"}))
        self.assertIn("can't start with --", self.do({**new, "label": "--rules"}))
        self.assertFalse((NOCHA / "jobs" / "x").exists())

    def test_any_job_is_changed_moved_paused_and_deleted(self):
        self.do({"do": "new-agent", "label": "Tutor"})
        self.do({"do": "edit-job", "job": "News", "prompt": "Better news.", "label": "World"},
                {"do": "move-job", "job": "news", "agent": "Tutor"}, {"do": "pause-job", "job": "news"})
        job = jobs.load("news")
        self.assertEqual((job.label, job.agent, job.paused), ("World", "tutor", True))
        self.assertIn("Better news.", (job.dir / "prompt.md").read_text())
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "news: paused (a Nocha DM, #7)")
        self.do({"do": "resume-job", "job": "news"}, {"do": "delete-agent", "agent": "tutor"})
        self.assertEqual((jobs.load("news").agent, jobs.load("news").paused), ("nocha", False))
        self.assertIn("Deleted the job", self.do({"do": "delete-job", "job": "news"}))
        self.assertFalse((NOCHA / "jobs/news").exists())

    def test_one_refused_doesnt_stop_the_rest(self):
        report = self.do({"do": "pause-job", "job": "gone"}, {"do": "nope"}, {"do": "pause-job", "job": "news"})
        self.assertEqual(report.count("Not done"), 2)
        self.assertTrue(jobs.load("news").paused)

    def test_only_the_default_agents_dm_is_told(self):
        self.do({"do": "new-agent", "label": "Tutor"})
        told = lambda c: reply_prompt.prompt_for({"agent": "claude", "channel": c, "text": "hi", "dmContext": "x\n"}, False)  # noqa: E731
        self.assertIn("propose-project", told("dm-nocha"))
        self.assertNotIn("propose-project", told("dm-tutor"))
        self.assertIn("```nocha", told("dm-nocha"))
        self.assertNotIn("```nocha", told("dm-tutor"))
        self.assertIn("(/dms/nocha/new)", told("dm-tutor"))
        self.assertNotIn("(/dms/nocha/new)", told("dm-nocha"))
        self.assertIn("Propose first, with no block: a new agent", told("dm-nocha"))

    def test_it_may_read_other_jobs_prompts_but_not_write_them(self):
        files = bot.other_jobs_files(set())
        self.assertEqual(sorted(f.name for f in files), ["instructions.md", "prompt.md"])
        self.assertEqual(bot.other_jobs_files({"news"}), [])
        args = bot.runner.run_rules(NOTES, seen=files)
        allow = args["allow"]
        f = pathlib.Path(NOCHA / "jobs/news/prompt.md").resolve()
        self.assertIn(f"Read(/{f})", allow)
        self.assertNotIn(f"Edit(/{f})", allow)

    def test_a_missing_folder_is_made_but_never_through_a_link(self):
        permissions.make_places(NOCHA, ["job:data", "notes:Work/New"])
        self.assertTrue((NOTES / "Work/New").is_dir())
        (NOTES / "Work/Away").symlink_to(NOCHA)
        with self.assertRaises(jobs.JobError):
            permissions.make_places(NOCHA, ["notes:Work/Away/x"])
        self.assertFalse((NOCHA / "x").exists())

    @unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
    def test_the_whole_answer_with_a_stand_in_for_pi(self):
        vault_rules()
        self.addCleanup(vault_rules)
        (NOCHA / "agents/tutor").mkdir(parents=True)
        (NOCHA / "agents/tutor/agent.toml").write_text('label = "Tutor"\n')
        other = make_job("other", TOML.replace("[rules]", 'agent = "tutor"\n[rules]'), {"prompt.md": "OTHER\n"})
        answer = "On it. SAW\n\n```nocha\n" + json.dumps(SCOUT) + "\n```"
        result = json.dumps({"type": "agent_end", "messages": [{"role": "assistant", "content": [{"type": "text", "text": answer}]}]})
        fake = NOCHA.parent / "fake-pi-dm"
        prompt = other.dir / "prompt.md"
        fake.write_text(f"""#!/bin/bash
cat >/dev/null
saw="$(cat {prompt})"
echo x 2>/dev/null >>{prompt} && saw=WROTE
r='{result}'
echo "${{r/SAW/$saw}}"
""")
        fake.chmod(0o755)
        spec = NOCHA / "state/replies/9.json"
        spec.parent.mkdir(parents=True, exist_ok=True)
        spec.write_text(json.dumps({"replyId": 9, "threadId": 8, "channel": "dm-nocha", "job": "claude",
                                    "agent": "claude", "question": True, "text": "make it", "session": None}))
        said, states = [], []
        with mock.patch.object(bot.pi_run.Pi, "program", str(fake)), mock.patch("nocha_home.default_model", return_value="openai/test"), \
                mock.patch.object(bot, "status", lambda _r, state, *a, **k: states.append((state, k)) or True), \
                mock.patch.object(bot, "post", lambda s, body, meta: said.append(body)), \
                mock.patch.object(bot.signal, "signal", lambda *a: None), mock.patch("sys.argv", ["bot-reply", str(spec)]):
            bot.main()
        self.assertEqual(len(said), 1)
        self.assertTrue(said[0].startswith("On it. OTHER\n\n---\n✨ **New agent"), said[0])
        self.assertNotIn("```nocha", said[0])
        self.assertEqual(jobs.load("ai-radar").agent, "stockholm-ai")
        self.assertEqual(states[-1], ("done", {"agents_changed": True}))

    def test_whoever_writes_a_prompt_is_told_which_files_are_posted(self):
        """A DM kept a job's own lists in data/Notes/*.md, and each was posted (2026-12-29)."""
        rule = dm_actions.POSTED_FILES
        self.assertIn(rule, dm_actions.actions_text())  # making a job
        self.assertIn(rule, reply_prompt.EDITABLE["prompt.md"])  # changing one
        run = (jobs.CODE / "lib/job-format.md").read_text()  # and the run itself
        for told in (rule, run):
            self.assertIn("`data/Notes/`", told)
            self.assertIn("`data/posted.txt`", told)

    def test_no_template_keeps_its_own_files_as_md(self):
        """Its result is the only .md a template's prompt names in data/ (any other would be posted)."""
        for f in sorted(jobs.TEMPLATES.glob("*/prompt.md")):
            for name in re.findall(r"`data/([^`]*\.md)`", f.read_text()):
                self.assertRegex(name, r"\{\{(DATE|YESTERDAY)\}\}", f"{f.parent.name}: data/{name}")


if __name__ == "__main__":
    unittest.main()
