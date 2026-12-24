"""templates/weekly-recap and monthly-recap: the days a period takes in, and when there's no recap."""
import datetime as dt
import os
import shutil
import subprocess
import sys
import unittest

from support import CODE, NOCHA, NOTES, make_job

WORDS = "Fixed the gate, called the bank about the loan and planned the garden beds with Sam today.\n"


class Recap(unittest.TestCase):
    def setUp(self):
        self.daily = NOTES / "Daily"
        shutil.rmtree(self.daily, ignore_errors=True)
        self.daily.mkdir()
        self.addCleanup(shutil.rmtree, self.daily)
        self.job = make_job("recap", 'label = "Recap"\n[rules]\nread = ["job"]\n')
        today = dt.date.today()
        self.sunday = today - dt.timedelta(days=(today.weekday() + 1) % 7)

    def note(self, day, text=WORDS):
        (self.daily / f"{day}.md").write_text(text)

    def prepare(self, template="weekly-recap"):
        return subprocess.run([sys.executable, str(CODE / "templates" / template / "prepare")], capture_output=True, text=True,
                              cwd=self.job.dir, env={**os.environ, "JOB_DIR": str(self.job.dir), "NOCHA_DB": str(NOCHA / "none.db")})

    def test_the_week_and_its_open_todos(self):
        for back in (0, 2, 6):
            self.note(self.sunday - dt.timedelta(days=back))
        self.note(self.sunday - dt.timedelta(days=9), WORDS + "- [ ] price the wood\n")
        r = self.prepare()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("I wrote on 3 days", r.stdout)
        self.assertNotIn(f"### Daily/{self.sunday - dt.timedelta(days=9)}", r.stdout)
        self.assertIn("(9 days old", r.stdout)
        self.assertTrue((self.daily / f"{dt.date.today()}.md").exists())

    def test_a_thin_week_or_one_already_recapped_is_skipped(self):
        for back in (0, 1):
            self.note(self.sunday - dt.timedelta(days=back))
        self.note(self.sunday - dt.timedelta(days=2), "## Log\n")
        self.assertEqual(self.prepare().returncode, 10)
        self.note(self.sunday - dt.timedelta(days=2))
        (self.job.dir / "data").mkdir(exist_ok=True)
        (self.job.dir / "data" / f"{self.sunday}.md").write_text("Done already\n")
        self.assertEqual(self.prepare().returncode, 10)

    def test_the_month_before(self):
        end = dt.date.today().replace(day=1) - dt.timedelta(days=1)
        for n in range(1, 9):
            self.note(end.replace(day=n))
        r = self.prepare("monthly-recap")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("I wrote on 8 days", r.stdout)


if __name__ == "__main__":
    unittest.main()
