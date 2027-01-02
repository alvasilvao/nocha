"""lib/access.py: each gets what I gave it, both the web and all the notes only when I chose that; and the words the
Permissions page shows are what the code does."""
import json
import os
import pathlib
import shutil
import subprocess
import unittest
from unittest import mock

from support import CODE, NOCHA, NOTES, make_job, script, vault_rules  # first: it sets where things are

import access
import jobs
import agents
import permissions
import landlock
import runner

bot = script("bot-reply")

WEB = ("WebSearch", "WebFetch")
SID = "0b7c1d52-5a4e-4a7e-9a52-0c1f0d3b1a11"


def agent(name, limits, dm=""):
    a = NOCHA / "agents" / name
    a.mkdir(parents=True, exist_ok=True)
    (a / "agent.toml").write_text(f'label = "{name.title()}"\nicon = "🎓"\n' + (f'dm = "{dm}"\n' if dm else ""))
    (a / "limits.toml").write_text(limits)
    return agents.load_agent(name)


def lim(web, read, write=("job",)):
    return f"web = {str(web).lower()}\nread = {json.dumps(['job', *read])}\nwrite = {json.dumps(list(write))}\n"


class Base(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOCHA / "agents", ignore_errors=True)
        self.addCleanup(shutil.rmtree, NOCHA / "agents", True)
        vault_rules("Jobs")
        self.addCleanup(vault_rules)
        for d in ("Study", "Private", "DMs/Tutor"):
            (NOTES / d).mkdir(parents=True, exist_ok=True)
            self.addCleanup(shutil.rmtree, NOTES / d.split("/")[0], True)


class Rule(Base):
    def test_both_cant_be_made(self):
        for all_notes, read, write in ((True, [], []), (False, [NOTES], []), (False, [], [NOTES])):
            with self.assertRaises(jobs.JobError):
                access.Access(True, all_notes, read, write, [])
        access.Access(True, True, [NOTES], [], [], chosen=True)

    def test_a_job(self):
        for web in (True, False):
            job = make_job("j", f"[rules]\n{lim(web, ['notes:Study'], ['job:data'])}", {"prompt.md": "p"})
            run, thread = access.run(job), access.thread(job)
            self.assertEqual((run.web, run.all_notes, run.write), (web, False, permissions.notes_places(job)))
            self.assertIn(NOTES / "Study", run.read)
            self.assertEqual((thread.web, thread.all_notes, thread.hides), (web, not web, web))

    def test_a_dm(self):
        own = [NOTES / "DMs" / "Tutor"]
        for web in (True, False):  # the same notes, with the web or without
            may = access.dm(agent("tutor", lim(web, ["notes:Study"])), own)
            self.assertEqual((may.web, may.all_notes, may.read, may.hides), (web, False, [NOTES / "Study", *own], web))

    def test_project_dm_without_web_stays_in_its_folders(self):
        own = [NOTES / "DMs" / "Garden"]
        project = NOTES / "Projects" / "Garden"
        a = agent("garden", lim(False, ["notes:Projects/Garden"], ["notes:Projects/Garden"]), dm="folders")
        may = access.dm(a, own)
        self.assertEqual((may.web, may.all_notes), (False, False))
        self.assertEqual(may.read, [project, *own])
        self.assertEqual(may.write, [project, *own])
        self.assertEqual(access.mention(a).read, [project])

    def test_a_project_jobs_thread_stays_in_its_folders(self):
        project = NOTES / "Projects" / "Garden"
        project.mkdir(parents=True, exist_ok=True)
        self.addCleanup(shutil.rmtree, NOTES / "Projects", True)
        for write in ([], ["notes:Projects/Garden"]):
            agent("garden", lim(True, ["notes:Projects/Garden"], ["job", *write]), dm="folders")
            job = make_job("j", f'agent = "garden"\n[rules]\n{lim(False, ["notes:Projects/Garden"], ["job:data"])}', {"prompt.md": "p"}, fit=False)
            may = access.thread(job)
            self.assertEqual((may.web, may.all_notes, may.by_vault), (False, False, False))
            self.assertIn(project, may.read)
            self.assertNotIn(NOTES, may.read)
            self.assertEqual(project in may.write, bool(write))
            rules = runner.run_rules(job.dir, writable=may.write, vault=NOTES, only=may.read)["allow"]
            self.assertIn(f"Read(/{project}/**)", rules)
            self.assertFalse([r for r in rules if r.endswith(f"(/{NOTES}/**)")], rules)
        (NOCHA / "agents/garden/agent.toml").write_text("broken = [")  # not taken for an agent without a project
        self.assertFalse(access.thread(job).all_notes)

    def test_a_dm_has_what_its_agent_has(self):
        both = lim(True, ["notes", "notes:Study"], ["job", "notes:Study"])
        may = access.dm(agent("tutor", both))
        self.assertEqual((may.web, may.all_notes, may.chosen, may.write), (True, True, True, [NOTES / "Study"]))
        job = make_job("j", 'agent = "tutor"\n', fit=False)
        self.addCleanup(shutil.rmtree, job.dir)
        self.assertTrue(access.run(job).all_notes)

    def test_a_dm_that_kept_one_from_before_still_does(self):
        both = lim(True, ["notes", "notes:Study"], ["job", "notes"])
        may = access.dm(agent("tutor", both, dm="notes"))
        self.assertEqual((may.web, may.all_notes), (False, True))
        may = access.dm(agent("tutor", both, dm="web"))
        self.assertEqual((may.web, may.all_notes, may.read, may.write), (True, False, [NOTES / "Study"], []))
        self.assertEqual(access.dm_words(agents.load_agent("tutor"))["kept"], "web")
        self.assertEqual(access.dm_words(agent("tutor", lim(True, ["notes:Study"]), dm="notes"))["kept"], "")  # it hasn't both
        with self.assertRaises(jobs.JobError):
            agent("tutor", both, dm="all")

    def test_the_default_agent_has_both(self):
        may = access.dm(agents.load_agent("nocha"))
        self.assertEqual((may.web, may.all_notes, may.chosen), (True, True, True))
        may = access.dm(agent("nocha", lim(True, ["notes:Study"])))  # narrowed, as any other
        self.assertEqual((may.web, may.all_notes), (True, False))

    def test_a_job_gets_what_its_rules_name_and_no_warning(self):
        for place in ("notes", "notes:{daily}", "notes:people/Ann"):
            job = make_job("j", f"[rules]\n{lim(True, [place])}")
            self.assertFalse([a for a in permissions.access(job) if "trick" in a["text"]])
            self.assertEqual(access.run(job).all_notes, place == "notes")
            self.assertEqual(access.thread(job).all_notes, place == "notes")

    def test_a_thread_has_its_agents_notes(self):
        agent("tutor", lim(False, ["notes:Study"]))
        job = make_job("j", 'agent = "tutor"\n[rules]\nread = ["job"]\n', {"prompt.md": "p"}, fit=False)
        self.addCleanup(shutil.rmtree, job.dir)
        may = access.thread(job)
        self.assertEqual((may.web, may.all_notes), (False, False))
        self.assertIn(NOTES / "Study", may.read)

    def test_a_mention_has_its_agents_own_limits(self):
        a = agent("tutor", lim(True, ["notes:Study"], ["job", "notes:Study"]))
        self.assertEqual(access.mention(a), access.dm(a))

    def test_the_pages_words_are_what_it_does(self):
        words = {s["id"]: s for s in access.SITUATIONS}
        self.assertEqual(set(words), {"run", "thread", "dm", "mention"})
        for s in words:
            self.assertTrue(callable(getattr(access, s)))
        self.assertIn("if it has the web", words["thread"]["reads"])  # test_a_job, test_a_thread_has_its_agents_notes
        self.assertIn("What you gave it", words["dm"]["reads"])  # test_a_dm


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Scripts(Base):
    """lib/prepare.py: what a job's prepare hands its run follows the rule too."""

    def seen(self, web):
        job = make_job("s", f"[rules]\n{lim(web, ['notes:Study'], ['job:data'])}", {"prompt.md": "p"})
        (NOTES / "Private" / "n.md").write_text("SECRET\n")
        (NOTES / "Study" / "n.md").write_text("LESSON\n")
        if not (NOCHA / "history").exists():
            self.addCleanup(shutil.rmtree, NOCHA / "history")  # not left for test_notes_commit
        (NOCHA / "history").mkdir(exist_ok=True)
        (NOCHA / "history" / "h").write_text("HISTORY\n")
        self.addCleanup((NOCHA / "history" / "h").unlink)
        recovery = NOCHA.parent / "recovery"  # the notes' history in a Docker volume, elsewhere
        recovery.mkdir(exist_ok=True)
        self.addCleanup(shutil.rmtree, recovery, True)
        (recovery / "r").write_text("RECOVERY\n")
        (NOCHA / "state").mkdir(exist_ok=True)
        (NOCHA / "state" / "notes-search.db").write_text("INDEX\n")
        self.addCleanup((NOCHA / "state" / "notes-search.db").unlink)
        for f in ("state/notes-seen.db", "state/nocha.db.before-update", "state/pi-sessions/x/s.jsonl", "backup/nocha.sql", "logs/x.jsonl"):
            had = (NOCHA / f).parent.exists()
            (NOCHA / f).parent.mkdir(parents=True, exist_ok=True)
            (NOCHA / f).write_text("COPY\n")
            self.addCleanup(*((NOCHA / f).unlink,) if had else (shutil.rmtree, (NOCHA / f).parent, True))
        (NOTES / "link").symlink_to(NOTES / "Private")
        self.addCleanup((NOTES / "link").unlink)
        (job.dir / "data").mkdir(exist_ok=True)
        p = job.dir / "prepare"
        p.write_text(f"""#!/bin/bash
cat {NOTES}/Study/n.md {NOTES}/Private/n.md {NOTES}/link/n.md {NOCHA}/history/h {recovery}/r {NOCHA}/state/notes-search.db {NOCHA}/{{state/notes-seen.db,state/nocha.db.before-update,state/pi-sessions/x/s.jsonl,backup/nocha.sql,logs/x.jsonl}} 2>/dev/null
echo ok > data/a && mkdir -p data/sub && mv data/a data/sub/a && cat data/sub/a
exit 0
""")
        p.chmod(0o755)
        r = subprocess.run([str(CODE / "bin" / "job-prepare"), "s"], capture_output=True, text=True,
                           env={**os.environ, "NOCHA_HOME": str(NOCHA), "NOTES_DIR": str(NOTES), "NOCHA_RECOVERY": str(recovery)})
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.split()

    def test_with_the_web_it_opens_only_the_jobs_folders(self):
        self.assertEqual(self.seen(True), ["LESSON", "ok"])

    def test_without_it_any_note(self):
        self.assertEqual(self.seen(False), ["LESSON", "SECRET", "SECRET", "HISTORY", "RECOVERY", "INDEX", *["COPY"] * 5, "ok"])

    def test_the_recovery_volume_is_hidden(self):
        import prepare
        self.assertIn(pathlib.Path("/recovery"), prepare.hidden())


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class WholeDm(Base):
    """A DM run whole, with a stand-in for Pi: what the OS lets it read."""

    def answer(self, limits, **more):
        agent("tutor", limits)
        (NOTES / "Private" / "n.md").write_text("SECRET\n")
        (NOTES / "Study" / "n.md").write_text("LESSON\n")
        fake = NOCHA.parent / "fake-pi"
        fake.write_text(f"""#!/bin/bash
prompt="$(cat)"
r="$(cat {NOTES}/Study/n.md {NOTES}/Private/n.md 2>/dev/null | tr '\\n' ' ')"
case "$prompt" in *QUOTED*) r="$r told";; esac
case "$prompt" in *"{{{{"*) r="$r placeholder";; esac
case "$*" in *web_fetch*) r="$r web";; esac
[ "$PWD" = "{NOTES}" ] && r="$r in-vault"
echo '{{"type":"session","id":"{SID}"}}'
echo '{{"type":"agent_end","messages":[{{"role":"assistant","stopReason":"stop","content":[{{"type":"text","text":"'"$r"'"}}]}}]}}'
""")
        fake.chmod(0o755)
        replies = NOCHA / "state" / "replies"
        replies.mkdir(parents=True, exist_ok=True)
        for f in replies.glob("thread-6.*"):
            f.unlink()
        history = [{"who": "me", "text": "@Nocha?", "mention": "Nocha"},
                   {"who": "bot", "text": "QUOTED", "name": "Nocha", "mention": "Nocha"}]
        (replies / "8.json").write_text(json.dumps({
            "replyId": 8, "threadId": 6, "channel": "dm-tutor", "job": "claude", "agent": "claude", "text": "hi",
            "dmFolder": "DMs/Tutor", "dmContext": "You're Tutor.\n", "session": None, "post": {"body": "P"}, "history": history, **more}))
        said = []
        with mock.patch.object(bot.pi_run.Pi, "program", str(fake)), mock.patch("nocha_home.default_model", return_value="openai/test"), mock.patch.object(bot, "status", lambda *a, **k: True), \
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

    def test_named_with_at_it_has_the_same(self):
        named = {"channel": "scout", "mention": "tutor", "dmFolder": None}
        with mock.patch.object(bot.nocha_client, "writer_session", wraps=bot.nocha_client.writer_session) as writer:
            body, meta = self.answer(lim(True, ["notes:Study"]), **named)
        self.assertEqual(body.split(), ["LESSON", "web"])
        self.assertTrue(meta["web"])
        self.assertNotIn("claudeSession", meta)
        self.assertEqual(writer.call_args.args[0], "dm-tutor")  # what it changes is put down to it
        body, _meta = self.answer(lim(False, ["notes"]), **named)
        self.assertEqual(body.split()[:2], ["LESSON", "SECRET"])

    def test_without_it_all_the_notes(self):
        body, meta = self.answer(lim(False, ["notes"]))
        self.assertEqual(body.split(), ["LESSON", "SECRET", "told", "in-vault"])
        self.assertNotIn("web", meta)


if __name__ == "__main__":
    unittest.main()
