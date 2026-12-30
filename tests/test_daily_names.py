"""What daily notes are called: lib/daily.py, and nocha.toml's or Obsidian's settings for them (lib/nocha_home.py).
web/tests/daily-name.test.ts checks the page's side with the same cases."""
import datetime as dt
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

from support import CODE

import daily
import jobs

CASES = json.loads((CODE / "tests" / "date-formats.json").read_text())


class Names(unittest.TestCase):
    def test_both_ways(self):
        for fmt, names in CASES["names"].items():
            self.assertIsNone(daily.problem(fmt), fmt)
            for when, name in zip(CASES["dates"], names):
                day = dt.date.fromisoformat(when[:10])
                self.assertEqual(daily.format_date(day, fmt), name)
                self.assertEqual(daily.read_name(name, fmt), day)

    def test_no_day(self):
        for fmt, name in CASES["not_names"]:
            self.assertIsNone(daily.read_name(name, fmt), f"{name} in {fmt}")

    def test_formats_it_cant_use(self):
        for fmt, why in CASES["problems"].items():
            self.assertEqual(daily.problem(fmt), why, fmt)


class Settings(unittest.TestCase):
    def names(self, obsidian, **folders):
        with tempfile.TemporaryDirectory() as d:
            (pathlib.Path(d) / ".obsidian").mkdir()
            (pathlib.Path(d) / ".obsidian" / "daily-notes.json").write_text(json.dumps(obsidian))
            return jobs.daily_names(pathlib.Path(d), folders)

    def test_obsidians_unless_nocha_toml_says(self):
        theirs = {"folder": "Log", "format": "DD-MM-YYYY", "template": "Extra/Day"}
        self.assertEqual(self.names(theirs), ("DD-MM-YYYY", "Extra/Day", None))
        self.assertEqual(self.names(theirs, daily="Log"), ("DD-MM-YYYY", "Extra/Day", None))
        self.assertEqual(self.names(theirs, daily_format="YYYY.MM.DD", daily_template="T/D"), ("YYYY.MM.DD", "T/D", None))
        # Another folder than Obsidian's: its settings aren't about it.
        self.assertEqual(self.names(theirs, daily="Journal"), (daily.ISO, "Templates/Daily", None))
        for nothing in ({}, [], {"format": "", "template": "../x"}, {"format": 3}):
            self.assertEqual(self.names(nothing), (daily.ISO, "Templates/Daily", None))

    def test_one_it_cant_use_is_said(self):
        self.assertEqual(self.names({"format": "YYYY/MM-DD"}), (daily.ISO, "Templates/Daily", {"format": "YYYY/MM-DD", "why": "folders"}))


class Scripts(unittest.TestCase):
    """The scripts, on a vault whose Obsidian names them DD-MM-YYYY."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = pathlib.Path(tmp.name) / "nocha"
        self.vault = pathlib.Path(tmp.name) / "vault"
        self.job = self.home / "jobs" / "j"
        self.job.mkdir(parents=True)
        (self.vault / ".obsidian").mkdir(parents=True)
        (self.vault / ".obsidian" / "daily-notes.json").write_text('{"folder": "Log", "format": "DD-MM-YYYY"}')
        (self.vault / "Log").mkdir()
        (self.home / "nocha.toml").write_text(f'notes = "{self.vault}"\n')
        self.env = {**os.environ, "NOCHA_HOME": str(self.home), "JOB_DIR": str(self.job), "NOCHA_CODE": str(CODE), "NOCHA_DB": str(self.home / "none.db")}

    def run_it(self, script, *args, ok=True):
        r = subprocess.run([sys.executable, str(CODE / script), *args], env=self.env, cwd=self.job, capture_output=True, text=True)
        if ok:
            self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def day(self, back):
        day = dt.date.today() - dt.timedelta(days=back)
        return day, self.vault / "Log" / f"{day:%d-%m-%Y}.md"

    def test_bin_note(self):
        self.run_it("bin/note", "--day", "2026-12-03", "- x")
        self.assertEqual([f.name for f in (self.vault / "Log").iterdir()], ["03-12-2026.md"])
        (self.vault / "Log" / "2026-12-04.md").write_text("from before\n")
        self.run_it("bin/note", "--day", "2026-12-04", "- y")
        self.assertEqual((self.vault / "Log" / "2026-12-04.md").read_text(), "from before\n- y\n")

    def test_what_agents_are_told(self):
        self.assertIn("`Log/DD-MM-YYYY.md`", self.run_it("bin/nocha-config", "instructions"))
        self.assertEqual(self.run_it("bin/nocha-config", "daily_format").strip(), "DD-MM-YYYY")

    def test_the_daily_review(self):
        day, f = self.day(1)
        f.write_text("Went for a long walk by the river\n")
        self.assertIn("long walk", self.run_it("templates/daily-review/prepare"))
        (self.job / "data" / f"{day}.md").write_text("> 🗒 A walk\n\n## Log\n- Went for a long walk by the river\n")
        self.run_it("templates/daily-review/after", str(self.job / "data" / f"{day}.md"))
        self.assertIn("## Log", f.read_text())
        self.assertIn(f"[[Archive/Log/{f.stem} (original)|original]]", f.read_text())
        original = self.vault / "Archive" / "Log" / f"{f.stem} (original).md"
        self.assertIn(f"Organized: [[Log/{f.stem}]]", original.read_text())

    def test_the_other_jobs_find_the_notes(self):
        for back in range(8):
            self.day(back)[1].write_text(f"I wrote quite a few words here today about many different things number{back}x\n- [ ] thing{back}\n")
        name = self.day(1)[1].stem
        brief = self.run_it("templates/morning/prepare")
        self.assertIn(f"Yesterday’s note: [[Log/{name}]]", brief)
        self.assertIn("number1x", brief)
        self.assertIn("number1x", self.run_it("templates/check-in/prepare", "--force", "--dry-run"))
        self.assertIn(f"#### {name}", self.run_it("templates/picks-topics/prepare"))
        code = ("import sys, datetime as dt; sys.path.insert(0, sys.argv[1]); import recap; t = dt.date.today(); w = dt.timedelta(days=1)\n"
                "recap.run(t - 6 * w, t, t, 3, 500)")
        r = subprocess.run([sys.executable, "-c", code, str(CODE / "templates" / "weekly-recap")], env=self.env, cwd=self.job, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(f"### Log/{name} (", r.stdout)
        self.assertIn(f"(1 days old, Log/{name}) - [ ] thing1", r.stdout)


if __name__ == "__main__":
    unittest.main()
