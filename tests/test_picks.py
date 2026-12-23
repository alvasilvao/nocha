"""templates/picks/prepare: the daily notes it shows, and when it skips."""
import os
import shutil
import subprocess
import sys
import time
import unittest

from support import CODE, NOCHA, NOTES, make_job


class Prepare(unittest.TestCase):
    def run_prepare(self, job):
        return subprocess.run([sys.executable, str(CODE / "templates/picks/prepare")], capture_output=True, text=True,
                              cwd=job.dir, env={**os.environ, "JOB_DIR": str(job.dir), "NOCHA_DB": str(NOCHA / "none.db")})

    def test_only_new_notes_with_something_in_them(self):
        daily = NOTES / "Daily"
        shutil.rmtree(daily, ignore_errors=True)
        daily.mkdir()
        self.addCleanup(shutil.rmtree, daily)
        job = make_job("picks-test", 'label = "Picks"\n[rules]\nread = ["job"]\n')
        (daily / "2026-01-02.md").write_text("## Log\n")
        self.assertEqual(self.run_prepare(job).returncode, 10)
        (daily / "2026-01-03.md").write_text("Thinking about raised beds\n")
        (daily / "Ideas.md").write_text("not a day\n")
        r = self.run_prepare(job)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("raised beds", r.stdout)
        self.assertNotIn("not a day", r.stdout)
        (job.dir / "data").mkdir(exist_ok=True)
        (job.dir / "data" / "skipped.txt").write_text("nothing\n")
        os.utime(job.dir / "data" / "skipped.txt", (time.time() + 60,) * 2)
        self.assertEqual(self.run_prepare(job).returncode, 10)


if __name__ == "__main__":
    unittest.main()
