"""install.sh where Nocha may be installed already, piped into bash as people run it, with a Docker and a launcher
that are pretended: everything is in a folder of the test's own, and the real Nocha is never asked."""
import os
import pathlib
import pty
import subprocess
import tempfile
import unittest

INSTALL = pathlib.Path(__file__).resolve().parent.parent / "install.sh"
# Its setup makes the data folder and names its image, as the real one does once it's live; does-<command> is run first.
LAUNCHER = '''#!/bin/sh
echo "$(basename "$0") %s $*${WAIT_RUNS:+ (waits $WAIT_RUNS s)}" >>"$HOME/did"
[ ! -e "$HOME/does-$1" ] || . "$HOME/does-$1"
[ ! -e "$HOME/fails-$1" ] || exit 1
[ "$1" != setup ] || echo NOCHA_IMAGE=nocha:new >>"$HOME/.local/share/nocha/.env"
'''
DOCKER = """#!/bin/sh
echo "docker $*" >>"$HOME/docker"
case "$*" in
*config_files*) cat "$HOME/from" 2>/dev/null ;;
*"image inspect"*) [ -e "$HOME/image-release" ]; exit ;;
*/app/RELEASE*) cat "$HOME/image-release" ;;
*State.Running*) [ "$4" = nocha-test ] && cat "$HOME/running" 2>/dev/null ;;
esac
exit 0
"""
# The release page's address is made up; the launcher is copied from a file.
CURL = """#!/bin/sh
case "$*" in *url_effective*) cat "$HOME/latest" 2>/dev/null; exit 0 ;; esac
[ ! -e "$HOME/offline" ] || exit 6
while [ "$1" != -o ]; do shift; done
cp "$HOME/new-launcher" "$2"
"""


class Install(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.home = pathlib.Path(t.name)
        self.app = self.home / ".local/share/nocha"
        self.data = self.home / "my notes/.nocha"
        self.notes = self.home / "my notes"
        self.write("stubs/docker", DOCKER, 0o755)
        self.write("stubs/curl", CURL, 0o755)
        self.write("new-launcher", LAUNCHER % "new")
        self.write("latest", "https://github.com/x/nocha/releases/tag/v0.5.10")

    def write(self, name, text, mode=0o644):
        p = self.home / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        p.chmod(mode)

    def install(self, release="v0.5.9"):
        self.write(".local/share/nocha/bin/nocha", LAUNCHER % "old", 0o755)
        self.write(".local/share/nocha/RELEASE", release + "\n")
        self.env = (f"NOCHA_CONTAINER=nocha-test\nNOCHA_PORT=8899\nNOCHA_SPACE={self.notes}\nNOCHA_SPACE_ID={'a'*32}\n"
                    "NOCHA_IMAGE=nocha:1\nNOCHA_PREVIOUS=nocha:0\n")
        self.write(".local/share/nocha/.env", self.env, 0o600)
        self.write("my notes/.nocha/nocha.toml", "old")
        self.write("my notes/.nocha/state/space-id", "a" * 32)
        self.write("my notes/a.md", "mine")

    def run_it(self, answers=None, args=""):
        """What it says and its exit code. `answers`: at a terminal, with these typed; None: no terminal."""
        env = {"PATH": f"{self.home}/stubs:{os.environ['PATH']}", "HOME": str(self.home), "TERM": "dumb"}
        cmd = ["bash", "-c", f"cat '{INSTALL}' | bash -s -- {args}"]
        if answers is None:
            r = subprocess.run(cmd, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                               timeout=30, start_new_session=True)
            return r.stdout + r.stderr, r.returncode
        pid, fd = pty.fork()
        if pid == 0:
            os.execvpe(cmd[0], cmd, env)
        os.write(fd, "".join(a + "\n" for a in answers).encode())
        said = b""
        while True:
            try:
                got = os.read(fd, 4096)
            except OSError:
                break
            if not got:
                break
            said += got
        os.close(fd)
        return said.decode(), os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])

    def did(self):
        p = self.home / "did"
        return p.read_text().splitlines() if p.exists() else []

    def untouched(self):
        self.assertEqual((self.app / ".env").read_text(), self.env)
        self.assertEqual((self.data / "nocha.toml").read_text(), "old")
        self.assertEqual((self.notes / "a.md").read_text(), "mine")
        self.assertEqual(list(self.home.glob("my notes-data-before-*")), [])

    def test_new_here(self):
        self.assertEqual(self.run_it(args="--space n")[1], 0)
        self.assertEqual(self.did(), ["nocha new setup --space n"])
        self.assertTrue((self.home / ".local/bin/nocha").samefile(self.app / "bin/nocha"))

    def test_another_nocha_is_said_before_anything_is_made(self):
        self.write("from", "/gone/compose.yml")
        said, code = self.run_it()
        self.assertEqual(code, 1)
        self.assertIn("already, set up from another folder. Nothing changed", said)
        self.assertFalse((self.home / ".local").exists())

    def test_another_nocha_after_a_rollback_is_named_by_its_folder(self):
        (self.home / "elsewhere").mkdir()
        self.write("from", f"{self.home}/elsewhere/compose.yml,/tmp/tmp.abc")
        said, code = self.run_it()
        self.assertEqual(code, 1)
        self.assertIn("set up from another folder (~/elsewhere). Nothing changed", said)

    def test_update_is_what_enter_does(self):
        self.install()
        said, code = self.run_it([""])
        self.assertIn("Nocha v0.5.9 is already installed (v0.5.10 is out)", said)
        self.assertEqual((code, self.did()), (0, ["nocha old update"]))
        self.untouched()

    def test_no_terminal_updates(self):
        self.install()
        self.run_it()
        self.assertEqual(self.did(), ["nocha old update"])
        self.untouched()

    def test_an_update_that_failed_is_offered_again(self):
        # Its files are the newest release's already; what runs isn't.
        self.install("v0.5.10")
        self.write("image-release", "v0.5.9\n")
        self.assertIn("Nocha v0.5.9 is already installed (v0.5.10 is out)", self.run_it([""])[0])
        self.assertEqual(self.did(), ["nocha old update"])

    def test_newest_not_known(self):
        self.install()
        (self.home / "latest").unlink()
        said, _ = self.run_it(["1"])
        self.assertIn("Nocha v0.5.9 is already installed.", said)
        self.assertEqual(self.did(), ["nocha old update"])

    def test_the_newest_is_kept_and_started_if_stopped(self):
        self.install("v0.5.10")
        self.write("running", "true")
        for answers in ([""], None):
            self.assertIn("it's running: http://127.0.0.1:8899", self.run_it(answers)[0])
        self.assertEqual(self.did(), [])
        self.write("running", "false")
        self.run_it([""])
        self.assertEqual(self.did(), ["nocha old start"])

    def test_options_and_an_unfinished_setup_go_to_setup(self):
        self.install()
        self.run_it([], args="--space n")
        self.write(".local/share/nocha/.env", "NOCHA_CONTAINER=nocha-test\n")
        self.run_it([])
        self.assertEqual(self.did(), ["nocha old setup --space n", "nocha old setup"])

    def test_nothing_changes_without_a_yes(self):
        self.install()
        for answers in (["3"], ["2", ""], ["2", "n"], ["x", "3"]):
            said, code = self.run_it(answers)
            self.assertIn("Nothing changed", said)
            self.assertEqual((code, self.did()), (0, []))
            self.untouched()

    def test_fresh_puts_everything_aside(self):
        self.install()
        said, code = self.run_it(["2", "y"])
        self.assertEqual(code, 0, said)
        self.assertEqual(self.did(), ["nocha old stop (waits 60 s)", "nocha new setup"])
        aside, = self.home.glob("my notes-data-before-*")
        self.assertEqual((aside / "nocha.toml").read_text(), "old")
        self.assertFalse(self.data.exists())
        self.assertEqual((self.notes / "a.md").read_text(), "mine")
        kept, = self.app.glob(".env.before-*")
        self.assertEqual(kept.read_text(), self.env)
        env = (self.app / ".env").read_text()
        for gone in ("NOCHA_IMAGE=nocha:1", "NOCHA_PREVIOUS", "NOCHA_SPACE"):
            self.assertNotIn(gone, env)
        for stays in ("NOCHA_CONTAINER=nocha-test\n", "NOCHA_PORT=8899\n",
                      "NOCHA_PI_VOLUME=nocha-test-pi-2"):
            self.assertIn(stays, env)
        self.assertEqual((self.app / ".env").stat().st_mode & 0o777, 0o600)
        docker = (self.home / "docker").read_text()
        self.assertIn("rm -f nocha-test nocha-test-tailscale nocha-test-updater", docker)
        self.assertNotIn("volume", docker)

    def test_fresh_twice_in_a_day(self):
        for _ in range(2):
            self.install()
            self.assertEqual(self.run_it(["2", "y"])[1], 0)
        self.assertEqual(len(list(self.home.glob("my notes-data-before-*"))), 2)

    def test_fresh_that_cant_start_leaves_it_as_it_was(self):
        self.install()
        self.write("offline", "")
        self.assertEqual(self.run_it(["2", "y"])[1], 1)
        self.assertEqual(self.did(), [])
        self.untouched()
        (self.home / "offline").unlink()
        self.write("fails-stop", "")
        self.assertEqual(self.run_it(["2", "y"])[1], 1)
        self.assertEqual(self.did(), ["nocha old stop (waits 60 s)", "nocha old start"])
        self.untouched()
        self.tidy()

    def tidy(self):
        """Nothing of a try at starting fresh is left in the install folder."""
        self.assertEqual(sorted(p.name for p in self.app.iterdir()), [".env", "RELEASE", "bin"])
        self.assertEqual([p.name for p in (self.app / "bin").iterdir()], ["nocha"])
        self.assertEqual((self.app / "RELEASE").read_text(), "v0.5.9\n")

    def test_fresh_that_cant_be_set_up_puts_the_old_one_back(self):
        self.install()
        self.write("fails-setup", "")
        self.write("does-setup", 'mkdir -p "$HOME/my notes/.nocha/jobs"; echo v9 >"$HOME/.local/share/nocha/RELEASE"\n')
        said, code = self.run_it(["2", "y"])
        self.assertEqual(code, 1)
        self.assertIn("putting back the Nocha from before", said)
        self.assertEqual(self.did(), ["nocha old stop (waits 60 s)", "nocha new setup", "nocha old start"])
        self.untouched()
        self.tidy()
        left, = self.home.glob("my notes-data-unfinished-*")
        self.assertTrue((left / "jobs").is_dir())

    def test_fresh_stopped_halfway_puts_the_old_one_back(self):
        self.install()
        self.write("does-setup", "kill -TERM $PPID; exit 1\n")
        said, code = self.run_it(["2", "y"])
        self.assertEqual(code, 1, said)
        self.assertEqual(self.did()[-1], "nocha old start")
        self.untouched()
        self.tidy()

    def test_fresh_stopped_once_its_live_stays(self):
        self.install()
        self.write("does-setup", 'echo NOCHA_IMAGE=nocha:new >>"$HOME/.local/share/nocha/.env"; kill -TERM $PPID; exit 1\n')
        said, code = self.run_it(["2", "y"])
        self.assertEqual(code, 130, said)
        self.assertEqual(self.did()[-1], "nocha new setup")
        self.assertEqual(len(list(self.home.glob("my notes-data-before-*"))), 1)

    def test_fresh_with_no_room_for_the_settings_changes_nothing(self):
        self.install()
        self.write("stubs/cp", '#!/bin/sh\ncase "$*" in *.env.before*) exit 1 ;; esac\nexec /bin/cp "$@"\n', 0o755)
        self.assertEqual(self.run_it(["2", "y"])[1], 1)
        self.assertEqual(self.did(), [])
        self.untouched()
        self.tidy()

    def test_fresh_never_copies_and_deletes(self):
        # The data folder is a disk of its own: mv would copy it, then delete it.
        self.install()
        self.write("stubs/df", f"""#!/bin/sh
echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
[ "$2" = "{self.data}" ] && echo "/dev/b 9 1 8 11% $2" || echo "/dev/a 9 1 8 11% /"
""", 0o755)
        said, code = self.run_it(["2", "y"])
        self.assertIn("nothing changed", said)
        self.assertEqual((code, self.did()), (1, []))
        self.untouched()

    def test_fresh_waits_for_no_update(self):
        self.install()
        self.write(".local/share/nocha/.env.lock.d/pid", str(os.getpid()))
        self.assertIn("an update is running", self.run_it(["2", "y"])[0])
        self.assertEqual(self.did(), [])
        self.untouched()


if __name__ == "__main__":
    unittest.main()
