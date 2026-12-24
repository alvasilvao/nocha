"""lib/access.py: nothing gets both the web and all the notes, but the default agent's DM; and the words the
Permissions page shows are what the code does."""
import json
import os
import shutil
import subprocess
import unittest
from unittest import mock

from support import CODE, NOCHA, NOTES, make_job, script, vault_rules  # first: it sets where things are

import access
import claude_run
import jobs
import landlock

bot = script("bot-reply")

WEB = ("WebSearch", "WebFetch")
SID = "0b7c1d52-5a4e-4a7e-9a52-0c1f0d3b1a11"


def agent(name, limits, dm=""):
    a = NOCHA / "agents" / name
    a.mkdir(parents=True, exist_ok=True)
    (a / "agent.toml").write_text(f'label = "{name.title()}"\nicon = "🎓"\n' + (f'dm = "{dm}"\n' if dm else ""))
    (a / "limits.toml").write_text(limits)
    return jobs.load_agent(name)


def lim(web, read, write=("job",)):
    return f"web = {str(web).lower()}\nread = {json.dumps(['job', *read])}\nwrite = {json.dumps(list(write))}\n"


class Base(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOCHA / "agents", ignore_errors=True)
        self.addCleanup(shutil.rmtree, NOCHA / "agents", True)
        vault_rules(["Read(./**)", "Edit(./**)", *WEB], ["Edit(./Jobs/**)"])
        self.addCleanup(vault_rules)
        for d in ("Study", "Private", "DMs/Tutor"):
            (NOTES / d).mkdir(parents=True, exist_ok=True)
            self.addCleanup(shutil.rmtree, NOTES / d.split("/")[0], True)


class Rule(Base):
    def test_both_cant_be_made(self):
        for all_notes, read, write in ((True, [], []), (False, [NOTES], []), (False, [], [NOTES])):
            with self.assertRaises(jobs.JobError):
                access.Access(True, all_notes, read, write, [])
        access.Access(True, True, [NOTES], [], [], exception=True)

    def test_a_job(self):
        for web in (True, False):
            job = make_job("j", f"[rules]\n{lim(web, ['notes:Study'], ['job:data'])}", {"prompt.md": "p"})
            run, thread = access.run(job), access.thread(job)
            self.assertEqual((run.web, run.all_notes, run.write), (web, False, jobs.notes_places(job)))
            self.assertIn(NOTES / "Study", run.read)
            self.assertEqual((thread.web, thread.all_notes, thread.hides), (web, not web, web))

    def test_a_dm(self):
        own = [NOTES / "DMs" / "Tutor"]
        may = access.dm(agent("tutor", lim(True, ["notes:Study"])), own)
        self.assertEqual((may.web, may.all_notes, may.read, may.hides), (True, False, [NOTES / "Study", *own], True))
        may = access.dm(agent("tutor", lim(False, ["notes:Study"])), own)
        self.assertEqual((may.web, may.all_notes, may.hides), (False, True, False))

    def test_a_dm_whose_limits_have_both_keeps_one(self):
        both = lim(True, ["notes", "notes:Study"], ["job", "notes"])
        may = access.dm(agent("tutor", both))
        self.assertEqual((may.web, may.all_notes), (False, True))
        may = access.dm(agent("tutor", both, dm="web"))
        self.assertEqual((may.web, may.all_notes, may.read, may.write), (True, False, [NOTES / "Study"], []))
        self.assertTrue(access.dm_words(jobs.load_agent("tutor"))["choice"])
        with self.assertRaises(jobs.JobError):
            agent("tutor", both, dm="both")

    def test_the_default_agent_is_the_only_exception(self):
        may = access.dm(jobs.load_agent("assistant"))
        self.assertEqual((may.web, may.all_notes, may.exception), (True, True, True))
        self.assertFalse(access.dm(agent("tutor", lim(True, ["notes"]))).exception)

    def test_no_job_with_the_web_names_a_private_folder(self):
        self.assertIn("People", jobs.PRIVATE)
        for place in ("notes:{daily}", "notes:People", "notes:people/Ann", "notes:Archive", "notes:{jobs}/General", "notes:{dms}"):
            for read, write in (([place], ["job:data"]), ([], ["job:data", place])):
                with self.assertRaisesRegex(jobs.JobError, "Use two jobs"):
                    make_job("j", f"[rules]\n{lim(True, read, write)}")
                make_job("j", f"[rules]\n{lim(False, read, write)}")
        make_job("j", f"[rules]\n{lim(True, ['notes:Study', 'notes:Peoples'])}")
        with mock.patch.object(jobs, "PRIVATE", ["Study/Private"]):
            for place in ("notes:Study", "notes:Study/Private/x"):  # one that holds it, one inside
                with self.assertRaises(jobs.JobError):
                    make_job("j", f"[rules]\n{lim(True, [place])}")

    def test_a_dm_with_the_web_isnt_given_a_private_folder(self):
        may = access.dm(agent("tutor", lim(True, ["notes:Study", "notes:People"], ["job", "notes:{daily}"])))
        self.assertEqual((may.read, may.write), ([NOTES / "Study"], []))
        with self.assertRaises(jobs.JobError):
            access.Access(True, False, [NOTES / "People" / "x"], [], [])

    def test_a_mention(self):
        may = access.mention()
        self.assertEqual((may.web, may.all_notes, may.write, may.hides), (False, True, [], False))

    def test_the_pages_words_are_what_it_does(self):
        words = {s["id"]: s for s in access.SITUATIONS}
        self.assertEqual(set(words), {"run", "thread", "dm", "mention"})
        for s in words:
            self.assertTrue(callable(getattr(access, s)))
        self.assertEqual((words["mention"]["web"], words["mention"]["writes"]), ("Never", "Nothing"))
        for s in ("thread", "dm"):  # all, but with the web only folders: test_a_job, test_a_dm
            self.assertIn("if it has the web", words[s]["reads"])


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Scripts(Base):
    """lib/prepare.py: what a job's prepare hands its run follows the rule too."""

    def seen(self, web):
        job = make_job("s", f"[rules]\n{lim(web, ['notes:Study'], ['job:data'])}", {"prompt.md": "p"})
        (NOTES / "Private" / "n.md").write_text("SECRET\n")
        (NOTES / "Study" / "n.md").write_text("LESSON\n")
        (NOCHA / "history").mkdir(exist_ok=True)
        (NOCHA / "history" / "h").write_text("HISTORY\n")
        (NOCHA / "state").mkdir(exist_ok=True)
        (NOCHA / "state" / "notes-search.db").write_text("INDEX\n")
        self.addCleanup((NOCHA / "state" / "notes-search.db").unlink)
        (NOTES / "link").symlink_to(NOTES / "Private")
        self.addCleanup((NOTES / "link").unlink)
        (job.dir / "data").mkdir(exist_ok=True)
        p = job.dir / "prepare"
        p.write_text(f"""#!/bin/bash
cat {NOTES}/Study/n.md {NOTES}/Private/n.md {NOTES}/link/n.md {NOCHA}/history/h {NOCHA}/state/notes-search.db 2>/dev/null
echo ok > data/a && mkdir -p data/sub && mv data/a data/sub/a && cat data/sub/a
exit 0
""")
        p.chmod(0o755)
        r = subprocess.run([str(CODE / "bin" / "job-prepare"), "s"], capture_output=True, text=True,
                           env={**os.environ, "NOCHA_HOME": str(NOCHA), "NOTES_DIR": str(NOTES)})
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.split()

    def test_with_the_web_it_opens_only_the_jobs_folders(self):
        self.assertEqual(self.seen(True), ["LESSON", "ok"])

    def test_without_it_any_note(self):
        self.assertEqual(self.seen(False), ["LESSON", "SECRET", "SECRET", "HISTORY", "INDEX", "ok"])


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class WholeDm(Base):
    """A DM run whole, with a stand-in for claude: what the OS lets it read."""

    def answer(self, limits):
        agent("tutor", limits)
        (NOTES / "Private" / "n.md").write_text("SECRET\n")
        (NOTES / "Study" / "n.md").write_text("LESSON\n")
        fake = NOCHA.parent / "fake-claude"
        fake.write_text(f"""#!/bin/bash
prompt="$(cat)"
r="$(cat {NOTES}/Study/n.md {NOTES}/Private/n.md 2>/dev/null | tr '\\n' ' ')"
case "$prompt" in *QUOTED*) r="$r told";; esac
case "$prompt" in *"{{{{"*) r="$r placeholder";; esac
case "$*" in *WebSearch*) r="$r web";; esac
[ "$PWD" = "{NOTES}" ] && r="$r in-vault"
echo '{{"type":"result","subtype":"success","is_error":false,"session_id":"{SID}","result":"'"$r"'"}}'
""")
        fake.chmod(0o755)
        replies = NOCHA / "state" / "replies"
        replies.mkdir(parents=True, exist_ok=True)
        for f in replies.glob("thread-6.*"):
            f.unlink()
        history = [{"who": "me", "text": "@Assistant?", "mention": "Assistant"},
                   {"who": "bot", "text": "QUOTED", "name": "Assistant", "mention": "Assistant"}]
        (replies / "8.json").write_text(json.dumps({
            "replyId": 8, "threadId": 6, "channel": "dm-tutor", "job": "claude", "agent": "claude", "text": "hi",
            "dmFolder": "DMs/Tutor", "dmContext": "You're Tutor.\n", "session": None, "post": {"body": "P"}, "history": history}))
        said = []
        with mock.patch.object(claude_run, "CLAUDE", str(fake)), mock.patch.object(bot, "status", lambda *a, **k: True), \
                mock.patch.object(bot, "post", lambda s, body, meta: said.append((body, meta))), \
                mock.patch.object(bot.signal, "signal", lambda *a: None), \
                mock.patch("sys.argv", ["bot-reply", str(replies / "8.json")]):
            bot.main()
        self.assertEqual(len(said), 1, said)
        return said[0]

    def test_with_the_web_only_its_folders(self):
        body, meta = self.answer(lim(True, ["notes:Study"]))
        self.assertEqual(body.split(), ["LESSON", "web"])
        self.assertTrue(meta["web"])

    def test_without_it_all_the_notes(self):
        body, meta = self.answer(lim(False, []))
        self.assertEqual(body.split(), ["LESSON", "SECRET", "told", "in-vault"])
        self.assertNotIn("web", meta)


if __name__ == "__main__":
    unittest.main()
