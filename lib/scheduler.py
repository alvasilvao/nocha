"""Nocha's scheduler: what runs when. bin/nocha-scheduler runs it.

What it schedules:
- every job with a `schedule` in its job.toml (bin/job-run <job>), read again every minute;
- the housekeeping, TASKS below.

A job's times are the documented ones (docs/writing-a-job.md): "22:00", "07:30:00", "Mon,Thu 07:30",
"Sat,Sun 09:00", "Mon..Fri 06:00", "1st 08:00" (that day of each month, 1st to 28th: every month has
them). They're in the time zone Nocha is in (Settings → Profile), or in the job's own (`timezone` in its job.toml:
a city's weather, a sport's evening), which stays put when I move. Anything else is refused (and said), never guessed. As
bin/job-schedule: at most MAX_TIMES times, runs at least MIN_GAP apart.

A run missed while the scheduler was down or the machine asleep happens when it's back: once per job,
however many of its times went by (one brief covers them all), if one was due in the last CATCH_UP.
"""
import dataclasses
import datetime as dt
import json
import re
import zoneinfo

import jobs

MAX_TIMES = 24  # as many as MIN_GAP allows in a day
MIN_GAP = dt.timedelta(hours=1)
CATCH_UP = dt.timedelta(days=7)  # a week: a weekly job missed during a week away still runs
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


class BadSchedule(ValueError):
    """A time the scheduler doesn't read, in a line."""


@dataclasses.dataclass(frozen=True)
class At:
    """A time of day, on some weekdays (0 = Monday), or on one day of each month (`date`).
    zone: the time zone that's in ("": the one Nocha is in)."""
    days: frozenset
    hour: int
    minute: int
    date: int | None = None
    zone: str = ""


@dataclasses.dataclass(frozen=True)
class Every:
    """Every `every` after the last run; the first `first` after the scheduler starts."""
    every: dt.timedelta
    first: dt.timedelta


@dataclasses.dataclass(frozen=True)
class Task:
    name: str
    command: list   # relative to the code folder when it starts with bin/
    when: tuple     # of At / Every
    job: str | None = None
    description: str = ""


# The housekeeping: posting results, committing the notes, the nightly backup.
TASKS = [
    Task("nocha-sync", ["bin/post-results", "--all"], (Every(dt.timedelta(minutes=2), dt.timedelta(minutes=1)),),
         description="Every 2 min: post job results to Nocha that aren't there yet"),
    Task("notes-commit", ["bin/notes-commit"], (Every(dt.timedelta(minutes=15), dt.timedelta(minutes=5)),),
         description="Every 15 min: commit changes in the notes vault"),
    Task("nocha-backup", ["bin/nocha-backup"], (At(frozenset(range(7)), 3, 30),),
         description="Nightly at 03:30: commit the data folder and the notes locally"),
]


FULL = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def _day(name):
    n = name.lower()
    for i in range(7):
        if n in (DAYS[i], FULL[i]):
            return i
    raise BadSchedule(f"`{name}` isn't a day (Mon, Tue, … Sun)")


def _days(spec):
    """"Mon,Thu", "Mon..Fri", "Sat,Sun" → weekday numbers (0 = Monday)."""
    out = set()
    for part in spec.split(","):
        a, sep, b = part.partition("..")
        i = _day(a)
        j = _day(b) if sep else i
        while True:
            out.add(i)
            if i == j:
                break
            i = (i + 1) % 7
    return frozenset(out)


def parse(text):
    """One schedule entry → At. Raises BadSchedule."""
    s = " ".join(str(text).split())
    m = re.fullmatch(r"(?:(\S+) )?(\d{1,2}):(\d\d)(?::00)?", s)
    if not m:
        raise BadSchedule(f"`{text}` isn't a time the scheduler reads (e.g. 22:00 or Mon,Thu 07:30)")
    monthly = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)", m[1] or "", re.I)
    date = int(monthly[1]) if monthly else None
    if date is not None and not 1 <= date <= 28:
        raise BadSchedule(f"`{text}`: a day of the month is 1st to 28th")
    days = _days(m[1]) if m[1] and not monthly else frozenset(range(7))
    hour, minute = int(m[2]), int(m[3])
    if hour > 23 or minute > 59:
        raise BadSchedule(f"`{text}`: no such time")
    return At(days, hour, minute, date)


def occurrences(at, start, end):
    """The datetimes of `at` in (start, end], local time, naive."""
    if at.zone:
        there = zoneinfo.ZoneInfo(at.zone)
        a, b = (t.astimezone(there).replace(tzinfo=None) for t in (start, end))
        # A minute more on each side: compared again here, as the clocks may change in between.
        found = occurrences(dataclasses.replace(at, zone=""), a - dt.timedelta(minutes=1), b + dt.timedelta(minutes=1))
        here = (t.replace(tzinfo=there).astimezone().replace(tzinfo=None) for t in found)
        return [t for t in here if start < t <= end]
    out = []
    day = start.date()
    while day <= end.date():
        if day.weekday() in at.days and at.date in (None, day.day):
            t = dt.datetime.combine(day, dt.time(at.hour, at.minute))
            if start < t <= end:
                out.append(t)
        day += dt.timedelta(days=1)
    return out


def check(entries, zone=""):
    """A job's schedule (and its own time zone) → its At's. Raises BadSchedule (too many, too close)."""
    ats = tuple(parse(e) for e in entries)
    if len(ats) > MAX_TIMES:
        raise BadSchedule(f"at most {MAX_TIMES} times")
    week = dt.datetime(2026, 1, 5)  # a Monday: one week of runs, and the first of the next
    # With a day of the month, long enough for it to meet every weekday.
    span = dt.timedelta(days=400 if any(a.date for a in ats) else 8)
    runs = sorted({t for a in ats for t in occurrences(a, week - dt.timedelta(seconds=1), week + span)})
    for a, b in zip(runs, runs[1:]):
        if b - a < MIN_GAP:
            raise BadSchedule(f"runs at least an hour apart ({a:%a %H:%M} and {b:%H:%M} are closer)")
    return tuple(dataclasses.replace(a, zone=zone) for a in ats)


def job_tasks():
    """(the jobs' tasks, {job: why its schedule was refused})."""
    tasks, bad = [], {}
    for d in sorted(jobs.JOBS.iterdir()) if jobs.JOBS.is_dir() else []:
        if not jobs.is_job(d):
            continue
        try:
            job = jobs.load(d)
            ats = check(job.schedule, job.timezone)
        except (jobs.JobError, BadSchedule, ValueError, OSError) as e:
            bad[d.name] = str(e)
            continue
        if ats and not job.paused:  # paused: its times are kept, it doesn't run on them
            tasks.append(Task(job.name, ["bin/job-run", job.name], ats, job=job.name, description=f"{job.icon} {job.label}"))
    return tasks, bad


def due(task, now, prev, last_run, started):
    """Why `task` runs now ("due", or "missed": its time passed while the scheduler was down), or None.
    prev: when the scheduler last looked (kept across restarts; None the first time ever, when nothing
    is caught up); last_run: when the task last ran (None: never); started: when this scheduler started."""
    for w in task.when:
        if isinstance(w, Every):
            if last_run is None or last_run < started:
                if now >= started + w.first:
                    return "due"
            # Or the clock went back (the end of summer time: these times are local): not an hour
            # without the housekeeping while it catches up with the last run.
            elif now >= last_run + w.every or last_run > now + dt.timedelta(minutes=1):
                return "due"
            continue
        since = max(prev, now - CATCH_UP) if prev else now - dt.timedelta(minutes=1)
        if last_run and last_run > since:
            since = last_run
        times = occurrences(w, since, now)
        if times:
            return "missed" if times[-1] < now - dt.timedelta(minutes=2) else "due"
    return None


def next_time(task, now, last_run, started=None):
    """When `task` runs next after `now` (None: never in the next 32 days)."""
    out = []
    for w in task.when:
        if isinstance(w, Every):
            base = last_run if last_run and (started is None or last_run >= started) else (started or now)
            out.append(max(base + (w.every if last_run and base == last_run else w.first), now))
        else:
            times = occurrences(w, now, now + dt.timedelta(days=32))
            if times:
                out.append(times[0])
    return min(out) if out else None


def all_tasks():
    """The housekeeping and the jobs: ([Task], {job: why its schedule was refused}). A job can't take a
    housekeeping task's name (their run records share a folder)."""
    found, bad = job_tasks()
    names = {t.name for t in TASKS}
    for t in [t for t in found if t.name in names]:
        found.remove(t)
        bad[t.name] = f"`{t.name}` is the name of Nocha's own {t.name} task: rename the job"
    return TASKS + found, bad


def ordinal(n):
    return f"{n}{'th' if 10 < n % 100 < 14 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def describe(task):
    parts = []
    for w in task.when:
        if isinstance(w, Every):
            parts.append(f"every {int(w.every.total_seconds() // 60)} min")
        else:
            days = "daily" if len(w.days) == 7 else ",".join(DAYS[d].title() for d in sorted(w.days))
            if w.date:
                days = ordinal(w.date)
            parts.append(f"{days} {w.hour:02d}:{w.minute:02d}")
    zone = next((w.zone for w in task.when if isinstance(w, At) and w.zone), "")
    return " · ".join(parts) + (f" ({zone})" if zone else "")


class State:
    """state/scheduler/state.json: when it last looked (tick), and when each task last
    ran: what the clock said, and the moment too (`at`, `tick_at`: epoch seconds). When I go to another time zone, the
    clock is what counts for what follows me (07:00 is done for today), and the moment for what has its own zone."""

    def __init__(self, path):
        self.path = path
        try:
            raw = json.loads(path.read_text())
        except (OSError, ValueError):
            raw = {}
        self.last = {k: dt.datetime.fromisoformat(v) for k, v in raw.get("last", {}).items()}
        self.tick = dt.datetime.fromisoformat(raw["tick"]) if raw.get("tick") else None
        self.started = dt.datetime.fromisoformat(raw["started"]) if raw.get("started") else None
        self.at = {k: v for k, v in raw.get("at", {}).items() if k in self.last}
        self.tick_at = raw.get("tick_at")

    def ran(self, name, now):
        self.last[name], self.at[name] = now, now.timestamp()

    def looked(self, now):
        self.tick, self.tick_at = now, now.timestamp()

    def seen(self, task):
        """When it last looked, and when the task last ran, as `due` compares them with the clock now."""
        tick, last = self.tick, self.last.get(task.name)
        if any(isinstance(w, At) and w.zone for w in task.when):
            tick = dt.datetime.fromtimestamp(self.tick_at) if self.tick_at else tick
            last = dt.datetime.fromtimestamp(self.at[task.name]) if task.name in self.at else last
        return tick, last

    def save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"tick": self.tick.isoformat() if self.tick else None,
                                   "started": self.started.isoformat() if self.started else None,
                                   "tick_at": self.tick_at, "at": self.at,
                                   "last": {k: v.isoformat() for k, v in self.last.items()}}, indent=1))
        tmp.replace(self.path)
