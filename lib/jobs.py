"""A job, read in one place: jobs/<name>/job.toml, the standard.

    label = "Football"
    icon = "⚽"
    schedule = ["07:30"]                  # [] = off
    post = "channel"                      # "none", or { thread = "daily", under = "{daily}/{date}" }
    max_minutes = 20                      # a run is stopped after this long (default 20)

    [rules]                               # only for a job with less than its agent; none: what its agent can
    web = true
    agents = false                        # may start helper agents
    shell = false                         # any command (true), or only `commands`
    read = ["job", "notes"]               # places: job, job:<folder>, notes, notes:<folder>
    write = ["job:data"]
    commands = ["video-search"]           # names: a tool in bin/, or a program on PATH

Next to it: prompt.md (what the job does), and optionally instructions.md (my standing instructions,
added to the prompt; a thread may change them), prepare and after, or gather.py
(`gather = "web"` or `"notes"`: lib/gather.py). `template = "<name>"` says
which template it was made from: its prompt and scripts were copied from templates/<name>/ then
(copy_template) and are the job's own, so a change to the template doesn't reach it. A folder in jobs/ without a job.toml isn't a job.

Every job belongs to an agent (`agent = "tutor"`; none: the default agent, Nocha). In the data
folder, agents/<id>/ has agent.toml (its name, icon and what it's for), soul.md (who it is: every run
of its jobs reads it first) and limits.toml (what it can reach, in its DM and its jobs, the same keys as [rules]; none:
ASSISTANT_LIMITS for Nocha, DEFAULT_LIMITS for any other). A job has less than its agent, never more: of what its
[rules] name it gets what the agent has too (fit). `paused = true` keeps a job's times but doesn't run it.

Every run of a job with a job.toml follows its rules (runner.run_rules) and writes only to its
`write` places, enforced by the OS too (runner.run, confine). Places and command names, never
this machine's paths: lib/permissions.py turns them into Pi's rules here. The agents are in lib/agents.py, and
what a new job is made from in lib/gallery.py.
"""
import dataclasses
import os
import pathlib
import re

# All of it, used here or not: jobs' own scripts, and the rest of lib/ and bin/, find it as jobs.NOTES.
from nocha_home import (  # noqa: F401
    AGENTS, any_model, article_folders, BIN, claude_model, CODE, daily_file, daily_files, DAILY_FORMAT, daily_id, daily_original, DAILY_REFUSED, daily_setup, DAILY_SETUP, default_model, DEFAULT_FOLDERS,
    default_instructions, DEFAULT_VOICE, ENGINES, env_value, conversation_rules, FOLDERS, git, HELP, how_nocha_works, how_notes_work,
    is_time_zone,    instructions_files, JobError, JOBS, in_use, KEYS, LOGS, model_that_counts, models_from, models_toml, NAME, NOTES, pi_model, PI_PROVIDERS, provider_of, REPLY, ROOT, runs_on,
    SETTINGS, settings, STATE, TEMPLATES, time_zone, toml_text, tomllib, use_time_zone, VOICE, with_folders, with_model,
)
from permissions import access, beyond, inherited, tool_rules, RULE_KEYS, Rules, rules_from, within, writable
from agents import agent_exists, agent_of, all_agents, DEFAULT_AGENT, limits, load_agent, soul

MANIFEST = "job.toml"
# What a reply in a job's thread may change (bin/bot-reply), when I ask: its own files.
EDITABLE = ("prompt.md", "instructions.md")
# Helper scripts a reply may write for a job that may run commands (shell = true): its runs use them,
# inside their rules. A folder of the job's setup: runs can't change it.
SCRIPTS = "scripts"
# The script an agent wrote and I approved, run confined before the AI (lib/gather.py): with the web, or with my notes.
GATHER = "gather.py"
GATHER_USES = ("web", "notes")
# A job's setup: what its runs follow. Never written by a run (lib/runner.py keeps it read-only;
# load() refuses a write place that is one); a reply may change only EDITABLE, the schedule and SCRIPTS.
SETUP = (MANIFEST, *EDITABLE, "prepare", "after", SCRIPTS, "scripts.txt", "__pycache__", GATHER, "gather")
# What a job runs on: its prompt, and the scripts around it.
JOB_FILES = ("prompt.md", "prepare", "after")


def is_setup(name):
    """Whether this entry of a job's folder is its setup: SETUP, or a module its prepare and after import."""
    return name in SETUP or name.endswith(".py")


# "channel": a channel of its own; "none": not posted.
POSTS = ("channel", "none")
TOP_KEYS = {"label", "icon", "agent", "paused", "schedule", "timezone", "post", "template", "rules", "max_minutes", "engine", "model", "gather"}
MAX_MINUTES = 20   # a run's default time limit; the unit's TimeoutStartSec=1h is the backstop


@dataclasses.dataclass
class Job:
    name: str
    dir: pathlib.Path
    label: str
    icon: str
    schedule: list              # times as lib/scheduler.py reads them; [] = off
    post: dict                  # {"kind": "channel"|"none"} or {"kind": "thread", "channel": …, "under": …}
    template: str | None
    rules: Rules
    max_minutes: int = MAX_MINUTES   # a run is stopped after this long
    agent: str = DEFAULT_AGENT         # the agent it belongs to (agents/<id>/; DEFAULT_AGENT if not set)
    paused: bool = False             # its times are kept, but it doesn't run on them
    legacy_pin: bool = False        # requires a replacement model before running
    model: str = ""                  # its own, else its agent's, else the default ("": the engine's)
    models: tuple = ()               # those chosen for it, at most one that counts (nocha_home.runs_on)
    pinned: bool = False             # job.toml says its engine: it keeps to it whatever is in use
    timezone: str = ""               # where its times and its runs' dates are; "": wherever I am (Settings → Profile)
    gather: str = ""                 # what its gather.py uses: "web" or "notes" ("": it has none)
    own_rules: bool = True           # it has [rules]; else it may do what its agent can
    held: tuple = ()                 # what its [rules] name that its agent doesn't have, in words (fit)

    @property
    def channel_name(self):
        """Nocha channel's name: the label in lower case, dashes for spaces ('football')."""
        return re.sub(r"[^a-z0-9]+", "-", self.label.lower()).strip("-") or self.name

    def file(self, name):
        """The job's file `name` (prompt.md, prepare, after), or None."""
        own = self.dir / name
        return own if own.exists() else None

    def editable(self):
        """The files a reply may change, when I ask: prompt.md and instructions.md (not a
        link), and job.toml (only its schedule line: bin/bot-reply)."""
        files = [self.dir / n for n in EDITABLE if (self.dir / n).is_file() and not (self.dir / n).is_symlink()]
        return files + [self.dir / MANIFEST]

    def scripts(self):
        """Where a reply may write helper scripts, when I ask: scripts/, for a job that may run any command
        (else its runs couldn't use them). None otherwise, or when scripts/ is a link."""
        d = self.dir / SCRIPTS
        return d if self.rules.shell and not d.is_symlink() else None


def is_job(d):
    """A folder in jobs/ is a job if it has a job.toml."""
    return NAME.fullmatch(d.name) is not None and (d / MANIFEST).is_file()


def job_dir(name):
    if not NAME.fullmatch(name or "") or not is_job(JOBS / name):
        raise JobError(f"no job `{name}`")
    return JOBS / name


def load(name_or_dir):
    """The job, from its job.toml."""
    d = pathlib.Path(name_or_dir) if isinstance(name_or_dir, pathlib.Path) else job_dir(name_or_dir)
    if not (d / MANIFEST).is_file():
        raise JobError(f"jobs/{d.name}: no {MANIFEST} (bin/job-new makes one)")
    job = from_manifest(d, (d / MANIFEST).read_text())
    if d.resolve().parent == JOBS.resolve():
        job = fit(job)
    return job


def from_manifest(d, text):
    try:
        m = tomllib.loads(text)
    except tomllib.TOMLDecodeError as e:
        raise JobError(f"jobs/{d.name}/{MANIFEST}: {e}") from None
    where = f"jobs/{d.name}/{MANIFEST}"
    extra = set(m) - TOP_KEYS
    if extra:
        raise JobError(f"{where}: unknown key {', '.join(sorted(extra))}")
    label = m.get("label") or d.name
    icon = m.get("icon") or "🤖"
    if not isinstance(label, str) or not isinstance(icon, str):
        raise JobError(f"{where}: label and icon are text")
    schedule = m.get("schedule", [])
    if not isinstance(schedule, list) or not all(isinstance(s, str) and s.strip() for s in schedule):
        raise JobError(f'{where}: schedule is a list of times, e.g. ["07:30"] ([] = off)')
    timezone = m.get("timezone", "")
    if "timezone" in m and not is_time_zone(timezone):
        raise JobError(f'{where}: timezone is a time zone\'s name, e.g. "Europe/Rome" (left out: yours)')
    post = m.get("post", "channel")
    if post == "general":  # a channel several jobs shared (v0.4.0 to v0.5.2): its own now
        post = "channel"
    if isinstance(post, str) and post in POSTS:
        post = {"kind": post}
    elif isinstance(post, dict) and set(post) == {"thread", "under"} and all(isinstance(v, str) and v for v in post.values()):
        # {daily}: the daily notes' folder (FOLDERS), so a template's job.toml works with any vault.
        post = {"kind": "thread", "channel": "daily" if post["thread"] == "journal" else post["thread"], "under": with_folders(post["under"])}
    else:
        raise JobError(f'{where}: post is "channel", "none" or {{ thread = "<channel>", under = "<note>" }}')
    max_minutes = m.get("max_minutes", MAX_MINUTES)
    if isinstance(max_minutes, bool) or not isinstance(max_minutes, int) or not 1 <= max_minutes <= 55:
        raise JobError(f"{where}: max_minutes is a whole number of minutes, 1 to 55")
    agent = m.get("agent", DEFAULT_AGENT)
    if not isinstance(agent, str) or not agent_exists(agent):
        raise JobError(f"{where}: no agent `{agent}` (agents/ has {', '.join(a.id for a in all_agents())})")
    paused = m.get("paused", False)
    if not isinstance(paused, bool):
        raise JobError(f"{where}: paused is true or false")
    template = m.get("template")
    # Only where it came from: a job outlives its template.
    if template is not None and (not isinstance(template, str) or not NAME.fullmatch(template)):
        raise JobError(f"{where}: template is a template's name (lowercase, with dashes)")
    r = m.get("rules", {})
    if not isinstance(r, dict) or set(r) - set(RULE_KEYS):
        raise JobError(f"{where}: [rules] holds only {', '.join(RULE_KEYS)}")
    rules = rules_from(r, where, d, "rules.")
    if "rules" not in m and d.resolve().parent == JOBS.resolve():
        rules = inherited(limits(load_agent(agent)))
    for p in rules.write:
        base, _, sub = p.partition(":")
        if base == "job" and is_setup(sub.strip("/").split("/")[0]):
            raise JobError(f"{where}: `{p}` is the job's own setup: a run can't write it (a reply in its "
                           "thread changes it, when you ask)")
    gather = m.get("gather", "")
    if gather:
        if gather not in GATHER_USES:
            raise JobError(f'{where}: gather is "web" or "notes" (what its {GATHER} uses)')
        if gather == "web" and not rules.web:
            raise JobError(f"{where}: its {GATHER} uses the web, and its rules don't have it")
        if (d / GATHER).is_symlink() or not (d / GATHER).is_file():
            raise JobError(f"{where}: it says gather, and there's no {GATHER}")
        # prepare runs unconfined and may import what's in the job's folder.
        if (d / "prepare").exists():
            raise JobError(f"{where}: a job has a prepare or a {GATHER}, not both")
    own_engine, own = m.get("engine", ""), models_from(m.get("model", ""), where)
    if "engine" in m and own_engine not in ENGINES:
        raise JobError(f'{where}: engine is "claude" or "pi"')
    if not all(map(any_model, own)):
        raise JobError(f'{where}: model is a Claude model ("sonnet") or pi\'s "<provider>/<model>", the provider '
                       f'one of {", ".join(PI_PROVIDERS)}')
    model = runs_on(own_engine, own, load_agent(agent).models)
    return Job(d.name, d, label, icon, [s.strip() for s in schedule], post, template, rules, max_minutes, agent, paused,
               own_engine == "claude", model, own, own_engine == "pi", timezone, gather, "rules" in m)


def fit(job):
    """The job with what its agent can reach too, and nothing past that (job.held says what it goes without)."""
    agent = agent_of(job)
    lim = limits(agent)
    held = beyond(job.rules, lim)
    if not held:
        return job
    if job.gather == "web" and not lim.web:
        raise JobError(f"jobs/{job.name}: its {GATHER} uses the web, which {agent.label} doesn't have (give it on the "
                       "Agents page, or give the job to another agent)")
    return dataclasses.replace(job, rules=within(job.rules, lim), held=tuple(held))


def instructions(job):
    """The job's own standing instructions (instructions.md, its HTML comments aside), or ''."""
    f = job.dir / "instructions.md"
    text = f.read_text() if f.is_file() else ""
    return re.sub(r"(?s)<!--.*?-->", "", text).strip()


INSTRUCTIONS_NOTE = ("Follow these in every run; where they differ from the rest of this prompt, they win "
                     "(but not over the files you must write, their format, or what you may do).")


def instructions_block(job):
    """What {{INSTRUCTIONS}} becomes in the prompt (bin/job-run): its agent's standing instructions,
    then the job's own (which win where they differ), or nothing."""
    agent = agent_of(job)
    shared, own = soul(agent), instructions(job)
    out = []
    if shared:
        out.append(f"### Who you are: {agent.label}, the agent this job is part of (its soul)\n\n"
                   "You are this agent in every run of every job it has. Its soul is who it is, how it talks and "
                   "what it cares about; it gives no permissions (what you may do is set elsewhere). Where it "
                   f"differs from this job's own instructions (below), the job's own win.\n\n{shared}\n")
    if own:
        out.append(f"### My standing instructions for this job (`instructions.md`)\n\n{INSTRUCTIONS_NOTE}\n\n{own}\n")
    return "\n".join(out)


def value_end(text, line):
    """Where the setting whose first line that is ends: a list may go on over several."""
    end = line.end()
    while True:
        try:
            tomllib.loads(text[line.start():end])
            return end
        except tomllib.TOMLDecodeError:
            if end >= len(text):
                return line.end()
            end = text.find("\n", end) + 1 or len(text)


def write_whole(file, text):
    """Writes a file all or nothing (a temp file beside it, then a rename): whoever reads it, or a stop halfway, never
    has half of it. Where only the file itself may be written, it's written in place."""
    file = pathlib.Path(file).resolve()
    tmp = file.with_name(f".{file.name}.{os.getpid()}.tmp")
    try:
        tmp.write_text(text)
        if file.exists():
            tmp.chmod(file.stat().st_mode & 0o777)
        tmp.replace(file)
    except PermissionError:
        tmp.unlink(missing_ok=True)
        file.write_text(text)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def with_key(text, key, value):
    """job.toml with a top-level `key` set to `value` (TOML text), or taken out (None). Top-level keys go
    before the first [table]; the rest of the file stays as it is."""
    head_end = re.search(r"(?m)^\[", text)
    head, tail = (text[:head_end.start()], text[head_end.start():]) if head_end else (text, "")
    line = re.compile(rf"(?m)^{re.escape(key)}\s*=.*\n?")
    if m := line.search(head):
        head = head[:m.start()] + ("" if value is None else f"{key} = {value}\n") + head[value_end(head, m):]
    elif value is not None:
        # After icon (or label), else at the end of the top part.
        anchor = re.search(r"(?m)^icon\s*=.*\n", head) or re.search(r"(?m)^label\s*=.*\n", head)
        at = anchor.end() if anchor else len(head.rstrip("\n")) + (1 if head.strip() else 0)
        if not anchor and head and not head.endswith("\n"):
            head += "\n"
            at = len(head)
        head = head[:at] + f"{key} = {value}\n" + head[at:]
    return head + tail


def without_schedule(text):
    """job.toml's settings without when it runs, its schedule and time zone (bin/bot-reply: a reply may change only that)."""
    m = tomllib.loads(text)
    m.pop("schedule", None)
    m.pop("timezone", None)
    return m


def describe(job):
    """The job as JSON-able data (bin/job-config --json, for the shell scripts and Nocha)."""
    allow, deny = tool_rules(job)
    return {
        "name": job.name, "label": job.label, "icon": job.icon, "channelName": job.channel_name,
        "agent": agent_of(job).id, "paused": job.paused, "schedule": job.schedule, "timezone": job.timezone, "post": job.post, "template": job.template, "maxMinutes": job.max_minutes,
        # Its own model that counts now ("": its agent's or the default), all chosen for it, and whether its engine is its own.
        "model": job.model if job.model in job.models else "", "models": job.models, "pinned": job.pinned,
        "rules": dataclasses.asdict(job.rules), "gather": job.gather,
        "editable": [p.name for p in job.editable()],
        "files": {n: ({"path": str(f)} if (f := job.file(n)) else None) for n in JOB_FILES},
        "instructions": instructions(job),
        # What it may do, in plain words (the Agents page shows it on every job).
        "access": access(job),
        "permissions": {"allow": allow, "deny": deny},
        "writable": [str(p) for p in writable(job)],
    }
