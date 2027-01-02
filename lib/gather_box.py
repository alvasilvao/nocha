"""The last step before a job's gather.py starts (lib/gather.py), already inside Landlock (lib/landlock.py): closes what
that leaves open, then becomes the script. Nothing of ours is imported: it runs confined, with only Python's own library.

    gather_box.py web|notes SCRIPT

A seccomp filter, kept by everything the script starts:
- sockets: none at all for `notes`; for `web` only the internet's kinds, which landlock.py holds to plain TCP and the run's
  proxy. Never a Unix socket: Landlock doesn't hold those, and one could lead to this account's systemd, or to Docker.
- other processes: it can't signal them, nor change their limits or priority. Landlock holds signals only from Linux
  6.12, and these would reach Nocha and the scheduler, which run as the same account.
And limits on the size of a file, and on open files.
"""
import ctypes
import os
import platform
import resource
import struct
import sys

FILE_MAX = 20 << 20
_ALLOW, _EPERM = 0x7FFF0000, 0x00050001
_NUMBERS = {
    "x86_64": (0xC000003E, {"socket": 41, "fcntl": 72, "ioctl": 16, "prlimit64": 302},
               # kill, tkill, tgkill, rt_sigqueueinfo, rt_tgsigqueueinfo; setpriority, ioprio_set, sched_set*
               (62, 200, 234, 129, 297, 141, 251, 203, 144, 142, 314)),
    "aarch64": (0xC00000B7, {"socket": 198, "fcntl": 25, "ioctl": 29, "prlimit64": 261},
                (129, 130, 131, 138, 240, 140, 30, 122, 119, 118, 274)),
}
_EVERYWHERE = (424, 425)  # pidfd_send_signal, io_uring_setup (makes sockets by another way)


def program(uses, machine):
    arch, nr, never = _NUMBERS[machine]
    load, equal, over, ret = 0x20, 0x15, 0x35, 0x06
    arg = lambda n: 16 + 8 * n  # noqa: E731  (the low half: these are all ints)
    lines = [(load, 4), (equal, arch, None, "no"), (load, 0), (over, 0x40000000, "no", None),
             *((equal, n, "no", None) for n in (*never, *_EVERYWHERE)),
             (equal, nr["socket"], "socket", None), (equal, nr["fcntl"], "fcntl", None),
             (equal, nr["ioctl"], "ioctl", None), (equal, nr["prlimit64"], "limit", "yes"),
             "socket", (load, arg(0)), *([(equal, 2, "yes", None), (equal, 10, "yes", "no")] if uses == "web" else [(ret, _EPERM)]),
             # Who gets a file's signals, and which: another way to send one (F_SETOWN, F_SETSIG, F_SETOWN_EX).
             "fcntl", (load, arg(1)), (equal, 8, "no", None), (equal, 10, "no", None), (equal, 15, "no", "yes"),
             "ioctl", (load, arg(1)), (equal, 0x8901, "no", None), (equal, 0x8902, "no", "yes"),  # FIOSETOWN, SIOCSPGRP
             "limit", (load, arg(0)), (equal, 0, "yes", "no"),  # its own only
             "yes", (ret, _ALLOW), "no", (ret, _EPERM)]
    at, out = {}, []
    for line in lines:
        if isinstance(line, str):
            at[line] = len(out)
        else:
            out.append(line)
    return b"".join(struct.pack("HBBI", code, *(at[g] - i - 1 if g else 0 for g in (go or (None, None))), value)
                    for i, (code, value, *go) in enumerate(out))


def main(uses, script):
    if uses not in ("web", "notes") or platform.machine() not in _NUMBERS:
        sys.exit(f"gather: can't be confined here ({uses}, {platform.machine()})")
    resource.setrlimit(resource.RLIMIT_FSIZE, (FILE_MAX, FILE_MAX))
    resource.setrlimit(resource.RLIMIT_NOFILE, (256, 256))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    libc = ctypes.CDLL(None, use_errno=True)
    libc.prctl.argtypes = [ctypes.c_int] + [ctypes.c_ulong] * 4
    code = program(uses, platform.machine())
    kept = ctypes.create_string_buffer(code, len(code))
    prog = ctypes.create_string_buffer(struct.pack("HP", len(code) // 8, ctypes.addressof(kept)))
    if libc.prctl(38, 1, 0, 0, 0) < 0 or libc.prctl(22, 2, ctypes.addressof(prog), 0, 0) < 0:  # no_new_privs, seccomp
        sys.exit(f"gather: seccomp: {os.strerror(ctypes.get_errno())}")
    # -I: nothing is imported from its folder or the environment. -B: no __pycache__.
    os.execv(sys.executable, [sys.executable, "-I", "-B", "-X", "utf8", script])


if __name__ == "__main__":
    main(*sys.argv[1:3])
