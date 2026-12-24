"""What bin/nocha says when the lock on each job doesn't work on this computer's folders (confine_check), with a
Docker, a system and a Docker Desktop that are pretended."""
import os
import pathlib
import pty
import subprocess
import tempfile
import unittest

NOCHA = (pathlib.Path(__file__).resolve().parent.parent / "bin" / "nocha").read_text()


def function(name):
    """One function of the script: on one line, or down to the } that starts a line."""
    lines = NOCHA.splitlines()
    first = next(i for i, x in enumerate(lines) if x.startswith(f"{name}() {{"))
    last = first if lines[first].endswith("}") else lines.index("}", first)
    return "\n".join(lines[first:last + 1])


FUNCTIONS = "\n".join(function(n) for n in ("ok", "short", "doing", "yes", "confine_state", "confine_wait", "confine_check"))


class ConfineCheck(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.t = pathlib.Path(t.name)

    def check(self, system="Darwin", docker="Docker Desktop", refused="/data /notes", answer=None, opens="", **env):
        """What it says, and whether Docker Desktop was opened. `answer`: at a terminal, with this typed."""
        (self.t / "refused").write_text(refused)
        script = f"""set -euo pipefail
NAME=fake SRC="$HOME/app" INSIDE="${{INSIDE:-}}" DOCKER_APP="$HOME"
uname() {{ echo {system}; }}
sleep() {{ command sleep 0.05; }}
open() {{ echo opened >"$HOME/opened"; {opens or ':'}; }}
docker() {{
  if [[ $1 == info ]]; then echo "{docker}"; return; fi
  [[ " $(cat "$HOME/refused") " != *" down "* ]] || return 1
  [[ " $(cat "$HOME/refused") " != *" ${{*: -1}} "* ]] || return 3
}}
{FUNCTIONS}
confine_check
echo went on"""
        env = {"PATH": os.environ["PATH"], "HOME": str(self.t), "NOCHA_CONFINE_WAIT": "1", **env}
        stdin = subprocess.DEVNULL
        if answer is not None:
            master, stdin = pty.openpty()
            self.addCleanup(os.close, master)
            self.addCleanup(os.close, stdin)
            os.write(master, answer.encode() + b"\n")
        r = subprocess.run(["bash", "-c", script], env=env, stdin=stdin, capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("went on", r.stdout)
        return r.stderr, (self.t / "opened").exists()

    def test_nothing_said_when_it_works_or_cant_be_asked(self):
        self.assertEqual(self.check(refused=""), ("", False))
        self.assertEqual(self.check(refused="down"), ("", False))

    def test_your_notes_are_tried_too(self):
        self.assertIn("Jobs can't run yet", self.check(refused="/notes")[0])

    def test_a_mac_opens_docker_and_waits_for_the_change(self):
        # Docker restarts in between: for a while nothing answers.
        change = '(command sleep 0.2; echo down >"$HOME/refused"; command sleep 0.2; : >"$HOME/refused") >/dev/null 2>&1 & true'
        said, opened = self.check(answer="", opens=change, NOCHA_CONFINE_WAIT="20")
        self.assertTrue(opened)
        self.assertIn("gRPC FUSE", said)
        self.assertIn("Apple Virtualization framework", said)
        self.assertIn("Jobs can run", said)
        self.assertNotIn("bin/nocha start", said)

    def test_a_mac_where_it_isnt_changed(self):
        said, opened = self.check(answer="")
        self.assertTrue(opened)
        self.assertIn("Not changed yet", said)
        self.assertIn("~/app/bin/nocha start", said)

    def test_a_mac_where_you_say_no_or_nobody_is_there(self):
        for how in ({"answer": "n"}, {}, {"answer": "", "SSH_CONNECTION": "1 2 3 4"}):
            said, opened = self.check(**how)
            self.assertFalse(opened)
            self.assertIn("gRPC FUSE", said)
            self.assertIn("~/app/bin/nocha start", said)

    def test_linux_isnt_told_about_a_mac(self):
        said, _ = self.check(system="Linux", answer="")
        self.assertIn("Docker Engine", said)
        self.assertNotIn("gRPC", said)
        said, _ = self.check(system="Linux", docker="Ubuntu 24.04", answer="")
        self.assertIn("own disk", said)
        self.assertNotIn("gRPC", said)

    def test_the_updater_doesnt_take_its_own_system_for_the_computers(self):
        self.assertIn("On a Mac", self.check(system="Linux", INSIDE="1")[0])


if __name__ == "__main__":
    unittest.main()
