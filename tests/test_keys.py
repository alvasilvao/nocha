"""Keys between a space and Docker's volumes (bin/nocha, move_keys), and where Nocha looks for them."""
import os
import pathlib
import re
import sqlite3
import subprocess
import sys
import tempfile
import unittest

from support import CODE

SCRIPT = re.search(r"<<'PYTHON'\n(.*?)\nPYTHON\n", (CODE / "bin/nocha").read_text(), re.S)[1]


class Keys(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = pathlib.Path(tmp.name).resolve()
        self.data, self.secrets, self.tailscale = root / "data", root / "secrets", root / "tailscale"
        for d in (self.data / "state/tailscale", self.secrets, self.tailscale):
            d.mkdir(parents=True)
        self.env, self.kept, self.toml = self.data / ".env", self.secrets / "keys.env", self.data / "nocha.toml"
        self.toml.write_text('notes = "/notes"\n[voice]\nlanguages = ["English"]\n\n[folders]\ndaily = "D"\n')
        self.node = self.data / "state/tailscale/node"

    def move(self, way, ok=True):
        r = subprocess.run([sys.executable, "-I", "-", way, self.data, self.secrets, self.tailscale],
                           input=SCRIPT, capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode == 0, ok, r.stderr)
        return r.stderr

    def signed_in(self, text="key"):
        (self.node / "certs").mkdir(parents=True)
        (self.node / "tailscaled.state").write_text(text)
        (self.node / "certs/a.key").write_text("cert")

    def test_in_and_back(self):
        before = "VAPID_PUBLIC_KEY=abc\nMODEL_API_KEY='a $b'\n"
        toml = self.toml.read_text()
        self.env.write_text(before + "VOICE_PROVIDER=muse\n")
        self.signed_in()
        self.move("in")
        self.assertFalse(self.env.exists())
        self.assertFalse(self.node.exists())
        self.assertEqual(self.kept.read_text(), before)
        self.assertEqual(self.kept.stat().st_mode & 0o777, 0o600)
        self.assertIn('[voice]\nprovider = "muse"\nlanguages', self.toml.read_text())
        self.assertEqual((self.tailscale / "node/certs/a.key").read_text(), "cert")
        # Nothing left to move: nothing changes.
        self.assertEqual(self.move("in"), "")
        self.assertEqual(self.kept.read_text(), before)
        # An older version refuses a setting it doesn't know, and looks for the keys in the space.
        self.move("out")
        self.assertEqual(self.env.read_text(), before + "VOICE_PROVIDER=muse\n")
        self.assertEqual(self.toml.read_text(), toml)
        self.assertFalse(self.kept.exists())
        self.assertTrue((self.tailscale / "node/tailscaled.state").exists())

    def test_a_space_s_own_env_wins_and_the_rest_stays(self):
        self.kept.write_text("A=1\nB=2\n")
        self.env.write_text("export B=3\n")
        self.move("in")
        self.assertEqual(self.kept.read_text(), "A=1\nexport B=3\n")

    def test_a_sign_in_in_use_is_never_written_over(self):
        (self.tailscale / "node").mkdir()
        (self.tailscale / "node/tailscaled.state").write_text("in use")
        self.signed_in("another")
        self.move("in")
        self.assertEqual((self.tailscale / "node/tailscaled.state").read_text(), "in use")
        self.assertEqual([p.read_text() for p in self.tailscale.glob("node-from-space-*/tailscaled.state")], ["another"])
        self.assertFalse(self.node.exists())

    def test_what_cant_be_kept_isnt_removed(self):
        self.env.write_text("A=1\n")
        self.secrets.chmod(0o500)
        self.addCleanup(self.secrets.chmod, 0o700)
        self.move("in", ok=False)
        self.assertEqual(self.env.read_text(), "A=1\n")

    def test_links_are_refused(self):
        other = self.data / "other"
        other.write_text("A=1\n")
        self.env.symlink_to(other)
        self.move("in", ok=False)
        self.assertEqual(other.read_text(), "A=1\n")

    def test_scripts_read_them_there_and_runs_dont_get_them(self):
        self.kept.write_text("EXA_API_KEY=there\nPLAIN_NAME=x\n")
        self.env.write_text("EXA_API_KEY=here\n")
        code = ("import sys; sys.path.insert(0, sys.argv[1]); import jobs, runner; "
                "print(jobs.env_value('EXA_API_KEY'), 'PLAIN_NAME' in runner.run_env())")
        env = {**os.environ, "NOCHA_HOME": str(self.data), "NOTES_DIR": str(self.data), "PLAIN_NAME": "x"}
        for more, said in (({"NOCHA_SECRETS": str(self.secrets)}, "there False"), ({}, "here True")):
            r = subprocess.run([sys.executable, "-c", code, str(CODE / "lib")], env={**env, **more}, capture_output=True, text=True)
            self.assertEqual(r.stdout.strip(), said, r.stderr)

    def test_the_dump_has_no_signed_in_devices(self):
        db = self.data / "state/nocha.db"
        con = sqlite3.connect(db)
        con.executescript("PRAGMA journal_mode=WAL; PRAGMA user_version=7; CREATE TABLE messages(body); INSERT INTO messages VALUES('kept');"
                          "CREATE TABLE sessions(t); INSERT INTO sessions VALUES('gone-1');"
                          "CREATE TABLE push_subscriptions(t); INSERT INTO push_subscriptions VALUES('gone-2');")
        env = {**os.environ, "NOCHA_HOME": str(self.data), "NOTES_DIR": str(self.data / "notes")}
        (self.data / "notes").mkdir()
        for who in ("AUTHOR", "COMMITTER"):
            env |= {f"GIT_{who}_NAME": "E", f"GIT_{who}_EMAIL": "e@example.com"}
        subprocess.run(["git", "init", "-q", self.data], check=True)
        r = subprocess.run([CODE / "bin/nocha-backup"], env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        dump = (self.data / "backup/nocha.sql").read_text()
        self.assertIn("kept", dump)
        self.assertIn("CREATE TABLE sessions", dump)
        self.assertIn("PRAGMA user_version=7;", dump)
        self.assertNotIn("gone-", dump)
        self.assertEqual(con.execute("SELECT count(*) FROM sessions").fetchone()[0], 1)
        self.assertEqual(list((self.data / "state").glob("*dumping*")), [])
        con.close()


if __name__ == "__main__":
    unittest.main()
