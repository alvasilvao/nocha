"""A job's settings for a run, once no reply in its thread is changing them: every part of a run that goes by its rules
reads them here (bin/job-session, lib/prepare.py, bin/job-config --calendar)."""
import fcntl
import os
import pathlib
import sys
import time

import jobs

# How long a run waits for a reply in its thread to finish changing the job (bin/bot-reply's longest).
REPLY_WAIT = 35 * 60


def _waited_before(where):
    """The seconds a part of this run waited before (note_wait)."""
    try:
        start, _, end = pathlib.Path(where).read_text().partition(" ")
        return max(0.0, float(end) - float(start))
    except (OSError, ValueError):
        return 0.0


def note_wait(start, end=None):
    """Tells bin/run-record this wait, which isn't the job's time."""
    where = os.environ.get("RUN_WAITED_FILE")
    if not where:
        return
    try:
        pathlib.Path(where).write_text(f"{start} {end or ''}")
    except OSError as e:
        print(f"run time: couldn't note the wait ({e})", file=sys.stderr)


def load_settled(job):
    """A reply may edit job.toml while it runs and has a change it may not make undone only at its end (bin/bot-reply,
    settle): a run that read job.toml meanwhile would follow rules the reply had widened. bot-reply holds this lock
    from before its answer until after that check."""
    lock = jobs.STATE / "replies" / f"job-{job}.lock"
    lock.parent.mkdir(parents=True, exist_ok=True)
    with open(lock, "a") as f:
        deadline = time.monotonic() + REPLY_WAIT
        since = None
        while True:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if since is None:
                    since = time.time() - _waited_before(os.environ.get("RUN_WAITED_FILE") or os.devnull)
                    note_wait(since)
                if time.monotonic() > deadline:
                    sys.exit(f"a reply in {job}'s thread has been changing it for {REPLY_WAIT // 60} min: not run")
                time.sleep(2)
        if since is not None:
            note_wait(since, time.time())
        return jobs.load(job)
