"""A space deleted whole, back from the recovery volume's copies: bin/nocha-backup, then bin/nocha's recover_files."""
import os
import pathlib
import shutil
import sqlite3
import subprocess
import tempfile
import unittest

from support import CODE

ID = "0123456789abcdef0123456789abcdef"
SCRIPT = (CODE / "bin/nocha").read_text().split("recover_files() {\n  cat <<'BASH'\n", 1)[1].split("\nBASH\n", 1)[0]


class Recover(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name).resolve()
        self.notes, self.home, self.copies = self.root / "notes", self.root / "data", self.root / "recovery"
        self.notes.mkdir()
        self.env = {**os.environ, "HOME": str(self.root), "NOCHA_HOME": str(self.home), "NOTES_DIR": str(self.notes), "NOCHA_RECOVERY": str(self.copies)}
        for name in ("NOCHA_SPACE_ID", "NOCHA_DAILY"):
            self.env.pop(name, None)
        for who in ("AUTHOR", "COMMITTER"):
            self.env |= {f"GIT_{who}_NAME": "Example", f"GIT_{who}_EMAIL": "test@example.com"}
        self.run_it(CODE / "bin/nocha-init", "--notes", "/notes")
        self.write(self.notes / "Note.md", "a note\n")
        self.write(self.home / "jobs/sky/job.toml", "x\n")
        self.write(self.home / "state/notes-history", "on\n")
        self.write(self.home / "state/pi-sessions/-data-jobs-sky/s.jsonl", "a conversation\n")
        self.write(self.home / "state/runs/sky.jsonl", "made again\n")
        db = sqlite3.connect(self.home / "state/nocha.db")
        db.executescript("CREATE TABLE messages (body TEXT); INSERT INTO messages VALUES ('a post'); PRAGMA user_version = 7;")
        db.close()

    def write(self, file, text):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)

    def run_it(self, *cmd, ok=True, **more):
        r = subprocess.run([str(c) for c in cmd], env=self.env, capture_output=True, text=True, timeout=60, **more)
        if ok:
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return r

    def recover(self, **more):
        self.space = self.root / "again"
        self.space.mkdir(exist_ok=True)
        return self.run_it("bash", "-s", self.copies, self.space, ID, input=SCRIPT, **more)

    def test_all_of_it_comes_back(self):
        self.run_it(CODE / "bin/nocha-backup")
        shutil.rmtree(self.notes)
        shutil.rmtree(self.home)
        self.recover()
        data = self.space / ".nocha"
        self.assertEqual((self.space / "Note.md").read_text(), "a note\n")
        self.assertEqual((data / "jobs/sky/job.toml").read_text(), "x\n")
        self.assertEqual((data / "state/pi-sessions/-data-jobs-sky/s.jsonl").read_text(), "a conversation\n")
        self.assertEqual((data / "state/notes-history").read_text(), "on\n")
        self.assertEqual((data / "state/space-id").read_text().strip(), ID)
        self.assertFalse((data / "state/runs").exists())
        db = sqlite3.connect(data / "state/nocha.db")
        self.addCleanup(db.close)
        self.assertEqual(db.execute("SELECT body FROM messages").fetchall(), [("a post",)])
        self.assertEqual(db.execute("PRAGMA user_version").fetchone(), (7,))
        self.run_it("python3", CODE / "bin/nocha-space", self.space, "--trust")  # and it opens

    def test_without_a_notes_history_it_says_the_notes_arent_there(self):
        (self.home / "state/notes-history").write_text("off\n")
        self.run_it(CODE / "bin/nocha-backup")
        self.assertIn("Your notes aren't in it", self.recover().stderr)
        self.assertTrue((self.space / ".nocha/jobs/sky/job.toml").is_file())

    def test_nothing_to_recover(self):
        self.copies.mkdir()
        r = self.recover(ok=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("no copy of this space", r.stderr)

    def test_a_history_made_anew_keeps_the_earlier_one(self):
        self.run_it(CODE / "bin/nocha-backup")
        shutil.rmtree(self.home / ".git")
        self.env |= {"GIT_AUTHOR_DATE": "2030-01-01T00:00:00Z", "GIT_COMMITTER_DATE": "2030-01-01T00:00:00Z"}  # not the same commits again
        self.run_it(CODE / "bin/nocha-init")
        self.assertIn("the earlier one is kept", self.run_it(CODE / "bin/nocha-backup").stderr)
        branches = self.run_it("git", "--git-dir", self.copies / "nocha.git", "branch").stdout
        self.assertIn("before-", branches)

    def test_a_repository_in_a_conversations_folder_isnt_followed(self):
        ran = self.root / "ran"
        bad = self.home / "state/pi-sessions/bad"
        self.write(bad / "s.jsonl", "x\n")
        self.run_it("git", "init", "-q", bad)
        self.run_it("git", "-C", bad, "config", "core.fsmonitor", f"touch {ran}; true")
        self.run_it(CODE / "bin/nocha-backup")
        kept = self.run_it("git", "-C", self.home, "ls-files").stdout
        self.assertNotIn("bad", kept)
        self.assertFalse(ran.exists())
        # Nor one made where a conversation is already kept, or whose name has what a pattern means.
        for folder in (self.home / "state/pi-sessions/-data-jobs-sky", self.home / "jobs/[sky] a*b"):
            self.write(folder / "s.jsonl", "more\n")
            self.run_it("git", "init", "-q", folder)
            self.run_it("git", "-C", folder, "config", "core.fsmonitor", f"touch {ran}; true")
        self.run_it(CODE / "bin/nocha-backup")
        self.assertFalse(ran.exists())
        self.assertNotIn("a*b", self.run_it("git", "-C", self.home, "ls-files").stdout)

    def test_a_conversation_thats_gone_leaves_the_next_backup(self):
        self.run_it(CODE / "bin/nocha-backup")
        (self.home / "state/pi-sessions/-data-jobs-sky/s.jsonl").unlink()
        self.run_it(CODE / "bin/nocha-backup")
        self.assertNotIn("s.jsonl", self.run_it("git", "-C", self.home, "ls-files").stdout)


if __name__ == "__main__":
    unittest.main()
