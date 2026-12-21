"""templates/check-in/prepare: what it shows Claude, whatever the daily notes are called or say."""
import datetime as dt
import os
import shutil
import subprocess
import sys
import unittest

from support import CODE, NOCHA, NOTES, make_job


class Prepare(unittest.TestCase):
    def test_names_and_dates_that_arent_days(self):
        daily = NOTES / "Daily"
        shutil.rmtree(daily, ignore_errors=True)
        daily.mkdir()
        self.addCleanup(shutil.rmtree, daily)
        today = dt.date.today()
        day = today - dt.timedelta(days=1)
        (daily / f"{day}.md").write_text(f"Yesterday's words\n- [ ] no such day \U0001f4c5 2026-02-31\n- [ ] pay rent \U0001f4c5 {today}\n")
        (daily / f"{day} Ride.md").write_text("Not a day's note\n")
        (daily / "0000-00-00.md").write_text("Nor this\n")
        job = make_job("check", 'label = "Check"\n[rules]\nread = ["job"]\n')
        r = subprocess.run([sys.executable, str(CODE / "templates/check-in/prepare"), "--force", "--dry-run"], capture_output=True,
                           text=True, cwd=job.dir, env={**os.environ, "JOB_DIR": str(job.dir), "NOCHA_DB": str(NOCHA / "none.db")})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("Yesterday's words", r.stdout)
        self.assertNotIn("Not a day's note", r.stdout)
        due = r.stdout.split("### Open to-dos")[1]
        self.assertIn("pay rent", due)
        self.assertNotIn("no such day", due)


if __name__ == "__main__":
    unittest.main()
