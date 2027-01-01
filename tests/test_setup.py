"""The first `nocha setup` at a terminal: whether to open Nocha in the browser is a step before the download, and nothing
is asked after it. The real script, in a folder of the test's own, with its Docker, system and browser pretended."""
import os
import pathlib
import pty
import subprocess
import tempfile
import unittest

NOCHA = (pathlib.Path(__file__).resolve().parent.parent / "bin" / "nocha").read_text()
PRETENDED = '''
uname() { echo "$SYSTEM"; }
not_another() { :; }; checks() { :; }; lock() { :; }; confine_check() { :; }
fetch() { echo DOWNLOADING; }
update() { step "$STEPS of $STEPS  Starting it"; }
open() { echo "$*" >>"$HOME/opened"; }
cmd="${1:-}"
'''


class Setup(unittest.TestCase):
    def setup_says(self, answer, system="Darwin", **env):
        """What setup says at a terminal, and the pages it opened."""
        with tempfile.TemporaryDirectory() as t:
            home = pathlib.Path(t)
            (home / "app/bin").mkdir(parents=True)
            (home / "app/bin/nocha-space").symlink_to(pathlib.Path(__file__).resolve().parent.parent / "bin/nocha-space")
            (home / "app/RELEASE").write_text("")
            self.assertEqual(NOCHA.count('\ncmd="${1:-}"\n'), 1)
            (home / "app/bin/nocha").write_text(NOCHA.replace('\ncmd="${1:-}"\n', PRETENDED))
            env = {"PATH": os.environ["PATH"], "HOME": t, "TERM": "dumb", "TZ": "UTC", "SYSTEM": system, **env}
            master, end = pty.openpty()
            os.write(master, answer.encode() + b"\n")
            p = subprocess.Popen(["bash", str(home / "app/bin/nocha"), "setup", "--space", f"{t}/notes"],
                                 env=env, stdin=end, stdout=end, stderr=end, start_new_session=True)
            os.close(end)
            said = b""
            while True:
                try:
                    got = os.read(master, 4096)
                except OSError:
                    break
                if not got:
                    break
                said += got
            os.close(master)
            self.assertEqual(p.wait(30), 0, said.decode())
            opened = home / "opened"
            return said.decode(), opened.read_text().split() if opened.exists() else []

    def test_asked_before_the_download_and_opened_at_the_end(self):
        said, opened = self.setup_says("")
        order = ["in 5 steps", "1 of 5", "2 of 5", "3 of 5", "Open Nocha in your browser", "4 of 5", "DOWNLOADING",
                 "5 of 5", "Nocha is running", "Opening it"]
        at = [said.find(x) for x in order]
        self.assertNotIn(-1, at, said)
        self.assertEqual(at, sorted(at), said)
        self.assertEqual(said.count("[Y/n]"), 1)
        self.assertEqual(opened, ["http://127.0.0.1:8787"])

    def test_no_leaves_the_browser_alone(self):
        said, opened = self.setup_says("n")
        self.assertIn("Nocha is running", said)
        self.assertNotIn("Opening it", said)
        self.assertEqual(opened, [])

    def test_not_a_step_where_no_browser_can_be_opened(self):
        for where in ({"SSH_CONNECTION": "1"}, {"system": "Linux"}):
            said, opened = self.setup_says("", **where)
            self.assertIn("in 4 steps", said)
            self.assertIn("3 of 4  Getting Nocha", said)
            self.assertNotIn("[Y/n]", said)
            self.assertEqual(opened, [])


if __name__ == "__main__":
    unittest.main()
