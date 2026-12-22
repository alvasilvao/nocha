"""Run history in the data folder: what bin/nocha-runs reports for a job's last
runs, written by bin/run-record for every run the scheduler or Run now starts.

    state/runs/<job>.jsonl          one line per finished run: {"start", "end", "exit", "result", "log"}
                                    (epoch seconds; result: success | failed | limit; log: the file below)
    state/runs/<job>.current.json   while a run is going: {"start", "pid", "log"}
    state/runs/<job>/<start>.log    its output, each line with its time: "2026-12-19T07:30:53+01:00 text"

bin/run-record writes them; recording is best-effort and never changes how the run goes. The last
KEEP logs of a job are kept (the .jsonl keeps every run, a short line each).
"""
import json
import os

import jobs

KEEP = 30
KEEP_LINES = 1000  # of a .jsonl: trimmed to these once it has twice as many (nocha-sync runs every 2 min)


def folder():
    return jobs.ROOT / "state" / "runs"


def _alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def started(pid):
    """When process pid started (clock ticks since boot, /proc/<pid>/stat), or None. With the pid it
    names one process: pids are used again, after a restart of the container soon."""
    try:
        stat = open(f"/proc/{pid}/stat").read()
    except OSError:
        return None
    return int(stat.rsplit(")", 1)[1].split()[19])


def is_running(cur):
    """Whether a current.json's run is still going: its pid alive, and the same process (`started`)."""
    if not isinstance(cur, dict):
        return False
    try:
        pid = int(cur.get("pid", 0))
    except (TypeError, ValueError):
        return False
    if pid <= 0 or not _alive(pid):
        return False
    return cur.get("started") is None or started(pid) == cur["started"]


def current(job):
    """The run going now, {"start", "pid", "log"}, or None (none, or its process is gone)."""
    try:
        cur = json.loads((folder() / f"{job}.current.json").read_text())
    except (OSError, ValueError):
        return None
    return cur if is_running(cur) else None


def last(job):
    """The last finished run, or None."""
    p = folder() / f"{job}.jsonl"
    try:
        with open(p, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - 4096))
            lines = f.read().decode("utf-8", "replace").strip().split("\n")
    except OSError:
        return None
    for line in reversed(lines):
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if isinstance(rec, dict) and "start" in rec:
            return rec
    return None


def tail(log, n=15):
    """The last n lines of a run's log (a name in state/runs/<job>/)."""
    p = folder() / log
    if not p.resolve().is_relative_to(folder().resolve()):
        return []
    try:
        with open(p, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - 16384))
            return [l for l in f.read().decode("utf-8", "replace").split("\n") if l][-n:]
    except OSError:
        return []


def state(job):
    """{"last", "result", "log"} from the records, or None when there are none: the newest run (the
    one going, else the last finished one)."""
    cur = current(job)
    if cur:
        return {"last": int(cur["start"]), "result": "running", "log": tail(cur.get("log", ""))}
    rec = last(job)
    if not rec:
        return None
    # "timed out" and "killed" (bin/run-record) are failures to Nocha; the log says which.
    result = rec.get("result") if rec.get("result") in ("success", "limit") else "failed"
    return {"last": int(rec.get("start") or 0), "result": result,
            "log": tail(rec.get("log") or "")}


def prune(job):
    """Only the last KEEP logs of a job, and its last KEEP_LINES runs."""
    p = folder() / f"{job}.jsonl"
    try:
        if p.stat().st_size > KEEP_LINES * 2 * 80:
            lines = p.read_text(encoding="utf-8").splitlines()
            if len(lines) > KEEP_LINES * 2:
                tmp = p.with_suffix(".tmp")
                tmp.write_text("\n".join(lines[-KEEP_LINES:]) + "\n", encoding="utf-8")
                tmp.replace(p)
    except OSError:
        pass
    d = folder() / job
    try:
        logs = sorted(d.glob("*.log"))
    except OSError:
        return
    for p in logs[:-KEEP]:
        try:
            p.unlink()
        except OSError:
            pass
