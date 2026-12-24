import json
import os
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "lib"))
import folders  # noqa: E402


class Folders(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.home = pathlib.Path(t.name).resolve()
        for d in ("Vault/.obsidian", ".ssh", "nocha/state", "Documents/nocha", "Documents/Notes"):
            (self.home / d).mkdir(parents=True)
        (self.home / "Vault" / "A.md").write_text("a")
        (self.home / "out").symlink_to("/etc")
        self.own = [self.home / "nocha", self.home / "Documents" / "nocha"]

    def test_lists_neither_hidden_folders_nor_nochas_nor_links(self):
        b = folders.browse("", self.home, self.own)
        self.assertEqual([f["name"] for f in b["folders"]], ["Vault", "Documents"])
        self.assertEqual((b["folders"][0]["notes"], b["folders"][0]["vault"], b["usable"]), (1, True, False))

    def test_stays_inside_home(self):
        for path in ("/etc", str(self.home / ".ssh"), str(self.home / "out"), str(self.home / "Vault" / ".." / "..")):
            self.assertEqual(folders.browse(path, self.home, self.own)["path"], str(self.home), path)
            self.assertIsNone(folders.usable(path, self.home, self.own)[0], path)

    def test_not_all_of_home_nor_around_nocha(self):
        for path in (self.home, self.home / "Documents", self.home / "nocha" / "state"):
            self.assertIsNone(folders.usable(path, self.home, self.own)[0], path)
        self.assertEqual(folders.usable(self.home / "Documents" / "Notes", self.home, self.own)[0], self.home / "Documents" / "Notes")

    def test_a_name_docker_would_cut_short(self):
        for name, ok in (("Notes #1", False), ("Notes#1", True), ("My notes", True)):
            (self.home / name).mkdir()
            self.assertEqual(folders.usable(self.home / name, self.home, self.own)[0] is not None, ok, name)

    def test_a_request_is_taken_once_and_never_through_a_link(self):
        f = self.home / "notes"
        f.write_text(json.dumps({"path": "/x"}))
        self.assertEqual(folders.request(f), {"path": "/x"})
        self.assertIsNone(folders.request(f))
        f.symlink_to(self.home / "Vault" / "A.md")
        self.assertIsNone(folders.request(f))
        self.assertTrue(os.path.exists(self.home / "Vault" / "A.md"))


if __name__ == "__main__":
    unittest.main()
