"""Use disposable spaces and the real preparation and Git commands without Docker."""
import os
from pathlib import Path
import runpy
import sqlite3
import sys
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
prepare = runpy.run_path(str(ROOT / "bin/nocha-space"))["prepare"]


class Spaces(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.space = self.root / "My notes å"
        self.space.mkdir()
        (self.space / "Note.md").write_text("a note")
        self.data = self.space / ".nocha"

    def initialize(self):
        identity = prepare(self.space)
        (self.data / "nocha.toml").write_text('notes = "/notes"\n')
        (self.data / ".env").write_text("SECRET=private")
        self.db = self.data / "state/nocha.db"
        con = sqlite3.connect(self.db)
        con.execute("CREATE TABLE messages(body TEXT)")
        con.execute("INSERT INTO messages VALUES ('saved')")
        con.commit()
        con.close()
        (self.data / "state/initializing").unlink()
        return identity

    def test_default_setup_and_switch(self):
        src = self.root / "app"
        (src / "bin").mkdir(parents=True)
        launcher = src / "bin/nocha"
        (launcher.parent / "nocha-space").symlink_to(ROOT / "bin/nocha-space")
        fake = '''
checks() { :; }
wait_runs() { :; }
compose() { :; }
start_it() { [[ "$NOTES" != "$HOME/Bad" ]] || fail "startup failed"; printf '%s\\n' "$NOTES" "$DATA" >"$HOME/mounted"; }
'''
        launcher.write_text((ROOT / "bin/nocha").read_text().replace('\ncmd="${1:-}"', fake + '\ncmd="${1:-}"'))
        settings = src / ".env"
        env = dict(PATH=os.environ["PATH"], HOME=str(self.root), NOCHA_ENV_FILE=str(settings))

        def run(*args, check=True):
            return subprocess.run(["bash", launcher, *args], env=env, stdin=subprocess.DEVNULL,
                                  capture_output=True, text=True, check=check)

        for args in (("setup", "--notes", self.space), ("setup", "--data", self.space), ("migrate",)):
            self.assertNotEqual(run(*args, check=False).returncode, 0)
        original = f"NOCHA_NOTES={self.space}\nNOCHA_DATA={self.root}/old\nNOCHA_IMAGE=test\n"
        settings.write_text(original)
        self.assertNotEqual(run("setup", "--no-start", check=False).returncode, 0)
        self.assertEqual(settings.read_text(), original)
        self.assertFalse(self.data.exists())
        settings.unlink()
        run("setup", "--no-start")
        first = self.root / "Nocha"
        original_id = (first / ".nocha/state/space-id").read_text()
        self.assertIn(f"NOCHA_SPACE={first}\n", settings.read_text())
        self.assertNotIn("NOCHA_NOTES=", settings.read_text())
        self.assertNotIn("NOCHA_DATA=", settings.read_text())
        self.assertIn(str(first), run("space").stdout)
        with settings.open("a") as f:
            f.write("NOCHA_IMAGE=test\n")
        run("space", self.space)
        self.assertEqual((self.root / "mounted").read_text().splitlines(), [str(self.space), str(self.data)])
        self.assertNotEqual(original_id, (self.data / "state/space-id").read_text())
        self.assertEqual((first / ".nocha/state/space-id").read_text(), original_id)
        self.assertNotEqual(run("space", first, check=False).returncode, 0)  # cannot grant trust without a terminal
        self.assertIn(str(self.space), run("space").stdout)
        bad = self.root / "Bad"
        bad.mkdir()
        original = settings.read_text()
        self.assertIn("Restored", run("space", bad, check=False).stderr)
        self.assertEqual(settings.read_text(), original)
        self.assertEqual((self.root / "mounted").read_text().splitlines(), [str(self.space), str(self.data)])
        (self.data / "state/space-id").write_text("wrong")
        self.assertNotEqual(run("start", check=False).returncode, 0)

    def test_move_reopen_and_trust(self):
        identity = self.initialize()
        self.assertRegex(identity, "^[a-f0-9]{32}$")
        moved = self.space.rename(self.root / "Moved")
        with self.assertRaises(SystemExit):
            prepare(moved)
        self.assertEqual(prepare(moved, trusted=True), identity)

    def test_no_following_links_or_overwriting(self):
        other = self.root / "other"
        other.mkdir()
        self.data.symlink_to(other)
        with self.assertRaises(SystemExit):
            prepare(self.space, trusted=True)
        self.data.unlink()
        (self.space / ".Nocha").mkdir()
        with self.assertRaises(SystemExit):
            prepare(self.space)
        self.assertFalse((other / "state/space-id").exists())

    def test_invalid_database_does_not_activate(self):
        self.initialize()
        self.db.write_text("broken")
        with self.assertRaises(sqlite3.DatabaseError):
            prepare(self.space, trusted=True)
        self.assertEqual(self.db.read_text(), "broken")

    def test_notes_history_is_independent_and_private(self):
        env = dict(os.environ, PYTHONPATH=os.pathsep.join(sys.path), HOME=str(self.root), NOCHA_HOME=str(self.data), NOTES_DIR=str(self.space),
                   NOCHA_RECOVERY=str(self.root / "recovery"))
        env.pop("NOCHA_SPACE_ID", None)
        for who in ("AUTHOR", "COMMITTER"):
            env[f"GIT_{who}_NAME"] = "Example"
            env[f"GIT_{who}_EMAIL"] = "test@example.com"
        subprocess.run(["git", "init", "-q", self.space], check=True, env=env)
        self.initialize()
        (self.data / "state/notes-history").write_text("on")
        subprocess.run([ROOT / "bin/notes-commit"], check=True, env=env)
        files = subprocess.check_output(["git", "-C", self.root / "recovery/notes.git", "ls-tree", "-r",
                                         "--name-only", "main"], text=True)
        self.assertIn("Note.md", files)
        self.assertNotIn(".nocha", files)
        subprocess.run(["git", "-C", self.space, "add", "-f", ".nocha/.env"], check=True, env=env)
        result = subprocess.run([ROOT / "bin/notes-commit"], env=env, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
