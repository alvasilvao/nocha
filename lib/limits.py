"""A provider's usage limit: a run refused at it isn't a failure. It waits, with the jobs due meanwhile, and
they run when it resets (bin/nocha-scheduler).

    state/scheduler/limit-<provider>.json    (limit.json: Claude Code's, from an older version) {"until": epoch seconds, "jobs": [names waiting], "told": in ~alerts yet}

Written by the run that hit it (bin/job-session, bin/bot-reply) and the scheduler, under a lock.
"""
import contextlib
import fcntl
import json
import re
import time

import jobs

EXIT = 75  # a run's exit code when it stopped at the limit (EX_TEMPFAIL): bin/run-record records "limit"
RETRY = 3600  # when the provider doesn't say when it resets
# pi's providers say it in the error's words; ChatGPT's also when: "Try again in ~42 min."
PI_SAID = re.compile(r"(?i)usage limit|rate.?limit|\bquota\b|\b429\b")
# Out of credit, which no wait mends: a failure, said as one.
PI_UNPAID = re.compile(r"(?i)insufficient.?(quota|credit|balance|funds)|billing|credit balance|out of credits|available credits|spending limit")
PI_WHEN = re.compile(r"(?i)try again in ~?(\d+) min")


def pi_reached(transcript, now=None):
    """For a run that failed: when the limit that refused it resets (epoch seconds), else None."""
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
    if not m and PI_UNPAID.search(said):
        return None
    return int(now + (int(m.group(1)) * 60 if m else RETRY))


def path(provider):
    """Each provider's limit is its own."""
    return jobs.STATE / "scheduler" / ("limit.json" if provider == "claude" else f"limit-{provider}.json")


def known():
    """The providers with a limit written down."""
    return sorted("claude" if f.stem == "limit" else f.stem.removeprefix("limit-")
                  for f in (jobs.STATE / "scheduler").glob("limit*.json"))


def whose(provider):
    return f"{jobs.PI_PROVIDERS.get(provider, 'Claude' if provider == 'claude' else provider)}'s"


def load(provider):
    try:
        m = json.loads(path(provider).read_text())
        return {"until": int(m["until"]), "jobs": [str(j) for j in m["jobs"]], "told": bool(m.get("told"))}
    except (OSError, ValueError, KeyError, TypeError):
        return None


@contextlib.contextmanager
def changing(provider):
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


def hold(provider, until=0, job=None):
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
