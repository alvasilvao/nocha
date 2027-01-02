"""New job's command-line half: job-new --when (days and several times, checked by the scheduler)
and a job of my own."""
import os
import shutil
import subprocess
import unittest

from support import CODE, NOCHA
import jobs

ENV = dict(os.environ)


def sh(*cmd):
    return subprocess.run([str(c) for c in cmd], capture_output=True, text=True, env=ENV)


class NewJob(unittest.TestCase):
    def tearDown(self):
        for n in ("brief-a", "brief-b"):
            shutil.rmtree(NOCHA / "jobs" / n, ignore_errors=True)

    def test_a_job_of_my_own_gets_its_prompt(self):
        label = 'Flats\nmax_minutes = 55'
        r = sh(CODE / "bin/job-new", "--blank", "brief-a", "--label", label, "--no-timer", "--prompt", "Check flat prices.")
        self.assertEqual(r.returncode, 0, r.stderr)
        j = jobs.load(NOCHA / "jobs" / "brief-a")
        self.assertEqual((j.label, j.max_minutes, j.rules.calendar), (label, jobs.MAX_MINUTES, False))
        self.assertTrue((NOCHA / "jobs" / "brief-a" / "prompt.md").read_text().startswith("Check flat prices."))
        self.assertFalse((NOCHA / "jobs" / "brief-a" / "prepare").exists())
        for gone in (["--rules", "{}"], ["--no-web"]):
            self.assertNotEqual(sh(CODE / "bin/job-new", "--blank", "brief-b", "--no-timer", *gone).returncode, 0)
        r = sh(CODE / "bin/job-new", "--blank", "brief-b", "--no-timer", "--calendar", "--prompt", "x")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(jobs.load(NOCHA / "jobs" / "brief-b").rules.calendar)

    def test_a_prompt_that_names_its_result_isnt_told_another_name(self):
        for n, prompt, told in (("brief-a", "Check flat prices.", True), ("brief-b", "Write to `data/{{DATE}}-evening.md`.", False)):
            r = sh(CODE / "bin/job-new", "--blank", n, "--no-timer", "--prompt", prompt)
            self.assertEqual(r.returncode, 0, r.stderr)
            text = (NOCHA / "jobs" / n / "prompt.md").read_text()
            self.assertEqual("Write the result to `data/{{DATE}}.md`" in text, told, text)
            self.assertIn("{{WEEKDAY}} {{DATE}}, {{TIME}}.", text)
            self.assertTrue(text.endswith("\n\n{{FORMAT}}\n"), text)

    def test_when_sets_the_schedule(self):
        r = sh(CODE / "bin/job-new", "brief", "brief-a", "--when", "Mon..Fri  07:00", "--when", "Sat,Sun 09:30", "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(jobs.load(NOCHA / "jobs" / "brief-a").schedule, ["Mon..Fri 07:00", "Sat,Sun 09:30"])

    def test_a_job_gets_its_own_copy_of_the_template(self):
        r = sh(CODE / "bin/job-new", "daily-review", "brief-a", "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        d = NOCHA / "jobs" / "brief-a"
        self.assertEqual({p.name for p in d.iterdir()}, {"job.toml", "instructions.md", "data", "prompt.md", "prepare", "after", "pages.py", "scripts.txt"})

    def test_a_label_is_only_a_label(self):
        label = 'a\\"\nmax_minutes = 55\n#'
        r = sh(CODE / "bin/job-new", "brief", "brief-b", "--label", label, "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        j = jobs.load(NOCHA / "jobs" / "brief-b")
        self.assertEqual((j.label, j.max_minutes), (label, jobs.MAX_MINUTES))

    def test_when_refuses_what_the_scheduler_would(self):
        for when in (["07:00", "07:30"], ["soon"], [*(f"{h}:00" for h in range(24)), "12:00"]):
            r = sh(CODE / "bin/job-new", "brief", "brief-b", *[a for w in when for a in ("--when", w)], "--no-timer")
            self.assertNotEqual(r.returncode, 0, when)
            self.assertIn("--when", r.stderr)
            self.assertFalse((NOCHA / "jobs" / "brief-b").exists())


if __name__ == "__main__":
    unittest.main()
