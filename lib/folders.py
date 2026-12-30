#!/usr/bin/env python3
"""The manager takes a single request and starts a disposable reader. Only the
reader sees the home directory. It receives JSON on stdin and returns metadata
on stdout, with no network, Docker socket or writable application mounts.
"""
import json
import os
import pathlib
import stat
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, wait

FRESH = 60  # a request older than this (seconds) isn't followed
MOST = 300  # folders listed
COUNTING = 1.0  # seconds a list waits for its note counts


def inside(p, root):
    return p == root or root in p.parents


def allowed(path, home, own):
    """The folder if it may be listed: under home, through no hidden folder, not Nocha's. Else None."""
    try:
        p = pathlib.Path(path).resolve(strict=True)
        rel = p.relative_to(home)
        if not p.is_dir() or any(s.startswith(".") for s in rel.parts) or any(inside(p, o) for o in own):
            return None
    except (OSError, ValueError, RuntimeError):
        return None
    return p


def usable(path, home, own):
    """The folder if it may hold the notes: allowed, not home itself, not around one of Nocha's. Else why not."""
    p = allowed(path, home, own)
    if p is None:
        return None, "Not a place notes can go"
    if p == home:
        return None, "Pick a folder inside your home folder, not all of it"
    if any(inside(o, p) for o in own):
        return None, "That folder holds Nocha itself: pick one inside it, or another"
    if str(p).rstrip() != str(p) or any(c in str(p) for c in (":", "\t", "\n", "\r", "$", '"', "'", "\\", " #")):
        return None, "That folder's name has a character Nocha's settings can't hold"
    return p, None


def count(folder, until, limit=5000, budget=300):
    """Its notes, up to `limit`, in at most `budget` folders. None: time was up (`until`) first."""
    notes = seen = 0
    for _, dirs, files in os.walk(folder):
        if time.monotonic() > until:
            return None
        dirs[:] = [d for d in dirs if not d.startswith(".") and d != "node_modules"]
        notes += sum(1 for f in files if f.endswith(".md") and not f.startswith("."))
        seen += 1
        if notes >= limit or seen >= budget:
            break
    return min(notes, limit)


def browse(path, home, own, seconds=COUNTING):
    """The folders in `path`. Reading one is slow on a Mac (each goes through Docker's file sharing), so the list
    never waits for all the counts: they're made side by side, and what isn't ready in `seconds` is None."""
    at = (allowed(path, home, own) if path else None) or home
    try:
        names = sorted(e.name for e in os.scandir(at) if e.is_dir(follow_symlinks=False) and not e.name.startswith(".") and e.name != "node_modules")
    except OSError:
        names = []
    # `at` is resolved and these are no links: all that can rule one out is being Nocha's.
    inner = [c for c in (at / n for n in names[:MOST]) if not any(inside(c, o) for o in own)]
    until = time.monotonic() + seconds
    pool = ThreadPoolExecutor(16)
    vaults = [pool.submit((p / ".obsidian").is_dir) for p in (at, *inner)]
    counts = [pool.submit(count, p, until) for p in (at, *inner)]
    wait([*vaults, *counts], timeout=seconds)
    pool.shutdown(wait=False, cancel_futures=True)

    def got(f, otherwise):
        return f.result() if f.done() and not f.cancelled() and not f.exception() else otherwise

    here, *folders = [
        {"name": p.name or str(p), "path": str(p), "notes": got(n, None), "vault": got(v, False)}
        for p, v, n in zip((at, *inner), vaults, counts)
    ]
    # Not by their notes: the order would change with which counts were ready.
    folders.sort(key=lambda f: (not f["vault"], f["name"].lower()))
    return {"path": str(at), "parent": None if at == home else str(at.parent), "home": str(home), "folders": folders, "here": here, "usable": usable(at, home, own)[0] is not None}


def request(file):
    """A request Nocha wrote, taken away. None: none, or not one."""
    try:
        fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            info = os.fstat(fd)
            file.unlink()
            if not stat.S_ISREG(info.st_mode) or not -5 <= time.time() - info.st_mtime < FRESH or info.st_size > 8192:
                return None
            asked = json.loads(f.read(8193))
        if not isinstance(asked, dict) or set(asked) - {"id", "path"}:
            return None
        path = asked.get("path")
        if isinstance(path, str) and len(path) <= 1000 and not any(ord(c) < 32 for c in path):
            return asked
    except (OSError, ValueError, RecursionError):
        return None


def read_folder(action, path, home, own):
    if action == "browse":
        return browse(path, home, own)
    folder, why = usable(path, home, own)
    if folder is None or str(folder) != path:
        return {"problem": why or "Select the folder directly"}
    info = folder.stat()
    if info.st_uid != os.getuid() and not info.st_mode & 0o022:
        return {"problem": "Nocha cannot write in this folder"}
    return {"selected": path}


def isolated(action, path, home, own):
    # Only installation settings determine the image, uid and mount. The selected
    # path never becomes a Docker option. timeout runs inside even if the caller exits.
    cmd = ["docker", "run", "--rm", "-i", "--network", "none", "--read-only",
           "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=64",
           "--user", f"{os.getuid()}:{os.getgid()}", "-v", f"{home}:{home}:ro",
           "--entrypoint", "timeout", os.environ["NOCHA_UPDATER_IMAGE"],
           "-s", "KILL", "10", "python3", "-I", "/app/lib/folders.py", "reader", action, home, *own]
    try:
        proc = subprocess.run(cmd, input=json.dumps(path), capture_output=True, text=True, timeout=15, check=True)
        result = json.loads(proc.stdout)
        if isinstance(result, dict):
            return result
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return {"problem": "Could not read the computer’s folders. Try again."}


def main(argv):
    what, state, home, *own = argv
    if what == "reader":
        print(json.dumps(read_folder(state, json.load(sys.stdin), pathlib.Path(home), list(map(pathlib.Path, own)))))
        return 0
    if what == "verify":
        return 0 if isolated("take", state, home, own).get("selected") == state else 1
    asked = request(pathlib.Path(state) / ("browse" if what == "browse" else "notes"))
    if not asked:
        if what == "take":
            print("Folder request expired or invalid. Choose the folder again.")
            return 2
        return 1
    path = asked["path"]
    if what == "browse":
        key = asked.get("id")
        if not isinstance(key, str) or not 0 < len(key) <= 64:
            return 1
        print(json.dumps({**isolated("browse", path, home, own), "id": key}))
        return 0
    result = isolated("take", path, home, own)
    if result.get("selected") != path:
        print(result.get("problem", "Choose another folder"))
        return 2
    print(path)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
