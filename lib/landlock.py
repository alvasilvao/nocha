#!/usr/bin/env python3
"""Confine a run with Landlock: it, and everything it starts, writes only inside its places.

How every run is confined (lib/runner.py): bubblewrap or unshare
need namespaces that Docker's default settings refuse (tried 2026-12-19). Landlock needs neither root
nor namespaces; Linux 5.13 or later. A refused write fails with "Permission denied".

Reads: with --read, a run may read (and run programs from) only those places and its write places;
without it, reads stay open. runner gives it the system's folders and the job's own places, so
not Nocha's keys, Nocha's database or other jobs.

Landlock only grants: it can't make a folder read-only inside a writable one. A `keep` folder
inside a write place (the vault's Jobs/) is handled by granting that place's other entries one by
one, so new files and folders directly in it are refused; the files already there stay writable.

The network (Linux 6.7 or later, ABI 4): with --connect, a run may open TCP connections only to those
ports (Nocha's runs: their own proxy's, lib/netproxy.py, which decides where they may go). That
keeps it off Nocha's own port, which has no login: from there a run could make or start a job with
more `write` than its own, or change settings.
On an older kernel the writes are still confined and a line on stderr says the network isn't.
Landlock knows only plain TCP. So with --connect a seccomp filter (tcp_only) refuses every other way out: UDP, and
Multipath TCP, which reached any port (tried on 6.8, 2027-01-02). Name lookups fail too: the proxy does them.
Signals (Linux 6.12 or later, ABI 6): a run can't signal processes outside its confinement (Nocha,
the scheduler, other runs).

A place can have parts that can't be read, changed or moved (--unread): the folders around one can only be listed,
and what's beside it is granted one by one. So, as with `keep`, nothing new can be made directly in those folders.

    lib/landlock.py --write PLACE... [--keep FOLDER...] [--read PLACE... [--unread PLACE...]] [--connect PORT...] -- command args...
    lib/landlock.py --hide PLACE... [--but PLACE...] -- command args...
                                       only hides: it can't read those places (but the ones after --but);
                                       everything else, and writing, stays as it was (lib/prepare.py)
    lib/landlock.py --check FOLDER     exit 3 and why, when a run confined to it couldn't use its files
"""
import ctypes
import os
import platform
import struct
import subprocess
import sys
import tempfile

_CREATE, _ADD, _RESTRICT = 444, 445, 446  # the same on x86_64 and aarch64
_PATH_BENEATH, _VERSION, _NO_NEW_PRIVS = 1, 1, 38

# A kernel can have Landlock and still refuse everything in a folder its rules grant: Docker Desktop
# on a Mac does, for folders of the Mac's shared by VirtioFS (docker/desktop-feedback#784); with gRPC FUSE
# it works. bin/nocha (confine_check) says what to do on each system.
REFUSED_EXIT = 3
REFUSED = ("Jobs can't run: a confined run can't open files in Nocha's folders, though they're allowed. "
           "On a Mac, open Docker Desktop › Settings › General, change the file sharing implementation "
           "from VirtioFS to gRPC FUSE, then Apply & restart. On Linux, use Docker Engine, not Docker Desktop.")

EXECUTE, WRITE_FILE, READ_FILE, READ_DIR = 1 << 0, 1 << 1, 1 << 2, 1 << 3
READ = EXECUTE | READ_FILE | READ_DIR
_DIR = (WRITE_FILE | 1 << 4 | 1 << 5 | 1 << 6 | 1 << 7 | 1 << 8 | 1 << 9 | 1 << 10 | 1 << 11
        | 1 << 12)  # remove dir/file, make char/dir/reg/sock/fifo/block/sym
REFER, TRUNCATE = 1 << 13, 1 << 14  # ABI 2, ABI 3
CONNECT_TCP = 1 << 1  # ABI 4 (BIND_TCP, 1 << 0, isn't handled: binding a port stays allowed)
_NET_PORT = 2
SCOPE_SIGNAL = 1 << 1  # ABI 6

_libc = ctypes.CDLL(None, use_errno=True)
_libc.syscall.restype = ctypes.c_long


class Unavailable(Exception):
    """Landlock can't confine here (old kernel, turned off, or refused)."""


class _Ruleset(ctypes.Structure):
    # Passed with the size this kernel's ABI knows: 8 bytes (fs), 16 (net, ABI 4), 24 (scoped, ABI 6).
    _fields_ = [("handled_access_fs", ctypes.c_uint64), ("handled_access_net", ctypes.c_uint64),
                ("scoped", ctypes.c_uint64)]


class _Beneath(ctypes.Structure):
    _pack_ = 1
    _fields_ = [("allowed_access", ctypes.c_uint64), ("parent_fd", ctypes.c_int32)]


class _NetPort(ctypes.Structure):
    _fields_ = [("allowed_access", ctypes.c_uint64), ("port", ctypes.c_uint64)]


def _err(what):
    return Unavailable(f"landlock: {what}: {os.strerror(ctypes.get_errno())}")


def abi():
    """Landlock's ABI version here, 0 when there's none."""
    v = _libc.syscall(_CREATE, None, ctypes.c_size_t(0), ctypes.c_uint32(_VERSION))
    return max(int(v), 0)


def grants(write, keep=()):
    """[(path, is a folder)] the rules grant: each write place, or around a kept folder inside
    one, that place's other entries. Only kept folders directly in a place are handled (the vault's
    are); deeper ones refuse the whole first-level folder that holds them."""
    keep = {os.path.realpath(k) for k in keep} | {os.path.abspath(k) for k in keep}  # a kept link too
    out = []
    for place in write:
        place = os.path.realpath(place)
        if not os.path.exists(place):
            continue
        inside = [k for k in keep if k.startswith(place + "/")]
        if not inside or not os.path.isdir(place):
            out.append((place, os.path.isdir(place)))
            continue
        for name in sorted(os.listdir(place)):
            p = os.path.join(place, name)
            # A link isn't granted: its rule would hold where it points, maybe outside the place
            # (a folder of yours, the data folder). Where it points is writable if that is.
            if os.path.islink(p) or p in keep or any(k.startswith(p + "/") for k in keep):
                continue
            out.append((p, os.path.isdir(p)))
    return out


def carve(path, unread):
    """[(path, whether it's granted whole)] for a place, so that none of `unread` is: a grant holds for everything
    below it, so the folders around one are only listed. Nor can it be moved, to be read under another name."""
    path = os.path.realpath(path)
    if any(path == u or path.startswith(u + "/") for u in unread):
        return []
    inside = [u for u in unread if u.startswith(path.rstrip("/") + "/")]
    if not inside or not os.path.isdir(path):
        return [(path, True)]
    out = [(path, False)]
    for name in sorted(os.listdir(path)):
        p = os.path.join(path, name)
        if not os.path.islink(p):  # a link's target is granted, or not, where it is
            out += carve(p, inside)
    return out


def _add(rs, fd, access, path):
    rule = _Beneath(access, fd)
    if _libc.syscall(_ADD, ctypes.c_int(rs), ctypes.c_int(_PATH_BENEATH), ctypes.byref(rule), ctypes.c_uint32(0)) < 0:
        raise _err(f"rule for {path}")


def restrict(write, keep=(), connect=None, read=None, unread=()):
    """Confine this process and what it starts from now on. connect: the TCP ports it may connect
    to (None: any), honoured from ABI 4. read: the places it may read and run programs from, besides
    its write places (None: anywhere). unread: what it can't read inside all those. Returns the ABI used."""
    v = abi()
    if v < 1:
        raise Unavailable("landlock: not available (Linux 5.13 or later, with landlock in lsm=)")
    handled = _DIR | (REFER if v >= 2 else 0) | (TRUNCATE if v >= 3 else 0) | (READ if read is not None else 0)
    file_access = handled & (WRITE_FILE | TRUNCATE | READ_FILE | EXECUTE)
    unread = {os.path.realpath(u) for u in unread}
    net = connect is not None and v >= 4
    attr = _Ruleset(handled, CONNECT_TCP if net else 0, SCOPE_SIGNAL if v >= 6 else 0)
    size = 24 if v >= 6 else 16 if v >= 4 else 8
    rs = _libc.syscall(_CREATE, ctypes.byref(attr), ctypes.c_size_t(size), ctypes.c_uint32(0))
    if rs < 0:
        raise _err("create ruleset")
    try:
        places = [(path, handled, file_access) for path, _ in grants(write, keep)]
        places += [(path, READ, READ_FILE | EXECUTE) for path in read or () if os.path.exists(path)]
        for place, folder, file in places:
            for path, whole in carve(place, unread):
                fd = os.open(path, os.O_PATH | os.O_CLOEXEC)
                try:
                    access = folder if os.path.isdir(path) else file
                    _add(rs, fd, access if whole else READ_DIR, path)
                finally:
                    os.close(fd)
        for port in connect if net else ():
            rule = _NetPort(CONNECT_TCP, int(port))
            if _libc.syscall(_ADD, ctypes.c_int(rs), ctypes.c_int(_NET_PORT), ctypes.byref(rule), ctypes.c_uint32(0)) < 0:
                raise _err(f"rule for port {port}")
        if _libc.prctl(_NO_NEW_PRIVS, 1, 0, 0, 0) < 0:
            raise _err("no_new_privs")
        if _libc.syscall(_RESTRICT, ctypes.c_int(rs), ctypes.c_uint32(0)) < 0:
            raise _err("restrict")
    finally:
        os.close(rs)
    return v


# seccomp's filter: (the machine's audit number, its calls' numbers).
_CALLS = {"x86_64": (0xC000003E, {"socket": 41, "sendto": 44, "sendmsg": 46, "sendmmsg": 307}),
          "aarch64": (0xC00000B7, {"socket": 198, "sendto": 206, "sendmsg": 211, "sendmmsg": 269})}
_IO_URING_SETUP = 425  # the same on both
_FASTOPEN = 0x20000000  # MSG_FASTOPEN: connects while sending
_ALLOW, _EPERM = 0x7FFF0000, 0x00050001


def _filter(machine):
    """The filter's program: sockets only of this computer's own kinds (unix, netlink) or plain TCP; no connecting
    by sending; no io_uring, which makes sockets without the calls seen here; no other machine's calls (32-bit)."""
    if machine not in _CALLS:
        raise Unavailable(f"seccomp: not known on {machine}")
    arch, nr = _CALLS[machine]
    load, equal, over, bits, mask, ret = 0x20, 0x15, 0x35, 0x45, 0x54, 0x06
    arg = lambda n: 16 + 8 * n  # noqa: E731  (the low half: these are all ints)
    # (code, value, where to go if so, if not): a label, or None for the next line.
    lines = [(load, 4), (equal, arch, None, "no"), (load, 0), (over, 0x40000000, "no", None),  # x32's calls
             (equal, _IO_URING_SETUP, "no", None), (equal, nr["socket"], "socket", None),
             (equal, nr["sendto"], "flags3", None), (equal, nr["sendmmsg"], "flags3", None),
             (equal, nr["sendmsg"], None, "yes"), (load, arg(2)), (bits, _FASTOPEN, "no", "yes"),
             "flags3", (load, arg(3)), (bits, _FASTOPEN, "no", "yes"),
             "socket", (load, arg(0)), (equal, 1, "yes", None), (equal, 16, "yes", None),  # AF_UNIX, AF_NETLINK
             (equal, 2, "tcp", None), (equal, 10, None, "no"),  # AF_INET, AF_INET6
             "tcp", (load, arg(1)), (mask, 0xF), (equal, 1, None, "no"),  # SOCK_STREAM
             (load, arg(2)), (equal, 0, "yes", None), (equal, 6, "yes", "no"),  # the default, IPPROTO_TCP
             "yes", (ret, _ALLOW), "no", (ret, _EPERM)]
    at, program = {}, []
    for line in lines:
        if isinstance(line, str):
            at[line] = len(program)
        else:
            program.append(line)
    return b"".join(struct.pack("HBBI", code, *(at[g] - i - 1 if g else 0 for g in (go or (None, None))), value)
                    for i, (code, value, *go) in enumerate(program))


def tcp_only():
    """From now on this process and what it starts can't use the network but by plain TCP. After restrict, which
    sets no_new_privs."""
    program = _filter(platform.machine())
    code = ctypes.create_string_buffer(program, len(program))
    prog = ctypes.create_string_buffer(struct.pack("HP", len(program) // 8, ctypes.addressof(code)))
    if _libc.prctl(22, 2, prog, 0, 0) < 0:  # PR_SET_SECCOMP, SECCOMP_MODE_FILTER
        raise Unavailable(f"seccomp: {os.strerror(ctypes.get_errno())}")


def around(hidden):
    """Every path to grant so that all but `hidden` can be read: the entries beside each of them, up to /."""
    hidden = {os.path.realpath(h) for h in hidden}
    out = []

    def walk(folder):
        try:
            entries = sorted(os.scandir(folder), key=lambda e: e.name)
        except OSError:
            return
        for e in entries:
            if e.path in hidden or e.is_symlink():  # a link's target is granted, or not, where it is
                continue
            if any(h.startswith(e.path + "/") for h in hidden):
                walk(e.path)
            else:
                out.append(e.path)

    walk("/")
    return out


def hide(places, but=()):
    """From now on this process and what it starts can't read `places`, except what's in `but`."""
    v = abi()
    if v < 1:
        raise Unavailable("landlock: not available (Linux 5.13 or later, with landlock in lsm=)")
    # Moving files between folders is refused by any ruleset that doesn't grant it.
    handled = READ | (REFER if v >= 2 else 0)
    attr = _Ruleset(handled, 0, 0)
    rs = _libc.syscall(_CREATE, ctypes.byref(attr), ctypes.c_size_t(8), ctypes.c_uint32(0))
    if rs < 0:
        raise _err("create ruleset")
    try:
        for path in (*around(places), *(os.path.realpath(b) for b in but)):
            try:
                fd = os.open(path, os.O_PATH | os.O_CLOEXEC)
            except OSError:
                continue  # gone meanwhile, or not ours to open: not granted
            try:
                _add(rs, fd, handled if os.path.isdir(path) else READ_FILE | EXECUTE, path)
            finally:
                os.close(fd)
        if _libc.prctl(_NO_NEW_PRIVS, 1, 0, 0, 0) < 0:
            raise _err("no_new_privs")
        if _libc.syscall(_RESTRICT, ctypes.c_int(rs), ctypes.c_uint32(0)) < 0:
            raise _err("restrict")
    finally:
        os.close(rs)


def check(folder):
    """Tries, in a child confined to a new folder inside `folder`, to read a file there, write it and
    make another. False when that's refused; True when it works, or when it can't be tried (no
    Landlock, or `folder` isn't writable at all: both are said elsewhere)."""
    if abi() < 1:
        return True
    try:
        tmp = tempfile.TemporaryDirectory(prefix=".landlock-check-", dir=folder)
    except OSError:
        return True
    with tmp as d:
        old = os.path.join(d, "old")
        with open(old, "w") as f:
            f.write("x")
        pid = os.fork()
        if pid == 0:
            code = 0
            try:
                restrict([d], read=[])
                with open(old) as f:
                    f.read()
                for path in (old, os.path.join(d, "new")):
                    with open(path, "w") as f:
                        f.write("x")
            except PermissionError:
                code = REFUSED_EXIT
            finally:
                os._exit(code)
        return os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) != REFUSED_EXIT


def holds(folder):
    """check(), from a process with threads of its own (which mustn't fork): in a new Python."""
    return subprocess.run([sys.executable, os.path.abspath(__file__), "--check", str(folder)],
                          capture_output=True).returncode != REFUSED_EXIT


def main(argv):
    if len(argv) == 2 and argv[0] == "--check":
        if not check(argv[1]):
            print(REFUSED, file=sys.stderr)
            sys.exit(REFUSED_EXIT)
        return
    write, keep, connect, read, cur = [], [], None, None, None
    hidden, but, unread = [], [], []
    while argv and argv[0] != "--":
        a = argv.pop(0)
        if a in ("--write", "--keep"):
            cur = write if a == "--write" else keep
        elif a == "--connect":
            cur = connect = []
        elif a == "--read":
            cur = read = []
        elif a == "--unread":
            cur = unread
        elif a in ("--hide", "--but"):
            cur = hidden if a == "--hide" else but
        elif cur is None:
            sys.exit(__doc__.strip().splitlines()[-1].strip())
        else:
            cur.append(a)
    if len(argv) < 2:
        sys.exit(__doc__.strip().splitlines()[-1].strip())
    try:
        if hidden:
            hide(hidden, but)
            os.execvp(argv[1], argv[1:])
        v = restrict(write, keep, connect, read, unread)
        if connect is not None:
            tcp_only()
    except Unavailable as e:
        sys.exit(str(e))
    if connect is not None and v < 4:
        print("landlock: the network isn't limited here (Linux 6.7 or later): this run could reach Nocha",
              file=sys.stderr)
    os.execvp(argv[1], argv[1:])


if __name__ == "__main__":
    main(sys.argv[1:])
