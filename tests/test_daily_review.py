"""templates/daily-review/after: what counts as the note having changed while the review ran."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
AFTER = ROOT / "templates" / "daily-review" / "after"

SEEN = "- [ ] call the bank\n- 09:00 up early\n- [x] bins ✅ 2026-12-13\n- \n"
TIDIED = "- 09:00 up early\n\n## To do\n- [ ] call the bank\n\n## Done\n- [x] bins ✅ 2026-12-13\n"
RESULT = "> 🗒 A day.\n\n## Log\n- 09:00 Up early.\n\n## To do\n- [ ] Call the bank\n\n## Done\n- [x] bins ✅ 2026-12-13\n"


def run(now, seen=SEEN, *, result=RESULT, pages=(), written=None):
    """Runs after with the note reading `now`; its exit code, the note, and the archive's text (or None)."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = pathlib.Path(tmp)
        notes, home, data = tmp / "notes", tmp / "nocha", tmp / "job" / "data"
        for d in (notes / "Daily", home, data):
            d.mkdir(parents=True)
        (home / "nocha.toml").write_text('[folders]\ndaily = "Daily"\n')
        note = notes / "Daily" / "2026-12-13.md"
        note.write_text(now)
        (data / "2026-12-13.note").write_text(seen)
        (data / "2026-12-13.pages").write_text(json.dumps(pages))
        (data / "2026-12-13.md").write_text(result)
        p = subprocess.run(
            [sys.executable, str(AFTER), "data/2026-12-13.md"], cwd=data.parent, capture_output=True, text=True,
            env={"PATH": "/usr/bin:/bin", "HOME": str(tmp), "NOTES_DIR": str(notes), "NOCHA_HOME": str(home),
                 "JOB_DIR": str(data.parent), "PYTHONPATH": os.pathsep.join(filter(None, sys.path)), "PYTHONDONTWRITEBYTECODE": "1"})
        archive = notes / "Archive" / "Daily" / "2026-12-13 (original).md"
        if written is not None:
            written.update({f.relative_to(notes).as_posix(): f.read_text() for f in notes.rglob("*.md")})
        return p, note.read_text(), archive.read_text() if archive.exists() else None


class After(unittest.TestCase):
    def test_organization_and_venue_are_separate(self):
        written = {}
        result = RESULT.replace("Up early.", "Watched [[Organizations/United]] at [[Places/Park]].")
        pages = [{"kind": "organization", "name": "United", "type": "football club",
                  "mention": "Won at Park"}]
        p, _, _ = run(SEEN, result=result, pages=pages, written=written)
        self.assertEqual(p.returncode, 0, p.stderr)
        club = written["Organizations/United.md"]
        self.assertIn("type: football club", club)
        self.assertIn("[[Daily/2026-12-13]] Won at Park", club)
        self.assertIn("Places/Park.md", written)
        self.assertNotIn("Places/United.md", written)

    def test_a_tag_lost_is_noticed_whatever_its_letters(self):
        for tag in ("#ñandú", "#2026-plan", "(#über)"):
            mine = SEEN + f"- seen {tag}\n"
            p, note, archive = run(mine, mine)
            self.assertEqual((p.returncode, note, archive), (1, mine, None), tag)
            self.assertIn(tag.strip("()"), p.stderr)

    def test_todos_moved_meanwhile_is_no_change(self):
        for now in (SEEN, TIDIED):
            p, note, archive = run(now)
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertIn("Up early.", note)
            self.assertIn("up early", archive)

    def test_words_changed_meanwhile_are_kept(self):
        for now in (SEEN + "- 23:59 one more\n", TIDIED.replace("[ ]", "[x]")):
            p, note, archive = run(now)
            self.assertNotEqual(p.returncode, 0)
            self.assertEqual(note, now)
            self.assertIsNone(archive)


if __name__ == "__main__":
    unittest.main()
