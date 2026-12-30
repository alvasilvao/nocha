import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "lib"))
import folders  # noqa: E402

NOCHA = (pathlib.Path(__file__).resolve().parent.parent / "bin" / "nocha").read_text()
HOLDABLE = re.search(r"^holdable\(\) \{.*?^\}\n", NOCHA, re.M | re.S).group()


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

    def test_a_slow_disk_costs_counts_not_the_list(self):
        many = self.home / "Many"
        for i in range(100):
            (many / f"F{i:03}" / "a" / "b").mkdir(parents=True)
        (many / "F099" / ".obsidian").mkdir()
        real = os.scandir

        def slow(p):  # a Mac's folders, through Docker
            time.sleep(0.05)
            return real(p)

        with mock.patch.object(os, "scandir", slow):
            start = time.monotonic()
            b = folders.browse(str(many), self.home, [], seconds=0.3)
            took = time.monotonic() - start
        self.assertLess(took, 2)  # one after another: 15 s
        self.assertEqual([f["name"] for f in b["folders"][:2]], ["F099", "F000"])
        self.assertEqual(len(b["folders"]), 100)
        self.assertIn(None, [f["notes"] for f in b["folders"]])

    def test_stays_inside_home(self):
        for path in ("/etc", str(self.home / ".ssh"), str(self.home / "out"), str(self.home / "Vault" / ".." / "..")):
            self.assertEqual(folders.browse(path, self.home, self.own)["path"], str(self.home), path)
            self.assertIsNone(folders.usable(path, self.home, self.own)[0], path)

    def test_not_all_of_home_nor_around_nocha(self):
        for path in (self.home, self.home / "Documents", self.home / "nocha" / "state"):
            self.assertIsNone(folders.usable(path, self.home, self.own)[0], path)
        self.assertEqual(folders.usable(self.home / "Documents" / "Notes", self.home, self.own)[0], self.home / "Documents" / "Notes")

    def test_a_name_docker_would_cut_short(self):
        for name, ok in (("Notes #1", False), ("Notes#1", True), ("My notes", True), ("Pay$lips", False), ("o'x", False),
                         ('q"x', False), ("b\\c", False), ("n\nl", False), ("ünï", True)):
            (self.home / name).mkdir()
            # In setup's words too (bin/nocha, holdable).
            r = subprocess.run(["bash", "-c", HOLDABLE + '\nholdable "$1"', "x", str(self.home / name)])
            self.assertEqual(r.returncode == 0, ok, name)
            self.assertEqual(folders.usable(self.home / name, self.home, self.own)[0] is not None, ok, name)

    def test_single_reader_checks_canonical_selection(self):
        vault = self.home / "Vault"
        (self.home / "alias").symlink_to(vault)
        for path in (self.home, self.home / "alias", self.home / ".ssh", self.home / "Documents", self.home / "nocha"):
            self.assertIn("problem", folders.read_folder("take", str(path), self.home, self.own))
        self.assertEqual(folders.read_folder("take", str(vault), self.home, self.own), {"selected": str(vault)})

    def test_reader_gets_only_home_and_a_request_on_stdin(self):
        def run(cmd, **kwargs):
            self.assertIn("--rm", cmd)
            self.assertIn("--read-only", cmd)
            self.assertEqual(cmd[cmd.index("--network") + 1], "none")
            self.assertEqual(cmd[cmd.index("-v") + 1], f"{self.home}:{self.home}:ro")
            self.assertEqual(cmd.count("-v"), 1)
            self.assertNotIn(str(self.home / "Vault"), cmd)
            self.assertNotIn("docker.sock", " ".join(cmd))
            # Run the actual reader with the same arguments, without a daemon.
            return original([sys.executable, "-I", folders.__file__, *cmd[cmd.index("reader"):]], **kwargs)
        original = subprocess.run
        with mock.patch.dict(os.environ, NOCHA_UPDATER_IMAGE="test-image"), mock.patch.object(subprocess, "run", run):
            reply = folders.isolated("browse", str(self.home / "Vault"), str(self.home), list(map(str, self.own)))
            self.assertTrue(reply["here"]["vault"])
            self.assertEqual(reply["here"]["notes"], 1)

    def test_invalid_requests_are_discarded(self):
        f = self.home / "request"
        for obj in ({"path": "/x", "cmd": "extra"}, {"path": "/x\n"}, {"path": []}, {"path": "x" * 8193}):
            f.write_text(json.dumps(obj))
            self.assertIsNone(folders.request(f))
        f.write_text('{"path":"/x"}')
        os.utime(f, (1, 1))
        self.assertIsNone(folders.request(f))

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
