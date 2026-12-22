"""Claude's usage limit: a run refused at it isn't a failure. It waits, with the jobs due meanwhile, and
they run when it resets (bin/nocha-scheduler).

    state/scheduler/limit.json    {"until": epoch seconds, "jobs": [names waiting], "told": in #alerts yet}

Written by the run that hit it (bin/job-session, bin/bot-reply) and the scheduler, under a lock.
"""
import contextlib
import fcntl
import json
import re
import time

import jobs

EXIT = 75  # a run's exit code when it stopped at the limit (EX_TEMPFAIL): bin/run-record records "limit"
RETRY = 3600  # when Claude doesn't say when it resets
# Claude Code's own words, for a run that says it without a rate_limit_event.
SAID = re.compile(r"(?i)\b(hit|reached) your ([a-z0-9-]+ ){0,2}limit\b|\busage limit reached\b")


def reached(transcript, now=None):
    """For a run that failed: when the limit that refused it resets (epoch seconds), else None. From its
    transcript's rate_limit_event (status "rejected"), else its error's words."""
    now = time.time() if now is None else now
    refused, resets = False, []
    try:
        lines = open(transcript, encoding="utf-8", errors="replace")
    except OSError:
        return None
    with lines:
        for line in lines:
            try:
                ev = json.loads(line)
                if ev.get("type") == "rate_limit_event":
                    info = ev["rate_limit_info"]
                    if info.get("status") == "rejected":
                        refused = True
                        windows = [w for w in (info.get("unifiedWindows") or {}).values() if w.get("status") == "rejected"]
                        resets += [w.get("resetsAt") for w in windows or [info]]
                elif ev.get("type") == "result" and ev.get("is_error") and SAID.search(str(ev.get("result"))):
                    refused = True
            except (ValueError, AttributeError, KeyError, TypeError):
                continue
    if not refused:
        return None
    later = [t for t in resets if isinstance(t, (int, float)) and t > now]
    return int(max(later) if later else now + RETRY)


def path():
    return jobs.STATE / "scheduler" / "limit.json"


def load():
    try:
        m = json.loads(path().read_text())
        return {"until": int(m["until"]), "jobs": [str(j) for j in m["jobs"]], "told": bool(m.get("told"))}
    except (OSError, ValueError, KeyError, TypeError):
        return None


@contextlib.contextmanager
def changing():
    """The limit as it is (or an empty one), written back after; None in it (`clear`) removes it."""
    path().parent.mkdir(parents=True, exist_ok=True)
    with open(path().with_suffix(".lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        box = {"limit": load() or {"until": 0, "jobs": [], "told": False}}
        yield box
        if box["limit"] is None:
            path().unlink(missing_ok=True)
            return
        tmp = path().with_suffix(".tmp")
        tmp.write_text(json.dumps(box["limit"]))
        tmp.replace(path())


def hold(until=0, job=None):
    """The limit is reached until `until` (or what's known already, if later); `job` waits for it."""
    with changing() as box:
        lim = box["limit"]
        lim["until"] = max(lim["until"], until)
        if job and job not in lim["jobs"]:
            lim["jobs"].append(job)


def when(until, now=None):
    """'14:30', or 'Thu 09:00' when that's not today."""
    now = time.time() if now is None else now
    t = time.localtime(until)
    return time.strftime("%H:%M" if t[:3] == time.localtime(now)[:3] else "%a %H:%M", t)
