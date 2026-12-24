#!/usr/bin/env python3
"""The computer's folders, for Settings → Notes' picker. Runs in the updater's container (bin/nocha-updater), which
has your home folder mounted read-only; Nocha's container never does. All that goes to Nocha is folder names, how
many notes each holds and which are Obsidian vaults, for the one folder it asks about.

    folders.py watch DIR HOME NOT...   answer DIR/browse requests ({"id", "path"}) in DIR/folders.json
    folders.py take DIR HOME NOT...    the folder DIR/notes asks to use, printed, if it may be one

NOT: Nocha's own folders (its data, its code): never listed, chosen, or chosen around."""

import json
import os
import pathlib
import sys
import tempfile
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
    if any(c in str(p) for c in ("\n", "\r", "$", '"', "'", "\\", " #")):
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
        if file.is_symlink() or not file.is_file():
            return None
        fresh = time.time() - file.stat().st_mtime < FRESH
        with open(file, "rb") as f:
            text = f.read(8192)
        file.unlink()
        asked = json.loads(text)
        return asked if fresh and isinstance(asked, dict) and isinstance(asked.get("path"), str) else None
    except (OSError, ValueError):
        return None


def write(file, text):
    """Whole or not at all, and never through a link (Nocha can write in this folder)."""
    fd, tmp = tempfile.mkstemp(dir=file.parent, prefix="." + file.name)
    with os.fdopen(fd, "w") as f:
        f.write(text)
    os.replace(tmp, file)


def watch(state, home, own):
    beat = 0.0
    while True:
        if time.time() - beat >= 20:
            beat = time.time()
            write(state / "folders.alive", str(int(beat)))
        asked = request(state / "browse")
        if asked:
            try:
                answer = browse(asked["path"], home, own)
            except (OSError, ValueError) as e:
                answer = {"problem": str(e)}
            write(state / "folders.json", json.dumps({"id": asked.get("id"), **answer}))
        time.sleep(0.2)


def main(argv):
    what, state, home, *own = argv
    state = pathlib.Path(state)
    home = pathlib.Path(home).resolve()
    own = [pathlib.Path(o).resolve() for o in own if o]
    if what == "watch":
        watch(state, home, own)
    asked = request(state / "notes")
    if not asked:
        return 1
    folder, why = usable(asked["path"], home, own)
    print(folder or why)
    return 0 if folder else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
