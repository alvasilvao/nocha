"""templates/morning's prepare: due to-dos, and what it needs to catch a loose end once."""
import datetime as dt
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest

from support import CODE, NOTES, make_job

TODAY = dt.date.today()


class Morning(unittest.TestCase):
    def setUp(self):
        for folder in ("Daily", "Projects", "DMs"):
            shutil.rmtree(NOTES / folder, ignore_errors=True)
            (NOTES / folder).mkdir()
            self.addCleanup(shutil.rmtree, NOTES / folder)
        self.job = make_job("morning", 'label = "Morning"\n[rules]\nread = ["job", "notes"]\n')
        self.data = self.job.dir / "data"
        shutil.rmtree(self.data, ignore_errors=True)
        self.data.mkdir()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = os.path.join(tmp.name, "nocha.db")

    def prepare(self):
        r = subprocess.run([sys.executable, str(CODE / "templates" / "morning" / "prepare")], capture_output=True, text=True,
                           cwd=self.job.dir, env={**os.environ, "JOB_DIR": str(self.job.dir), "NOCHA_DB": self.db})
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_due_todos_from_every_note_but_dms(self):
        (NOTES / "Projects" / "Shed.md").write_text(f"- [ ] order the wood 📅 {TODAY}\n- [ ] paint 📅 {TODAY + dt.timedelta(days=3)}\n")
        (NOTES / "DMs" / "Chat.md").write_text(f"- [ ] a secret 📅 {TODAY}\n")
        out = self.prepare()
        self.assertIn(f"- [ ] order the wood 📅 {TODAY}  (in [[Projects/Shed]])", out)
        self.assertNotIn("paint", out)
        self.assertNotIn("a secret", out)
        self.assertNotIn("DMs/Chat", out)

    def test_only_notes_changed_since_the_watch_list(self):
        old, new = NOTES / "Projects" / "Old.md", NOTES / "Projects" / "New.md"
        for f in (old, new):
            f.write_text("Call the bank\n")
        loops = self.data / "loops.txt"
        loops.write_text("2026-01-02 | call the bank | Projects/Old | said on Monday\n")
        os.utime(loops, (1_800_000_000, 1_800_000_000))
        os.utime(old, (1_799_999_000, 1_799_999_000))
        os.utime(new, (1_800_001_000, 1_800_001_000))
        out = self.prepare()
        self.assertIn("call the bank | Projects/Old | said on Monday", out)
        self.assertIn("- [[Projects/New]]", out)
        self.assertNotIn("- [[Projects/Old]]", out)

    def test_what_it_asked_comes_with_my_answer(self):
        (self.data / "2026-01-02.md").write_text("# ☀️ Friday\n\n🧵 Did you call the bank?\n")
        (self.data / "2026-01-03.md").write_text("# ☀️ Saturday\n\nNothing asked.\n")
        db = sqlite3.connect(self.db)
        db.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, thread_id INTEGER, author TEXT, body TEXT, source TEXT)")
        db.execute("INSERT INTO messages VALUES (1, NULL, 'morning', 'x', 'file:morning/data/2026-01-02.md')")
        db.execute("INSERT INTO messages VALUES (2, 1, 'me', 'Done, drop it', NULL)")
        db.commit()
        db.close()
        out = self.prepare()
        self.assertIn("- 2026-01-02: 🧵 Did you call the bank?\n  I answered: Done, drop it", out)
        self.assertNotIn("Nothing asked", out)


if __name__ == "__main__":
    unittest.main()
