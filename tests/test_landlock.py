"""lib/landlock.py: the container runner's confinement. Runs on the host, or in a
default container to check it there too:
    docker run --rm --user 1000 -v "$PWD":/code:ro -w /code/tests python:3.12-slim python3 -m unittest test_landlock
"""
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

CODE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(CODE / "lib"))
import landlock  # noqa: E402

TOOL = CODE / "lib" / "landlock.py"


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Confined(unittest.TestCase):
    def setUp(self):
        # Not under /tmp's tempdir when /tmp is a write place: here only the job's data, the
        # vault (Jobs/ kept) and /dev are.
        self.tmp = tempfile.TemporaryDirectory()
        h = self.h = pathlib.Path(self.tmp.name)
        for d in ("job/data", "job/other", "notes/Research", "notes/Jobs"):
            (h / d).mkdir(parents=True)
        (h / "notes/top.md").write_text("old\n")
        (h / "notes/Research/n.md").write_text("a note\n")
        (h / "job/job.toml").write_text("label = 'x'\n")

    def tearDown(self):
        self.tmp.cleanup()

    def sh(self, script):
        h = self.h
        cmd = [sys.executable, str(TOOL), "--write", str(h / "job/data"), str(h / "notes"), "/dev",
               "--keep", str(h / "notes/Jobs"), "--", "sh", "-c", script]
        return subprocess.run(cmd, capture_output=True, text=True)

    def allowed(self, script):
        r = self.sh(script)
        self.assertEqual(r.returncode, 0, r.stderr)

    def refused(self, script):
        r = self.sh(script)
        self.assertNotEqual(r.returncode, 0, script)
        self.assertIn("ermission denied", r.stderr)

    def test_writes_its_places(self):
        h = self.h
        self.allowed(f"echo x > {h}/job/data/r.md && mkdir {h}/job/data/sub && echo x > /dev/null")
        self.allowed(f"echo x > {h}/notes/Research/n.md && echo x >> {h}/notes/top.md")

    def test_refuses_anywhere_else(self):
        h = self.h
        for target in ("job/other/r.md", "job/job.toml", "x.db"):
            self.refused(f"echo x > {h}/{target}")

    def test_kept_folder_and_the_vault_root(self):
        h = self.h
        self.refused(f"echo x > {h}/notes/Jobs/c.md")
        self.refused(f"mv {h}/notes/Research/n.md {h}/notes/Jobs/n.md")
        # The price of Landlock: nothing new directly in the vault's root.
        self.refused(f"echo x > {h}/notes/new.md")
        self.refused(f"mkdir {h}/notes/Ideas")

    def test_a_kept_file_in_a_write_place(self):
        h = self.h
        (h / "job/prepare").write_text("#!/bin/sh\n")
        cmd = [sys.executable, str(TOOL), "--write", str(h / "job"), "--keep", str(h / "job/job.toml"),
               str(h / "job/prepare"), "--", "sh", "-c"]
        run = lambda script: subprocess.run([*cmd, script], capture_output=True, text=True)  # noqa: E731
        self.assertEqual(run(f"echo x > {h}/job/data/r.md && echo x > {h}/job/other/r.md").returncode, 0)
        for target in ("job.toml", "prepare"):
            self.assertNotEqual(run(f"echo x >> {h}/job/{target}").returncode, 0, target)
        self.assertNotEqual(run(f"rm -f {h}/job/prepare").returncode, 0)

    def test_a_link_doesnt_get_out(self):
        h = self.h
        self.refused(f"ln -s {h}/job/job.toml {h}/job/data/l; echo x > {h}/job/data/l")

    def test_what_it_cant_read_inside_its_places(self):
        h = self.h
        (h / "notes/Inbox/Art").mkdir(parents=True)
        (h / "notes/Inbox/Art/a.md").write_text("a secret\n")
        (h / "notes/Inbox/i.md").write_text("inbox\n")
        base = [sys.executable, str(TOOL), "--write", str(h / "notes"), "/dev", "--read", "/usr", "/bin", "/lib", "/lib64", "/etc",
                str(h / "notes"), "--unread", str(h / "notes/Inbox/Art"), str(h / "notes/Later"), "--", "sh", "-c"]
        run = lambda script: subprocess.run([*base, script], capture_output=True, text=True, cwd=h / "notes")  # noqa: E731
        r = run("cat Inbox/i.md Research/n.md top.md && echo x > Research/new.md && echo y >> Inbox/i.md && ls Inbox")
        self.assertEqual((r.returncode, r.stdout), (0, "inbox\na note\nold\nArt\ni.md\n"), r.stderr)
        for script in ("cat Inbox/Art/a.md", "mv Inbox/Art/a.md Research/b.md; cat Research/b.md", "mv Inbox/Art Inbox/B; cat Inbox/*/a.md",
                       "ln Inbox/*/a.md Research/c.md; cat Research/c.md", "mkdir Later; echo secret > Later/l.md; cat Later/l.md"):
            with self.subTest(script):
                self.assertNotIn("secret", run(script).stdout)

    def test_child_processes_too(self):
        h = self.h
        self.refused(f"{sys.executable} -c 'open(\"{h}/job/other/p\", \"w\")'")

    def test_grants_around_a_kept_folder(self):
        h = self.h
        got = landlock.grants([h / "job/data", h / "notes", h / "missing"], [h / "notes/Jobs"])
        self.assertEqual(got, [(str(h / "job/data"), True), (str(h / "notes/Research"), True),
                               (str(h / "notes/top.md"), False)])

    def test_a_link_in_a_carved_place_isnt_granted(self):
        h = self.h
        (h / "notes/Daily").symlink_to(h / "job/other")
        got = landlock.grants([h / "notes"], [h / "notes/Jobs"])
        self.assertNotIn(str(h / "notes/Daily"), [p for p, _ in got])
        r = self.sh(f"echo x > {h}/notes/Daily/f.md")
        self.assertNotEqual(r.returncode, 0)



@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Check(unittest.TestCase):
    """--check: whether a confined run can use a folder's files at all."""

    def test_a_folder_that_works(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertTrue(landlock.check(d))
            self.assertTrue(landlock.holds(d))
            self.assertEqual(os.listdir(d), [])  # nothing left behind

    def test_a_folder_that_cant_be_tried(self):
        self.assertTrue(landlock.holds("/nowhere"))


@unittest.skipUnless(landlock.abi() >= 4, "no Landlock network rules here (Linux 6.7 or later)")
class Network(unittest.TestCase):
    """--connect: a run reaches only the ports it's given, so not Nocha on localhost."""

    def setUp(self):
        import socket
        self.servers = []
        for _ in range(2):
            s = socket.socket()
            s.bind(("127.0.0.1", 0))
            s.listen()
            self.servers.append(s)
        self.ports = [s.getsockname()[1] for s in self.servers]

    def tearDown(self):
        for s in self.servers:
            s.close()

    def reach(self, port, connect):
        script = f"import socket; socket.create_connection(('127.0.0.1', {port}), timeout=2)"
        cmd = [sys.executable, str(TOOL), "--write", "/dev", "--connect", *map(str, connect), "--",
               sys.executable, "-c", script]
        return subprocess.run(cmd, capture_output=True, text=True)

    def test_an_allowed_port(self):
        r = self.reach(self.ports[0], [self.ports[0]])
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_any_other_port_is_refused(self):
        r = self.reach(self.ports[1], [self.ports[0]])
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("ermission denied", r.stderr)

    def test_no_way_out_but_plain_tcp(self):
        tries = {
            "udp": "socket.socket(socket.AF_INET, socket.SOCK_DGRAM)", "udp6": "socket.socket(socket.AF_INET6, socket.SOCK_DGRAM)",
            "ping": "socket.socket(socket.AF_INET, socket.SOCK_DGRAM, 1)", "raw flags": "socket.socket(socket.AF_INET, socket.SOCK_DGRAM | socket.SOCK_NONBLOCK)",
            "mptcp": "socket.socket(socket.AF_INET, socket.SOCK_STREAM, 262)", "sctp": "socket.socket(socket.AF_INET, socket.SOCK_STREAM, 132)",
            "vsock": "socket.socket(40, socket.SOCK_STREAM)",
            "sendto": f"socket.socket().sendto(b'x', 0x20000000, ('127.0.0.1', {self.ports[0]}))",
            "sendmsg": f"socket.socket().sendmsg([b'x'], [], 0x20000000, ('127.0.0.1', {self.ports[0]}))",
            "io_uring": "ring()"}
        works = {"tcp": f"socket.create_connection(('127.0.0.1', {self.ports[0]}), timeout=2).sendall(b'x')", "tcp6": "socket.socket(socket.AF_INET6)",
                 "pair": "socket.socketpair()", "unix": "socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)",
                 "netlink": "socket.socket(socket.AF_NETLINK, socket.SOCK_RAW)"}
        script = f"""import ctypes, os, socket
def ring():
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.syscall(425, 1, ctypes.create_string_buffer(120)) < 0:
        raise OSError(ctypes.get_errno(), "")
for name, code in {({**tries, **works})!r}.items():
    try:
        eval(code)
        print(name, 0, sep=":")
    except OSError as e:
        print(name, e.errno, sep=":")
"""
        r = subprocess.run([sys.executable, str(TOOL), "--write", "/dev", "--connect", str(self.ports[0]), "--",
                            "sh", "-c", 'exec "$0" -c "$1"', sys.executable, script], capture_output=True, text=True)
        self.assertEqual(dict(l.split(":") for l in r.stdout.split("\n") if l), {**dict.fromkeys(tries, "1"), **dict.fromkeys(works, "0")}, r.stderr)

    def test_the_filter_is_whole_on_every_machine(self):
        for machine in ("x86_64", "aarch64"):
            program = landlock._filter(machine)
            lines = [program[i:i + 8] for i in range(0, len(program), 8)]
            for i, line in enumerate(lines):  # every jump lands inside it
                if line[0] & 7 == 5:
                    self.assertLess(i + 1 + max(line[2], line[3]), len(lines))
        with self.assertRaises(landlock.Unavailable):
            landlock._filter("riscv64")

    def test_without_connect_the_network_is_open(self):
        cmd = [sys.executable, str(TOOL), "--write", "/dev", "--", sys.executable, "-c",
               f"import socket; socket.create_connection(('127.0.0.1', {self.ports[1]}), timeout=2)"]
        r = subprocess.run(cmd, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)


@unittest.skipUnless(landlock.abi() >= 4, "no Landlock network rules here (Linux 6.7 or later)")
class Supervised(unittest.TestCase):
    """What the supervisor does for a run: its sockets, and its files' modes and times."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.h = pathlib.Path(tmp.name).resolve()
        for d in ("in", "own/cmd", "out"):
            (self.h / d).mkdir(parents=True)
        for f in ("in/f", "own/key", "own/cmd/f", "out/f"):
            (self.h / f).write_text("x")
            (self.h / f).chmod(0o644)

    def run_it(self, *cmd, port=9, command=False):
        args = [sys.executable, str(TOOL), "--write", "/dev", str(self.h / "in"), str(self.h / "own"), "--connect", str(port),
                "--own", str(self.h / "own"), "--boxed", str(self.h / "own/cmd"), "--"]
        if command:
            args += [sys.executable, str(TOOL), "--write", "/dev", str(self.h / "in"), str(self.h / "own/cmd"), "--command", "--"]
        return subprocess.run([*args, *cmd], capture_output=True, text=True, timeout=30)

    def mode(self, f):
        return oct((self.h / f).stat().st_mode & 0o777)

    def test_its_port_at_another_address_is_refused(self):
        import socket
        host = subprocess.run(["hostname", "-I"], capture_output=True, text=True).stdout.split()
        host = next((a for a in host if "." in a), None)
        if not host:
            self.skipTest("no address but the loopback")
        with socket.socket() as s:
            s.bind(("0.0.0.0", 0))
            s.listen()
            port = s.getsockname()[1]
            script = "import socket, sys; socket.create_connection((sys.argv[1], int(sys.argv[2])), timeout=1)"
            self.assertEqual(self.run_it(sys.executable, "-c", script, "127.0.0.1", str(port), port=port).returncode, 0)
            self.assertNotEqual(self.run_it(sys.executable, "-c", script, host, str(port), port=port).returncode, 0)

    def test_modes_and_times_only_in_its_places(self):
        for path, ok in (("in/f", True), ("out/f", False)):
            with self.subTest(path):
                self.assertEqual(self.run_it("chmod", "600", str(self.h / path)).returncode == 0, ok)
                self.assertEqual(self.mode(path), "0o600" if ok else "0o644")
                self.run_it("touch", "-d", "2001-01-01", str(self.h / path))
                self.assertEqual((self.h / path).stat().st_mtime < 1e9, ok)

    def test_a_link_out_doesnt_lead_out(self):
        (self.h / "in/l").symlink_to(self.h / "out/f")
        self.assertNotEqual(self.run_it("chmod", "600", str(self.h / "in/l")).returncode, 0)
        self.assertNotEqual(self.run_it("chmod", "600", str(self.h / "in/../out/f")).returncode, 0)
        self.assertEqual(self.mode("out/f"), "0o644")

    def test_a_command_cant_change_whats_pis(self):
        key = str(self.h / "own/key")
        self.assertNotEqual(self.run_it("chmod", "600", key, command=True).returncode, 0)
        self.assertEqual(self.mode("own/key"), "0o644")
        self.assertEqual(self.run_it("chmod", "600", str(self.h / "own/cmd/f"), command=True).returncode, 0)
        self.assertEqual(self.run_it("chmod", "600", key).returncode, 0)  # Pi itself can

    def test_it_ends_as_the_run_does(self):
        self.assertEqual(self.run_it("sh", "-c", "exit 7").returncode, 7)
        self.assertEqual(self.run_it("sh", "-c", "kill -TERM $$").returncode, -15)


if __name__ == "__main__":
    unittest.main()
