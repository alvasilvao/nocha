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
            self.assertFalse(daily.problem(fmt), fmt)
            for when, name in zip(CASES["dates"], names):
                day = dt.date.fromisoformat(when[:10])
                self.assertEqual(daily.format_date(day, fmt), name)
                self.assertEqual(daily.read_name(name, fmt), day)

    def test_no_day(self):
        for fmt, name in CASES["not_names"]:
            self.assertIsNone(daily.read_name(name, fmt), f"{name} in {fmt}")

    def test_formats_it_cant_use(self):
        for fmt in CASES["problems"]:
            self.assertTrue(daily.problem(fmt), fmt)

    def test_where_a_day_is(self):
        for fmt, own, path, day in CASES["paths"]:
            found = daily.day_in(path, fmt, own)
            self.assertEqual(found and found.isoformat(), day, f"{path} in {fmt}")


class Settings(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vault = pathlib.Path(tmp.name)

    def put(self, *paths, text="x"):
        for p in paths:
            f = self.vault / p
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(text if isinstance(text, str) else json.dumps(text))

    def setup(self, **folders):
        os.environ.pop("NOCHA_DAILY", None)
        got = jobs.daily_setup(self.vault, folders)
        return got["folder"], got["format"], got["from"]

    def test_obsidians_unless_nocha_toml_says(self):
        self.put(".obsidian/daily-notes.json", text={"folder": "Log", "format": "DD-MM-YYYY", "template": "Extra/Day.md"})
        self.assertEqual(self.setup(), ("Log", "DD-MM-YYYY", "obsidian"))
        self.assertEqual(jobs.daily_setup(self.vault, {})["template"], "Extra/Day")
        self.assertEqual(self.setup(daily="Log"), ("Log", "DD-MM-YYYY", "toml"))
        self.assertEqual(self.setup(daily_format="YYYY.MM.DD"), ("Log", "YYYY.MM.DD", "toml"))
        self.assertEqual(self.setup(daily="Journal"), ("Journal", daily.ISO, "toml"))  # Obsidian's aren't about that folder
        self.assertEqual(self.setup(daily=""), ("", daily.ISO, "toml"))

    def test_the_top_of_the_vault(self):
        for text in ({}, {"folder": ""}, {"folder": "/", "template": "T"}):
            self.put(".obsidian/daily-notes.json", text=text)
            self.assertEqual(self.setup(), ("", daily.ISO, "obsidian"), text)
        # Nocha's own till now, from before it knew: they stay, unless there are some at the top.
        self.put("Journal/2026-12-03.md")
        self.assertEqual(self.setup()[0], "Journal")
        self.put("2026-12-04.md")
        self.assertEqual(self.setup()[0], "")

    def test_periodic_notes(self):
        self.put(".obsidian/daily-notes.json", text={"folder": "Log"})
        data = ".obsidian/plugins/periodic-notes/data.json"
        self.put(data, text={"daily": {"enabled": True, "folder": "Days", "format": "YYYY/YYYY-MM-DD", "template": "T/D.md"}})
        self.assertEqual(self.setup()[0], "Log")  # not turned on
        self.put(".obsidian/community-plugins.json", text=["calendar", "periodic-notes"])
        self.assertEqual(self.setup(), ("Days", "YYYY/YYYY-MM-DD", "periodic"))
        self.put(data, text={"daily": {"enabled": False, "folder": "Days"}})
        self.assertEqual(self.setup()[0], "Log")
        self.put(data, text={"daily": {"enabled": True, "folder": "Old"}, "activeCalendarSet": "B", "calendarSets": [
            {"id": "A", "day": {"enabled": True, "folder": "A"}},
            {"id": "B", "day": {"enabled": True, "folder": "B", "format": "", "templatePath": "T/B.md"}}]})
        self.assertEqual(self.setup(), ("B", daily.ISO, "periodic"))
        for broken in ([], {"daily": 3}, {"calendarSets": [4], "daily": {}}, "no"):
            self.put(data, text=broken)
            self.assertEqual(self.setup()[0], "Log", broken)

    def test_from_the_notes(self):
        cases = [
            (["journals/2026_12_01", "journals/2026_12_02", "journals/2026_12_03"], ("journals", "YYYY_MM_DD")),
            (["Me/Diary/2025/12/2025-12-30", "Me/Diary/2025/12/2025-12-31", "Me/Diary/2026/01/2026-01-01"], ("Me/Diary", "YYYY/MM/YYYY-MM-DD")),
            # Past years put away in folders: new ones are still beside them.
            (["D/2025/2025-12-29", "D/2025/2025-12-30", "D/2025/2025-12-31", "D/2026-01-01"], ("D", "YYYY-MM-DD")),
            (["D/01-12-2026", "D/02-12-2026", "D/13-12-2026"], ("D", "DD-MM-YYYY")),
            (["D/12-01-2026", "D/12-02-2026", "D/12-13-2026"], ("D", "MM-DD-YYYY")),
            (["D/01-12-2026", "D/02-12-2026", "D/03-12-2026"], ("D", "DD-MM-YYYY")),
            (["2026-12-01", "2026-12-02", "2026-12-03", "Ideas"], ("", "YYYY-MM-DD")),
            (["Daily/2026/2026-12-01", "Daily/2026/2026-12-02", "Daily/2026/2026-12-03"], ("Daily", "YYYY/YYYY-MM-DD")),
            (["Meetings/2026-12-01", "Meetings/2026-12-02", "Jobs/A/2026-12-01", "Jobs/A/2026-12-02", "Jobs/A/2026-12-03"], None),
        ]
        for notes, want in cases:
            with self.subTest(notes=notes), tempfile.TemporaryDirectory() as d:
                self.vault = pathlib.Path(d)
                self.put(*(f"{n}.md" for n in notes))
                self.assertEqual(self.setup(), (*want, "notes") if want else ("Journal", daily.ISO, "default"))
        self.put("Feed/.channel", "Feed/2026-12-01.md", "Feed/2026-12-02.md", "Feed/2026-12-03.md")
        self.assertEqual(self.setup()[2], "default")  # a channel's posts

    def test_what_a_run_was_started_with_counts(self):
        # A confined run sees only some of the notes: it goes by what the process that started it found.
        self.put(*(f"Diary/2026-12-0{i}.md" for i in range(1, 5)))
        first = self.setup()
        for f in (self.vault / "Diary").iterdir():
            f.unlink()
        self.assertEqual(jobs.daily_setup(self.vault, {})["folder"], first[0])
        self.assertEqual(jobs.daily_setup(self.vault, {"daily": "Log"})["folder"], "Log")

    def test_one_it_cant_use_is_said(self):
        self.put(".obsidian/daily-notes.json", text={"folder": "Log", "format": "YYYY-DDDD"})
        self.assertEqual(self.setup(), ("Log", daily.ISO, "obsidian"))
        self.assertEqual(jobs.daily_setup(self.vault, {})["refused"], "YYYY-DDDD")


class Scripts(unittest.TestCase):
    """The scripts, on a vault whose Obsidian names them DD-MM-YYYY."""
    FOLDER, FORMAT = "Log", "DD-MM-YYYY"
    PATH = "%d-%m-%Y"

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = pathlib.Path(tmp.name) / "nocha"
        self.vault = pathlib.Path(tmp.name) / "vault"
        self.job = self.home / "jobs" / "j"
        self.job.mkdir(parents=True)
        (self.vault / ".obsidian").mkdir(parents=True)
        (self.vault / ".obsidian" / "daily-notes.json").write_text(json.dumps({"folder": self.FOLDER, "format": self.FORMAT}))
        (self.home / "nocha.toml").write_text(f'notes = "{self.vault}"\n')
        self.env = {**os.environ, "NOCHA_HOME": str(self.home), "JOB_DIR": str(self.job), "NOCHA_CODE": str(CODE), "NOCHA_DB": str(self.home / "none.db")}

    def run_it(self, script, *args, ok=True):
        r = subprocess.run([sys.executable, str(CODE / script), *args], env=self.env, cwd=self.job, capture_output=True, text=True)
        if ok:
            self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def day(self, back):
        day = dt.date.today() - dt.timedelta(days=back)
        f = self.vault / self.FOLDER / f"{day.strftime(self.PATH)}.md"
        f.parent.mkdir(parents=True, exist_ok=True)
        return day, f

    def id_of(self, f):
        return f.relative_to(self.vault).as_posix()[:-3]

    def test_bin_note(self):
        day, f = self.day(3)
        self.run_it("bin/note", "--day", day.isoformat(), "- x")
        self.assertEqual(f.read_text(), "- x\n")
        day, f = self.day(4)
        old = self.vault / self.FOLDER / f"{day}.md"
        old.write_text("from before\n")
        self.run_it("bin/note", "--day", day.isoformat(), "- y")
        self.assertEqual(old.read_text(), "from before\n- y\n")
        self.assertTrue(f == old or not f.exists())

    def test_what_agents_are_told(self):
        self.assertIn(f"`{self.FOLDER}/{self.FORMAT}.md`".replace("`/", "`"), self.run_it("bin/nocha-config", "instructions"))
        self.assertEqual(self.run_it("bin/nocha-config", "daily_format").strip(), self.FORMAT)

    def test_the_daily_review(self):
        day, f = self.day(1)
        f.write_text("Went for a long walk by the river\n")
        self.assertIn("long walk", self.run_it("templates/daily-review/prepare"))
        (self.job / "data" / f"{day}.md").write_text("> 🗒 A walk\n\n## Log\n- Went for a long walk by the river\n")
        self.run_it("templates/daily-review/after", str(self.job / "data" / f"{day}.md"))
        self.assertIn("## Log", f.read_text())
        self.assertIn(f"[[Archive/{self.id_of(f)} (original)|original]]", f.read_text())
        original = self.vault / "Archive" / f"{self.id_of(f)} (original).md"
        self.assertIn(f"Organized: [[{self.id_of(f)}]]", original.read_text())

    def test_the_other_jobs_find_the_notes(self):
        for back in range(8):
            self.day(back)[1].write_text(f"I wrote quite a few words here today about many different things number{back}x\n- [ ] thing{back}\n")
        note = self.id_of(self.day(1)[1])
        brief = self.run_it("templates/morning/prepare")
        self.assertIn(f"Yesterday’s note: [[{note}]]", brief)
        self.assertIn("number1x", brief)
        self.assertIn("number1x", self.run_it("templates/check-in/prepare", "--force", "--dry-run"))
        self.assertIn(f"#### {note.rsplit('/', 1)[-1]}", self.run_it("templates/picks-topics/prepare"))
        code = ("import sys, datetime as dt; sys.path.insert(0, sys.argv[1]); import recap; t = dt.date.today(); w = dt.timedelta(days=1)\n"
                "recap.run(t - 6 * w, t, t, 3, 500)")
        r = subprocess.run([sys.executable, "-c", code, str(CODE / "templates" / "weekly-recap")], env=self.env, cwd=self.job, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(f"### {note} (", r.stdout)
        self.assertIn(f"(1 days old, {note}) - [ ] thing1", r.stdout)


class InFolders(Scripts):
    """Sorted by year and month."""
    FORMAT, PATH = "YYYY/MM/YYYY-MM-DD", "%Y/%m/%Y-%m-%d"


class DayAlone(Scripts):
    """The note's own name isn't the whole day."""
    FORMAT, PATH = "YYYY/MM/DD", "%Y/%m/%d"


class AtTheTop(Scripts):
    FOLDER, FORMAT, PATH = "", "YYYY-MM-DD", "%Y-%m-%d"

    def test_a_job_that_writes_the_daily_note_gets_only_todays(self):
        today = self.day(0)[1]
        today.write_text("here\n")
        (self.vault / "Diary.md").write_text("mine\n")
        code = """import sys, pathlib; sys.path.insert(0, sys.argv[1] + "/lib")
import jobs, permissions as p
r = p.Rules(web=True, write=["notes:{daily}"])
print(p.place_path(sys.argv[2], "notes:{daily}"), p.place_words("notes:{daily}"), p.covers(["notes:{daily}"], "notes:People"),
      p.covers(["notes:{daily}"], "notes"), p.covers(["notes"], "notes:{daily}"), bool(p.risk(r)), p._rule("Edit", p.place_path(".", "notes:{daily}")), sep="|")"""
        r = subprocess.run([sys.executable, "-c", code, str(CODE), str(self.job)], env=self.env, capture_output=True, text=True)
        self.assertEqual(r.stdout.strip(), f"{today}|today’s note|False|False|True|True|Edit(/{today})", r.stderr)
        # Confined to it, as a run is: bin/note changes it, and nothing else there.
        cmd = [sys.executable, str(CODE / "lib" / "landlock.py"), "--write", str(today), "--", sys.executable, str(CODE / "bin" / "note")]
        r = subprocess.run([*cmd, "--today", "- added"], env=self.env, capture_output=True, text=True)
        if "landlock: not available" in r.stderr:
            self.skipTest("no Landlock here")
        self.assertEqual((r.returncode, today.read_text()), (0, "here\n- added\n"), r.stderr)
        for args in (["Diary", "- no"], ["--day", self.day(2)[0].isoformat(), "- no"]):
            self.assertNotEqual(subprocess.run([*cmd, *args], env=self.env, capture_output=True, text=True).returncode, 0)
        self.assertEqual((self.vault / "Diary.md").read_text(), "mine\n")


if __name__ == "__main__":
    unittest.main()
