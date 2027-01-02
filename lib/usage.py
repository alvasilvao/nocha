"""What each AI call used: a line per call in the data folder's usage.jsonl, for Settings → Stats.

    {"t": 1766900000, "job": "yoga", "agent": "tutor", "kind": "run", "engine": "claude", "turns": 28,
     "cost": 0.51, "models": {"claude-opus-5-5": {"in", "out", "read", "write", "cost"}},
     "session": "…", "so_far": {…}, "log": "yoga-20261226-054001.jsonl"}

kind: run (a job's), reply (an answer in a job's thread), chat (a DM, or an agent named with @), draft
(a new job or agent). job is null for the last two; agent is whose it was then, so moving a job later
doesn't move what it used. cost is USD at API prices, as the engine reports it: a subscription isn't
charged it. null when the call ended before saying (stopped, out of time). No text is kept.

A resumed Claude session reports the whole session's totals, not the call's. `so_far` keeps them, and a
call's own part is what it adds to the session's last line.

Kept for good (the transcripts it comes from go after 30 days) and in the nightly backup. Recording is
best-effort: it never fails a run.
"""
import contextlib
import fcntl
import json
import re
import sqlite3
import sys
import time

import jobs
import agents

FILE = jobs.ROOT / "usage.jsonl"
KEYS = {"in": "inputTokens", "out": "outputTokens", "read": "cacheReadInputTokens", "write": "cacheCreationInputTokens",
        "cost": "costUSD"}
PI_KEYS = {"in": "input", "out": "output", "read": "cacheRead", "write": "cacheWrite"}
NAME = re.compile(r"(?P<who>.+)-(?P<at>\d{8}-\d{6})\.jsonl")
GOING = 3 * 3600  # a transcript with no end, touched since: its run may be going still


class Meter:
    """Adds up what a call's events say it used. One per call: feed it every event."""

    def __init__(self, engine="claude"):
        self.engine, self.session, self.turns = engine, None, 0
        self.worked = False  # a model answered: with no totals, what it used isn't known
        self.totals = None   # Claude: the session's, from its last result
        self.pi = {}
        self.main = None
        self.searches = {}

    def feed(self, ev):
        if not isinstance(ev, dict):
            return
        kind = ev.get("type")
        if kind == "system" and ev.get("subtype") == "init":
            self.main = ev.get("model")
        elif kind == "assistant":
            # "<synthetic>": Claude Code's own words (the usage limit is reached), no model's
            self.worked |= (ev.get("message") or {}).get("model") not in (None, "<synthetic>")
        elif kind == "result":
            self.session = ev.get("session_id") or self.session
            self.turns += ev.get("num_turns") or 0
            self.searches = {model: u["webSearchRequests"] for model, u in (ev.get("modelUsage") or {}).items()
                             if isinstance(u.get("webSearchRequests"), int)}
            self.totals = {model: {k: u.get(theirs) or 0 for k, theirs in KEYS.items()}
                           for model, u in (ev.get("modelUsage") or {}).items()}
        elif kind == "message_end" and (ev.get("message") or {}).get("role") == "assistant":
            self.engine, self.worked = "pi", True
            self.turns += 1
            m = ev["message"]
            self.main = self.main or m.get("model")
            self.add(m)
        elif kind == "tool_execution_update" and ev.get("toolName") == "agent":
            # A helper's answer (lib/pi-rules.ts): it costs, but the turns and the main model are the run's own.
            if helper := ((ev.get("partialResult") or {}).get("details") or {}).get("helper"):
                self.engine, self.worked = "pi", True
                self.add(helper)

    def add(self, m):
        """What one of pi's answers used."""
        if (u := m.get("usage")) is None:
            return
        sums = self.pi.setdefault(m.get("model") or "pi", dict.fromkeys(KEYS, 0))
        for k, theirs in PI_KEYS.items():
            sums[k] += u.get(theirs) or 0
        sums["cost"] += (u.get("cost") or {}).get("total") or 0

    def run_details(self, resumed=False):
        # Claude's final search counters are session totals. Never attribute a resumed session's
        # earlier searches to this call. pi doesn't report equivalent counters.
        return {"main": self.main, "searches": {} if resumed else self.searches}

    def line(self, who, t, before=None, resumed=False, log=None):
        """The call's line, or None if no model was used. before: the session's totals until this call."""
        models = self.pi if self.engine == "pi" else own_part(self.totals, before)
        known = bool(models) and not (resumed and before is None and self.engine == "claude")
        if not models and not self.worked:
            return None
        d = {"t": int(t), "job": who.get("job"), "agent": who.get("agent"), "kind": who["kind"], "engine": self.engine,
             "turns": self.turns, "cost": round(sum(u["cost"] for u in models.values()), 6) if known else None,
             "models": {m: {**u, "cost": round(u["cost"], 6)} for m, u in models.items()} if known else {}}
        if who["kind"] == "run":
            d.update(self.run_details(resumed))
        if self.totals and self.session:
            d.update(session=self.session, so_far=self.totals)
        if log:
            d["log"] = log
        return d


def own_part(totals, before):
    """What a call added: its session's totals less those before it. The totals themselves when they
    don't include what was before (each count would only grow)."""
    totals = totals or {}
    if not before or any(totals.get(m, {}).get(k, 0) < u[k] - 1e-9 for m, u in before.items() for k in KEYS):
        return totals
    left = {m: {k: u[k] - before.get(m, {}).get(k, 0) for k in KEYS} for m, u in totals.items()}
    return {m: u for m, u in left.items() if any(v > 1e-9 for v in u.values())}


def lines():
    """Every line kept, oldest first; one that doesn't read is passed over."""
    out = []
    try:
        with open(FILE, encoding="utf-8") as f:
            for text in f:
                with contextlib.suppress(ValueError):
                    if isinstance(d := json.loads(text), dict):
                        out.append(d)
    except FileNotFoundError:
        pass
    return out


@contextlib.contextmanager
def locked():
    lock = jobs.STATE / "usage.lock"
    lock.parent.mkdir(parents=True, exist_ok=True)
    with open(lock, "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def session_totals(kept, session):
    return next((d["so_far"] for d in reversed(kept) if session and d.get("session") == session and d.get("so_far")), None)


def record(meter, who, resumed=False, log=None):
    """Keeps a call that just ended. who: {"kind", "job", "agent"}."""
    try:
        with locked():
            if not FILE.exists():
                _import(skip=log)
            kept = lines()
            if log and any(d.get("log") == log for d in kept):
                return
            d = meter.line(who, time.time(), session_totals(kept, meter.session), resumed, log)
            if d:
                with open(FILE, "a", encoding="utf-8") as f:
                    f.write(json.dumps(d) + "\n")
    except Exception as e:  # noqa: BLE001: never fails a run
        print(f"usage: not kept ({e})", file=sys.stderr, flush=True)


def import_logs():
    """The first time: the transcripts still in logs/ (30 days of them). Returns how many calls, or None
    if it was done before."""
    with locked():
        return None if FILE.exists() else _import()


def read_meter(p):
    meter = Meter()
    with open(p, encoding="utf-8", errors="replace") as f:
        for text in f:
            with contextlib.suppress(ValueError):
                meter.feed(json.loads(text))
    return meter


def enrich_runs():
    """Add roles and searches to existing runs once, without recalculating any prices or sessions."""
    with locked():
        if not FILE.exists():
            return 0
        rows = FILE.read_bytes().splitlines(keepends=True)
        changed = 0
        for i, row in enumerate(rows):
            try:
                d = json.loads(row)
                if not isinstance(d, dict) or d.get("kind") != "run" or "main" in d:
                    continue
                name = d.get("log")
                if not isinstance(name, str) or "/" in name or not NAME.fullmatch(name):
                    continue
                p = jobs.LOGS / name
                if p.is_symlink() or not p.is_file():
                    continue
                meter = read_meter(p)
                if meter.session and meter.session != d.get("session"):
                    continue
                d.update(meter.run_details())
                rows[i] = (json.dumps(d) + "\n").encode()
                changed += 1
            except (OSError, ValueError, TypeError, AttributeError):
                continue
        if changed:
            tmp = FILE.with_suffix(".tmp")
            tmp.write_bytes(b"".join(rows))
            tmp.replace(FILE)
        return changed


def _import(skip=None):
    found = []
    for p in sorted(jobs.LOGS.glob("*.jsonl")):
        m = NAME.fullmatch(p.name)
        if not m or p.name == skip:
            continue
        try:
            meter = read_meter(p)
            if meter.totals is None and not meter.pi and time.time() - p.stat().st_mtime < GOING:
                continue
            found.append((time.mktime(time.strptime(m["at"], "%Y%m%d-%H%M%S")), m["who"], p.name, meter))
        except (OSError, ValueError, OverflowError):
            continue
    found.sort(key=lambda x: x[0])
    owners, dms, totals, out = {}, dm_sessions(), {}, []
    for t, who, name, meter in found:
        d = meter.line(owner(who, meter.session, owners, dms), t, totals.get(meter.session), log=name)
        if d:
            out.append(d)
            if d.get("so_far"):
                totals[meter.session] = d["so_far"]
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text("".join(json.dumps(d) + "\n" for d in out), encoding="utf-8")
    tmp.replace(FILE)
    return len(out)


def owner(who, session, owners, dms):
    """Whose a transcript was, by its name: <job>, <job>-reply, or claude-reply (a DM)."""
    if who == "claude-reply":
        return {"kind": "chat", "job": None, "agent": dms.get(session, agents.DEFAULT_AGENT)}
    reply = who.endswith("-reply") and not (jobs.JOBS / who).is_dir()
    job = who.removesuffix("-reply") if reply else who
    if job not in owners:
        try:
            with open(jobs.JOBS / job / "job.toml", "rb") as f:  # not jobs.load: it's whose it is even if it can't run
                owners[job] = jobs.tomllib.load(f).get("agent", agents.DEFAULT_AGENT)
        except (OSError, ValueError):  # a job that's gone, or doesn't read
            owners[job] = None
    return {"kind": "reply" if reply else "run", "job": job, "agent": owners[job]}


def dm_sessions():
    """The agent of each DM's Claude session, from the answers posted in it."""
    try:
        with contextlib.closing(sqlite3.connect(f"file:{jobs.STATE / 'nocha.db'}?mode=ro", uri=True, timeout=5)) as db:
            rows = db.execute("SELECT json_extract(meta, '$.claudeSession'), substr(channel_id, 4) FROM messages "
                              "WHERE channel_id LIKE 'dm-%' AND json_valid(meta)").fetchall()
        return {s: a for s, a in rows if s}
    except sqlite3.Error:
        return {}
