"""What runs on a schedule, and starting a job now: the one place that knows how.

Nocha asks bin/nocha-runs (which uses this). bin/nocha-scheduler --run schedules (lib/scheduler.py: each
job.toml's `schedule`, and the housekeeping: nocha-sync, notes-commit, nocha-backup); a run is a process
of its own, through bin/run-record, which records it (lib/runlog.py).

A row (list_runs()):
    id        the task's name (a job's, or "nocha-sync"); what detail and log take
    job       the job's name, or None for housekeeping
    name      the same as id
    description, when ("Daily 22:00"), schedule (job.toml's lines), command
    next, last  epoch seconds, or None
    result    success | failed | limit | running | never
    enabled   bool
    log       the last lines of its log (only with log=True)
"""
import datetime as _dt
import os
import subprocess
from datetime import datetime

import jobs
import runlog
import scheduler


class RunsError(Exception):
    """It can't be said or done (no such job, one running already)."""


def list_runs(ids=(), log=False):
    """Every scheduled thing (or those `ids`: task or job names), soonest first."""
    tasks, _bad = scheduler.all_tasks()
    state = scheduler.State(scheduler_state())
    now = datetime.now().replace(microsecond=0)
    want = {i.removesuffix(".timer").removeprefix("claude-job@") for i in ids}  # old ids, from a page open across the move
    rows = []
    for t in tasks:
        if want and t.name not in want:
            continue
        st = runlog.state(t.name)
        job = jobs.load(t.job) if t.job else None
        row = {
            "id": t.name,
            "job": t.job,
            "name": t.name,
            "description": t.description,
            "when": scheduler.describe(t),
            "schedule": list(job.schedule) if job else [scheduler.describe(t)],
            "command": " ".join(t.command),
            "next": _epoch(scheduler.next_time(t, now, state.last.get(t.name), state.started)),
            "last": st["last"] if st else None,
            "result": st["result"] if st else "never",
            "enabled": True,
        }
        if log:
            row["log"] = st["log"] if st else []
        rows.append(row)
    # The jobs that don't run on a schedule (off, or paused): no next run, enabled false, but their
    # last run and log all the same (Run now still starts them).
    scheduled = {t.job for t in tasks if t.job}
    for d in sorted(jobs.JOBS.iterdir()) if jobs.JOBS.is_dir() else []:
        if d.name in scheduled or not jobs.is_job(d) or (want and d.name not in want):
            continue
        try:
            job = jobs.load(d)
            ats = scheduler.check(job.schedule, job.timezone)
        except (jobs.JobError, scheduler.BadSchedule, ValueError, OSError):
            continue
        times = scheduler.describe(scheduler.Task(job.name, [], ats, job=job.name)) if ats else ""
        st = runlog.state(job.name)
        row = {
            "id": job.name, "job": job.name, "name": job.name, "description": f"{job.icon} {job.label}",
            "when": f"paused · {times}" if job.paused and times else "paused" if job.paused else "off",
            "schedule": list(job.schedule), "command": " ".join(["bin/job-run", job.name]),
            "next": None, "last": st["last"] if st else None, "result": st["result"] if st else "never",
            "enabled": False,
        }
        if log:
            row["log"] = st["log"] if st else []
        rows.append(row)
    return sorted(rows, key=lambda r: r["next"] or float("inf"))


def times(start, end):
    """Planned runs of jobs from `start` to `end` (epoch seconds): [{"job", "at"}] (seconds)."""
    tasks, _bad = scheduler.all_tasks()
    a, b = datetime.fromtimestamp(start), datetime.fromtimestamp(end)
    out = [{"job": t.job, "at": int(x.timestamp())}
           for t in tasks if t.job for w in t.when if isinstance(w, scheduler.At)
           for x in scheduler.occurrences(w, a - _dt.timedelta(seconds=1), b) if x.timestamp() < end]
    return sorted(out, key=lambda r: r["at"])


def start(job):
    """Starts a job now, in the background, as the scheduler would. Only a job the job reader knows."""
    d = jobs.JOBS / job
    if "/" in job or job.startswith(".") or not jobs.is_job(d):
        raise RunsError(f"no job called {job!r}")
    return spawn(job, [str(jobs.CODE / "bin" / "job-run"), job])


def _epoch(t):
    return int(t.timestamp()) if t else None


def scheduler_state():
    return jobs.ROOT / "state" / "scheduler" / "state.json"


def spawn(name, cmd):
    """Starts `cmd` as a run of `name`, through bin/run-record, in the background (its own session:
    it outlives whoever started it). Refused while a run of it is going."""
    if runlog.current(name):
        raise RunsError(f"{name} is running already")
    lock = runlog.lock(name)
    if not lock:
        raise RunsError(f"{name} is running already")
    log = jobs.ROOT / "logs" / "runs.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    with lock, open(log, "a") as out:  # the run has the lock too, and keeps it
        p = subprocess.Popen([str(jobs.CODE / "bin" / "run-record"), name, "--", *cmd], stdin=subprocess.DEVNULL,
                             stdout=out, stderr=subprocess.STDOUT, start_new_session=True, cwd=str(jobs.CODE),
                             pass_fds=(lock.fileno(),),
                             env={**os.environ, "RUN_RECORDED": "1", runlog.LOCK_FD: str(lock.fileno())})
    return p
