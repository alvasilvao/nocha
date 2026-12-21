"""bin/note: adds lines to a note, in the vault nocha.toml names; never in an off-limits folder."""
import datetime as dt
import pathlib
import subprocess
import unittest

from support import CODE, NOTES, vault_rules


def note(*args, text=None):
    return subprocess.run([str(CODE / "bin" / "note"), *args], input=text, capture_output=True, text=True)


class Note(unittest.TestCase):
    def setUp(self):
        vault_rules(deny=["Edit(./Jobs/**)", "Edit(./Archive/**)"])

    def test_adds_to_a_note_in_the_vault_nocha_toml_names(self):
        r = note("Inbox/List", "- milk")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("- milk", (NOTES / "Inbox" / "List.md").read_text())

    def test_under_a_heading_once(self):
        for _ in range(2):
            note("Inbox/Plan", "--section", "To do", "--unique", text="- [ ] call the bank\n")
        body = (NOTES / "Inbox" / "Plan.md").read_text()
        self.assertEqual(body.count("call the bank"), 1)
        self.assertIn("## To do", body)

    def test_today(self):
        (NOTES / "Templates").mkdir(exist_ok=True)
        (NOTES / "Templates" / "Daily.md").write_text("# {{date:dddd}}\n\n## Log\n")
        r = note("--today", "--section", "Log", "- 08:00 coffee")
        self.assertEqual(r.returncode, 0, r.stderr)
        day = dt.date.today()
        body = (NOTES / "Daily" / f"{day:%Y-%m-%d}.md").read_text()
        self.assertTrue(body.startswith(f"# {day:%A}"))
        self.assertIn("## Log\n- 08:00 coffee", body)

    def test_refuses_off_limits_folders_and_paths_out(self):
        for target in ("Jobs/Football/x", "Archive/old", "../escape", ".claude/settings", "Inbox/a[b]"):
            with self.subTest(target=target):
                r = note(target, "hi")
                self.assertNotEqual(r.returncode, 0)
        self.assertFalse((NOTES / "Jobs").exists())
        self.assertIn("off limits", note("Jobs/x", "hi").stderr)


if __name__ == "__main__":
    unittest.main()


class Links(unittest.TestCase):
    """A run could make a note a link to a file elsewhere: bin/note never writes through one (it
    resolves the note's real path and keeps it in the vault)."""

    def setUp(self):
        vault_rules()
        import tempfile
        self.out = pathlib.Path(tempfile.mkdtemp(dir=NOTES.parent))
        (self.out / "secret.md").write_text("mine\n")

    def test_a_note_that_is_a_link(self):
        link = NOTES / "Linked.md"
        link.symlink_to(self.out / "secret.md")
        try:
            r = note("Linked", "- more")
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("outside the notes folder", r.stderr)
            self.assertEqual((self.out / "secret.md").read_text(), "mine\n")
        finally:
            link.unlink()

    def test_a_folder_that_links_out(self):
        link = NOTES / "Out"
        link.symlink_to(self.out)
        try:
            r = note("Out/New", "- x")
            self.assertIn("outside the notes folder", r.stderr)
            self.assertFalse((self.out / "New.md").exists())
        finally:
            link.unlink()
