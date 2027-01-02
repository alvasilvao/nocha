"""lib/runs.py: starting a job now takes only a job's name. Listing, times and real runs: test_builtin.py."""
import fcntl
import subprocess
import sys
import unittest
from unittest import mock

from support import CODE, jobs, make_job
import runlog
import runs


class Start(unittest.TestCase):
    def test_only_a_job(self):
        make_job("weather", 'label = "Weather"\nicon = "🌦"\nschedule = []\n[rules]\nread = ["job"]\nwrite = ["job:data"]\n',
                 {"prompt.md": "x"})
        with mock.patch.object(runs, "spawn") as spawn:
            runs.start("weather")
            self.assertEqual(spawn.call_args.args[0], "weather")
            self.assertTrue(spawn.call_args.args[1][0].endswith("bin/job-run"))
            for bad in ("nope", "../weather", ".git"):
                with self.assertRaises(runs.RunsError):
                    runs.start(bad)
            self.assertEqual(spawn.call_count, 1)


class Once(unittest.TestCase):
    """A job's lock (lib/runlog.py), held from before its run starts."""

    def test_two_starts_at_once_are_one_run(self):
        runs.spawn("locked", ["sleep", "1"])
        with self.assertRaises(runs.RunsError):  # before current.json can say so
            runs.spawn("locked", ["sleep", "1"])

    def test_free_once_it_ends(self):
        runs.spawn("locked2", ["true"]).wait(timeout=20)
        lock = runlog.lock("locked2", wait=2)
        self.assertTrue(lock)
        lock.close()

    def test_what_it_starts_doesnt_keep_it(self):
        runs.spawn("locked3", ["sh", "-c", "sleep 5 >/dev/null 2>&1 &"]).wait(timeout=20)
        lock = runlog.lock("locked3", wait=2)
        self.assertTrue(lock)
        lock.close()


class Settled(unittest.TestCase):
    """lib/settled.py: a job's rules, not while a reply may be changing them."""

    def test_prepare_and_the_calendar_wait_for_the_reply(self):
        make_job("settling", '[rules]\nread = ["job"]\ncalendar = true\n', {"prompt.md": "x"})
        lock = jobs.STATE / "replies" / "job-settling.lock"
        lock.parent.mkdir(parents=True, exist_ok=True)
        for cmd in ([str(CODE / "bin/job-config"), "settling", "--calendar"], [sys.executable, str(CODE / "lib/prepare.py"), "settling", "/bin/true"]):
            with self.subTest(cmd[0]), open(lock, "a") as f:
                fcntl.flock(f, fcntl.LOCK_EX)
                p = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                with self.assertRaises(subprocess.TimeoutExpired):
                    p.wait(timeout=1.5)
                fcntl.flock(f, fcntl.LOCK_UN)
                p.wait(timeout=20)


if __name__ == "__main__":
    unittest.main()
