"""Claude's usage limit: a run refused at it isn't a failure. It waits, with the jobs due meanwhile, and
they run when it resets (bin/nocha-scheduler).

    state/scheduler/limit.json    (another provider's: limit-<provider>.json) {"until": epoch seconds, "jobs": [names waiting], "told": in ~alerts yet}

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


# pi's providers say it in the error's words; ChatGPT's also when: "Try again in ~42 min."
PI_SAID = re.compile(r"(?i)usage limit|rate.?limit|\bquota\b|\b429\b")
PI_WHEN = re.compile(r"(?i)try again in ~?(\d+) min")


def pi_reached(transcript, now=None):
    """reached() for a pi run."""
    now = time.time() if now is None else now
    said = ""
    try:
        with open(transcript, encoding="utf-8", errors="replace") as lines:
            for line in lines:
                if line.startswith('{"type":"agent_end"'):
                    messages = json.loads(line).get("messages") or []
                    said = str(messages[-1].get("errorMessage") or "") if messages else ""
    except (OSError, ValueError, AttributeError):
        return None
    if not PI_SAID.search(said):
        return None
    m = PI_WHEN.search(said)
    return int(now + (int(m.group(1)) * 60 if m else RETRY))


def path(provider="claude"):
    """Each provider's limit is its own."""
    return jobs.STATE / "scheduler" / ("limit.json" if provider == "claude" else f"limit-{provider}.json")


def known():
    """The providers with a limit written down."""
    return sorted("claude" if f.stem == "limit" else f.stem.removeprefix("limit-")
                  for f in (jobs.STATE / "scheduler").glob("limit*.json"))


def whose(provider):
    return f"{jobs.PI_PROVIDERS.get(provider, 'Claude' if provider == 'claude' else provider)}'s"


def load(provider="claude"):
    try:
        m = json.loads(path(provider).read_text())
        return {"until": int(m["until"]), "jobs": [str(j) for j in m["jobs"]], "told": bool(m.get("told"))}
    except (OSError, ValueError, KeyError, TypeError):
        return None


@contextlib.contextmanager
def changing(provider="claude"):
    """The limit as it is (or an empty one), written back after; None in it (`clear`) removes it."""
    path(provider).parent.mkdir(parents=True, exist_ok=True)
    with open(path(provider).with_suffix(".lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        box = {"limit": load(provider) or {"until": 0, "jobs": [], "told": False}}
        yield box
        if box["limit"] is None:
            path(provider).unlink(missing_ok=True)
            return
        tmp = path(provider).with_suffix(".tmp")
        tmp.write_text(json.dumps(box["limit"]))
        tmp.replace(path(provider))


def hold(until=0, job=None, provider="claude"):
    """The limit is reached until `until` (or what's known already, if later); `job` waits for it."""
    with changing(provider) as box:
        lim = box["limit"]
        lim["until"] = max(lim["until"], until)
        if job and job not in lim["jobs"]:
            lim["jobs"].append(job)


def when(until, now=None):
    """'14:30', or 'Thu 09:00' when that's not today."""
    now = time.time() if now is None else now
    t = time.localtime(until)
    return time.strftime("%H:%M" if t[:3] == time.localtime(now)[:3] else "%a %H:%M", t)
