"""A job, read in one place: jobs/<name>/job.toml, the standard.

    label = "Football"
    icon = "⚽"
    schedule = ["07:30"]                  # [] = off
    post = "channel"                      # "none", or { thread = "daily", under = "{daily}/{date}" }
    max_minutes = 20                      # a run is stopped after this long (default 20)

    [rules]                               # what a run of it may do
    web = true
    agents = false                        # may start helper agents
    shell = false                         # any command (true), or only `commands`
    read = ["job", "notes"]               # places: job, job:<folder>, notes, notes:<folder>
    write = ["job:data"]
    commands = ["video-search"]           # names: a tool in bin/, or a program on PATH

Next to it: prompt.md (what the job does), and optionally instructions.md (my standing instructions,
added to the prompt; a thread may change them), prepare and after. `template = "<name>"` says
which template it was made from: its prompt and scripts were copied from templates/<name>/ then
(copy_template) and are the job's own, so a change to the template doesn't reach it. A folder in jobs/ without a job.toml isn't a job.

Every job belongs to an agent (`agent = "tutor"`; none: the default agent, Assistant). In the data
folder, agents/<id>/ has agent.toml (its name, icon and what it's for), soul.md (who it is: every run
of its jobs reads it first) and limits.toml (the most its jobs may do, the same keys as [rules]; none:
ASSISTANT_LIMITS for Assistant, DEFAULT_LIMITS for any other). A job outside its agent's limits
isn't run (load refuses it), and what I should think about before giving a job its rules is said (risk), not refused. `paused = true` keeps a job's times but doesn't run it.

Every run of a job with a job.toml follows its rules (claude_run.strict_args) and writes only to its
`write` places, enforced by the OS too (claude_run.run, confine). Places and command names, never
this machine's paths: permissions() turns them into Claude Code rules here.
"""
import dataclasses
import json
import os
import pathlib
import re
import shlex
import shutil
import sys

try:
    import tomllib  # Python 3.11+
except ModuleNotFoundError:  # 3.10: the same parser, as a package
    import tomli as tomllib

CODE = pathlib.Path(__file__).resolve().parent.parent  # the code (this repo): bin/, lib/, templates/, web/
# The data: one person's jobs/, state/ (Nocha's database, outbox, replies), logs/ and nocha.toml, in a
# folder of their own (its own git repo, never published). NOCHA_HOME, else ~/nocha. Nocha reads the same.
ROOT = pathlib.Path(os.environ.get("NOCHA_HOME") or pathlib.Path.home() / "nocha").expanduser().resolve()
JOBS = ROOT / "jobs"
AGENTS = ROOT / "agents"
STATE = ROOT / "state"
LOGS = ROOT / "logs"
SETTINGS = ROOT / "nocha.toml"
BIN = CODE / "bin"
TEMPLATES = CODE / "templates"


def settings():
    """nocha.toml, the data folder's settings ({} if there's none): `notes`, the vault's folder,
    `hosts`, the names Nocha answers to besides this machine (e.g. its tailnet name),
    `private`, the folders to warn about with the web (PRIVATE),
    `reply`, the command that answers replies in threads (REPLY), `[folders]`, the vault's
    folders Nocha and the templates use (FOLDERS), and `[voice]`, Nocha's voice capture (VOICE)."""
    try:
        with open(SETTINGS, "rb") as f:
            s = tomllib.load(f)
    except FileNotFoundError:
        return {}
    except (tomllib.TOMLDecodeError, OSError) as e:
        raise SystemExit(f"{SETTINGS}: {e}")
    if "notes" in s and not isinstance(s["notes"], str):
        raise SystemExit(f"{SETTINGS}: notes is a folder, e.g. \"~/notes\"")
    if "hosts" in s and not (isinstance(s["hosts"], list) and all(isinstance(h, str) and h and "," not in h for h in s["hosts"])):
        raise SystemExit(f"{SETTINGS}: hosts is a list of names, e.g. [\"me.tailnet.ts.net\"]")
    if "reply" in s and not isinstance(s["reply"], str):
        raise SystemExit(f"{SETTINGS}: reply is a command, e.g. \"bin/nocha-reply\" (\"\" for none)")
    folders = s.get("folders", {})
    if not isinstance(folders, dict) or set(folders) - set(DEFAULT_FOLDERS):
        raise SystemExit(f"{SETTINGS}: [folders] has {', '.join(DEFAULT_FOLDERS)}")
    for key, f in folders.items():
        parts = f.split("/") if isinstance(f, str) else []
        if not parts or any(p in ("", ".", "..") or p.startswith(".") for p in parts):
            raise SystemExit(f"{SETTINGS}: folders.{key} is a folder in the vault, e.g. \"{DEFAULT_FOLDERS[key]}\"")
    # The agents' DM folders can't be in the Journal's: a channel's folder doesn't hold another channel's.
    vault = pathlib.Path(os.environ.get("NOTES_DIR") or s.get("notes") or "~/notes").expanduser()
    every = {**DEFAULT_FOLDERS, **folders, "daily": folders.get("daily") or daily_folder(vault)}
    if (every["dms"] + "/").lower().startswith(every["daily"].lower() + "/"):
        raise SystemExit(f"{SETTINGS}: folders.dms can't be in folders.daily ({every['daily']}): that's a channel's folder")
    private = s.get("private", [])
    if not isinstance(private, list) or not all(isinstance(f, str) and f.strip("/ ") and ".." not in f for f in private):
        raise SystemExit(f"{SETTINGS}: private is a list of folders in the vault, e.g. [\"{{daily}}\", \"People\"]")
    voice = s.get("voice", {})
    if not isinstance(voice, dict) or set(voice) - set(DEFAULT_VOICE):
        raise SystemExit(f"{SETTINGS}: [voice] has {', '.join(DEFAULT_VOICE)}")
    words = voice.get("task_words", [])
    if not isinstance(words, list) or not all(isinstance(w, str) and w.strip() for w in words):
        raise SystemExit(f"{SETTINGS}: voice.task_words is a list of words, e.g. [\"task\"]")
    price = voice.get("price_per_hour", 0)
    if isinstance(price, bool) or not isinstance(price, (int, float)) or price < 0:
        raise SystemExit(f"{SETTINGS}: voice.price_per_hour is a number, e.g. 0.18")
    if not isinstance(voice.get("keywords", ""), str):
        raise SystemExit(f"{SETTINGS}: voice.keywords is a note, e.g. \"Voice/Keywords\" (\"\" for none)")
    langs = voice.get("languages", ["English"])
    if not isinstance(langs, list) or not langs or not all(isinstance(w, str) and w.strip() for w in langs):
        raise SystemExit(f"{SETTINGS}: voice.languages is a list of languages, e.g. [\"English\", \"Spanish\"]")
    engine, model = s.get("engine", "claude"), s.get("model", "")
    if engine not in ENGINES or (engine == "pi" and not pi_model(model)) or (model and not any_model(model)):
        raise SystemExit(f'{SETTINGS}: engine is "claude" or "pi", and pi needs model = "<provider>/<model>", the '
                         f'provider one of {", ".join(PI_PROVIDERS)}')
    return s


# What runs a job or a conversation: Claude Code (the default) or pi (lib/pi_run.py), with these
# subscriptions. job.toml says for a job; nocha.toml for the rest.
ENGINES = ("claude", "pi")
PI_PROVIDERS = ("openai-codex", "github-copilot", "kimi-coding", "xai", "opencode-go", "zai", "openai", "openrouter",
                "local")  # a server of your own (lib/local_model.py)


def env_value(name):
    """A setting in the data folder's .env as it is now ("" if it isn't there): one saved on the page counts at once."""
    try:
        for line in (ROOT / ".env").read_text().splitlines():
            key, _, value = line.strip().removeprefix("export ").partition("=")
            if key.strip() == name:
                return "".join(shlex.split(value)[:1])
    except (OSError, ValueError):
        pass
    return ""


def default_engine():
    """(engine, pi's model) for whatever doesn't say, read fresh: Settings → AI changes it while the
    scheduler runs."""
    s = settings()
    return s.get("engine", "claude"), s.get("model", "")


def engine_chosen():
    """Whether someone chose what runs it all (Settings → AI): without that, Claude Code is only the default."""
    return "engine" in settings()


def instructions_files(folder):
    """A folder's instructions for both engines: AGENTS.md and .claude/AGENTS.md, those that are there.
    Claude Code reads them itself where the folder has no CLAUDE.md, which would win over them."""
    folder = pathlib.Path(folder)
    return [f for f in (folder / "AGENTS.md", folder / ".claude" / "AGENTS.md") if f.is_file()]


def pi_model(model):
    provider, _, name = model.partition("/") if isinstance(model, str) else ("", "", "")
    return provider in PI_PROVIDERS and bool(name)


def claude_model(model):
    """A name Claude Code takes: an alias (sonnet, opus) or a full id, never pi's provider/model."""
    return isinstance(model, str) and re.fullmatch(r"[a-z][\w.\[\]-]*", model) is not None


def any_model(model):
    return claude_model(model) or pi_model(model)


def model_for(engine, *choices):
    """The first of the choices (a job's, its agent's, the default) this engine has; "" if none. One
    for the other engine is passed over, and counts again when the engine is switched back."""
    fits = pi_model if engine == "pi" else claude_model
    return next((m for m in choices if m and fits(m)), "")



# Voice capture in Nocha (nocha.toml's [voice]; these are the defaults).
DEFAULT_VOICE = {
    "task_words": ["task"],          # a capture starting with one is a to-do ("Task: call the bank")
    "price_per_hour": 0.18,          # what transcription costs (USD an hour), for the usage on /settings
    "keywords": "Voice/Keywords",    # a note whose lines help spell names right ("" for none)
    "languages": ["English"],        # the languages you speak in, for speech to text
}


# The vault's folders with a meaning (nocha.toml's [folders]; these are the defaults). Nocha reads
# them through bin/nocha-config folders. Set one before it holds notes, or move the folder with it.
DEFAULT_FOLDERS = {
    "daily": "Journal",                    # a note a day: the Journal (or what daily_folder finds)
    "daily_template": "Templates/Daily",   # a new daily note starts from this note, if it's there
    "jobs": "Jobs",                        # a job's channel gets its folder here: Jobs/<label>
    "dms": "DMs",                          # direct messages with my agents, a folder each: DMs/Assistant
    "attachments": "Attachments",          # pictures and files pasted or dropped in Nocha: ![[name.png]]
    "reading": "Reading",                  # the text of links saved to Read later; jobs may not read it
}


def daily_folder(vault):
    """The daily notes' folder when nocha.toml doesn't say: the one set in Obsidian's Daily notes
    plugin, else a Daily/ that already holds daily notes, else Journal/."""
    try:
        set_in = json.loads((vault / ".obsidian" / "daily-notes.json").read_text()).get("folder")
    except (OSError, ValueError, AttributeError):
        set_in = None
    if isinstance(set_in, str):
        set_in = set_in.strip("/")
        if set_in and not any(p in ("", ".", "..") or p.startswith(".") for p in set_in.split("/")):
            return set_in
    if any((vault / "Daily").glob("[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*.md")):
        return "Daily"
    return DEFAULT_FOLDERS["daily"]


# The notes vault: NOTES_DIR (tests, a trial), else nocha.toml's `notes`, else ~/notes.
NOTES = pathlib.Path(os.environ.get("NOTES_DIR") or settings().get("notes") or "~/notes").expanduser().resolve()


def article_folders():
    """Every vault folder that holds Read later's articles: [folders]'s `reading`, and any it was before
    (Nocha notes each one it writes to in state/reading-folders), whose articles are still there."""
    try:
        used = (ROOT / "state" / "reading-folders").read_text().splitlines()
    except OSError:
        used = []
    return sorted({FOLDERS["reading"], *(f.strip() for f in used if f.strip())})


FOLDERS = {**DEFAULT_FOLDERS, "daily": daily_folder(NOTES), **settings().get("folders", {})}
VOICE = {**DEFAULT_VOICE, **settings().get("voice", {})}
# The vault's folders to warn me about when a job with the web gets one (risk; nocha.toml's `private` replaces them): my days,
# their originals (Archive/), people, my DMs, and what jobs without the web posted, which quotes them.
DEFAULT_PRIVATE = ["{daily}", "People", "{dms}", "Archive", "{jobs}"]


def ensure_vault_rules():
    """Gives a notes folder without a .claude/settings.json the default one: a new folder has none, and
    nothing answers in it without it. One that's there is mine; settings.local.json is merged with it."""
    claude = NOTES / ".claude"
    if not NOTES.is_dir() or (claude / "settings.json").exists():
        return
    kept = (f"{FOLDERS['jobs']}/**", "**/Threads/**", "**/.channel", ".claude/**", ".git/**", ".obsidian/**")
    rules = {"allow": ["Read(./**)", "Edit(./**)", f"Bash({BIN / 'note'}:*)", "WebSearch", "WebFetch"],
             "deny": [f"Edit(./{p})" for p in kept]}
    claude.mkdir(exist_ok=True)
    (claude / "settings.json").write_text(json.dumps({"permissions": rules}, indent=2) + "\n")
# What answers my replies in threads (nocha.toml's `reply`): a command with start/stop/running, as
# bin/nocha-reply, the default. A relative path is in this repo; "" means none: Nocha is a plain inbox
# (no bot answers, no DMs, no Schedule).
_reply = settings().get("reply", "bin/nocha-reply")
REPLY = str((CODE / pathlib.Path(_reply).expanduser()).resolve()) if _reply else ""
MANIFEST = "job.toml"
NAME = re.compile(r"[a-z0-9][a-z0-9-]*")
# What a reply in a job's thread may change (bin/bot-reply), when I ask: its own files.
EDITABLE = ("prompt.md", "instructions.md")
# Helper scripts a reply may write for a job that may run commands (shell = true): its runs use them,
# inside their rules. A folder of the job's setup: runs can't change it.
SCRIPTS = "scripts"
# A job's setup: what its runs follow. Never written by a run (lib/claude_run.py keeps it read-only;
# load() refuses a write place that is one); a reply may change only EDITABLE, the schedule and SCRIPTS.
SETUP = (MANIFEST, *EDITABLE, "prepare", "after", SCRIPTS, "scripts.txt", "__pycache__")
# What a job runs on: its prompt, and the scripts around it.
JOB_FILES = ("prompt.md", "prepare", "after")
# A template's files that aren't copied to a job made from it (bin/job-new writes its job.toml).
NOT_COPIED = (MANIFEST, "README.md", "__pycache__")
# In the data folder: every job here has its own files (own_copies).
COPIED_MARK = ".own-copies"


def is_setup(name):
    """Whether this entry of a job's folder is its setup: SETUP, or a module its prepare and after import."""
    return name in SETUP or name.endswith(".py")
# "channel": a channel of its own; "none": not posted.
POSTS = ("channel", "none")
RULE_KEYS = {"web": bool, "agents": bool, "shell": bool, "read": list, "write": list, "commands": list, "calendar": bool}
TOP_KEYS = {"label", "icon", "agent", "paused", "schedule", "post", "template", "rules", "max_minutes", "engine", "model"}
MAX_MINUTES = 20   # a run's default time limit; the unit's TimeoutStartSec=1h is the backstop


class JobError(Exception):
    """What's wrong with a job's files, in a line."""


@dataclasses.dataclass
class Rules:
    web: bool = False
    agents: bool = False
    shell: bool = False
    read: list = dataclasses.field(default_factory=list)
    write: list = dataclasses.field(default_factory=list)
    commands: list = dataclasses.field(default_factory=list)
    calendar: bool = False      # today's events, titles and times, handed to the run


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
    agent: str = "assistant"         # the agent it belongs to (agents/<id>/; DEFAULT_AGENT if not set)
    paused: bool = False             # its times are kept, but it doesn't run on them
    engine: str = "claude"           # what runs it (ENGINES)
    model: str = ""                  # its own, else its agent's, else the default ("": the engine's)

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


# ---- reading ---------------------------------------------------------------------------------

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
        check_limits(job)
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
    post = m.get("post", "channel")
    if post == "general":  # a channel several jobs shared (v0.4.0 to v0.5.2): its own now
        post = "channel"
    if isinstance(post, str) and post in POSTS:
        post = {"kind": post}
    elif isinstance(post, dict) and set(post) == {"thread", "under"} and all(isinstance(v, str) and v for v in post.values()):
        # {daily}: the daily notes' folder (FOLDERS), so a template's job.toml works with any vault.
        post = {"kind": "thread", "channel": "daily" if post["thread"] == "journal" else post["thread"], "under": post["under"].replace("{daily}", FOLDERS["daily"])}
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
    for p in rules.write:
        base, _, sub = p.partition(":")
        if base == "job" and is_setup(sub.strip("/").split("/")[0]):
            raise JobError(f"{where}: `{p}` is the job's own setup: a run can't write it (a reply in its "
                           "thread changes it, when you ask)")
    default, default_model = default_engine()
    engine, own = m.get("engine", default), m.get("model", "")
    if engine not in ENGINES:
        raise JobError(f'{where}: engine is "claude" or "pi"')
    if own and not any_model(own):
        raise JobError(f'{where}: model is a Claude model ("sonnet") or pi\'s "<provider>/<model>", the provider '
                       f'one of {", ".join(PI_PROVIDERS)}')
    model = model_for(engine, own, load_agent(agent).model, default_model)
    if engine == "pi" and not model:
        raise JobError(f'{where}: engine = "pi" needs a model (here, its agent\'s, or Settings → AI)')
    return Job(d.name, d, label, icon, [s.strip() for s in schedule], post, template, rules, max_minutes, agent, paused,
               engine, model)


# ---- agents ------------------------------------------------------------------------------------

AGENT_FILE = "agent.toml"
SOUL_FILE = "soul.md"
LIMITS_FILE = "limits.toml"
# dm: what its DM keeps when its limits have both the web and all the notes, "notes" (if not said) or "web"
# or "both" (lib/access.py; the default agent always has both).
AGENT_KEYS = {"label": str, "icon": str, "about": str, "model": str, "dm": str}
DM_KEEPS = ("", "notes", "web", "both")
# A new agent's limits when it has no limits.toml: the web and the job's own folder; no notes, no
# commands, no helper agents.
DEFAULT_LIMITS = {"web": True, "agents": False, "shell": False, "read": ["job"], "write": ["job"], "commands": []}
# Assistant's, the default agent, when it has none: capable from the start, so any template, gallery
# idea or job of your own fits it. The web, helper agents, all notes to read and write, and Nocha's
# own tools; never any command. Rule 4 still holds for each job: one with the web names its folders.
ASSISTANT_LIMITS = {"web": True, "agents": True, "shell": False, "read": ["job", "notes"],
                    "write": ["job", "notes"], "commands": ["note", "page", "video-search"], "calendar": True}
DEFAULT_AGENT = "assistant"
# The default agent, when agents/assistant/ has no agent.toml: it takes any job given no other.
DEFAULT_AGENT_INFO = {"label": "Assistant", "icon": "🤖", "about": "Takes any job you don't give to another agent."}


@dataclasses.dataclass
class Agent:
    id: str
    dir: pathlib.Path
    label: str
    icon: str
    about: str
    model: str = ""             # its jobs' and DM's model, unless a job has its own
    dm: str = ""                # AGENT_KEYS' dm

    @property
    def default(self):
        return self.id == DEFAULT_AGENT


def agent_exists(agent_id):
    return agent_id == DEFAULT_AGENT or (NAME.fullmatch(agent_id or "") is not None
                                         and (AGENTS / agent_id / AGENT_FILE).is_file())


def load_agent(agent_id):
    """The agent, from agents/<id>/agent.toml; the default agent also without one."""
    if not agent_exists(agent_id):
        raise JobError(f"no agent `{agent_id}`")
    d = AGENTS / agent_id
    f = d / AGENT_FILE
    m = {}
    if f.is_file():
        try:
            m = tomllib.loads(f.read_text())
        except (tomllib.TOMLDecodeError, OSError) as e:
            raise JobError(f"agents/{agent_id}/{AGENT_FILE}: {e}") from None
    where = f"agents/{agent_id}/{AGENT_FILE}"
    if set(m) - set(AGENT_KEYS) or not all(isinstance(m.get(k, ""), t) for k, t in AGENT_KEYS.items()):
        raise JobError(f"{where}: it has label, icon and about (and model and dm), each text")
    if m.get("dm", "") not in DM_KEEPS:
        raise JobError(f"{where}: dm is \"notes\" or \"web\"")
    base = DEFAULT_AGENT_INFO if agent_id == DEFAULT_AGENT else {"label": agent_id, "icon": "🤖", "about": ""}
    return Agent(agent_id, d, m.get("label") or base["label"], m.get("icon") or base["icon"],
                 m.get("about", base["about"]).strip(), m.get("model", ""), m.get("dm", ""))


def all_agents():
    """Every agent, the default first, then by name. One that doesn't read is left out (agent_errors says why)."""
    ids = [DEFAULT_AGENT] + sorted(d.name for d in AGENTS.iterdir()
                                   if d.name != DEFAULT_AGENT and agent_exists(d.name)) if AGENTS.is_dir() else [DEFAULT_AGENT]
    out = []
    for i in ids:
        try:
            out.append(load_agent(i))
        except JobError:
            pass
    return out


def agent_errors():
    """{agent id: why it doesn't read}."""
    errors = {}
    for d in sorted(AGENTS.iterdir()) if AGENTS.is_dir() else []:
        if agent_exists(d.name):
            try:
                load_agent(d.name)
            except JobError as e:
                errors[d.name] = str(e)
    return errors


def agent_of(job):
    """The job's agent; the default one if its own doesn't read any more."""
    try:
        return load_agent(job.agent)
    except JobError:
        return load_agent(DEFAULT_AGENT)


def soul(agent):
    """Who the agent is (agents/<id>/soul.md, comments aside; an older agent's instructions.md), or ''."""
    for name in (SOUL_FILE, "instructions.md"):
        f = agent.dir / name
        try:
            if f.is_file() and not f.is_symlink():
                return re.sub(r"(?s)<!--.*?-->", "", f.read_text()).strip()
        except OSError:
            pass
    return ""


agent_instructions = soul  # its older name


def limits(agent):
    """The most the agent's jobs may do (agents/<id>/limits.toml; none: ASSISTANT_LIMITS for the
    default agent, DEFAULT_LIMITS for any other), as Rules."""
    f = agent.dir / LIMITS_FILE
    where = f"agents/{agent.id}/{LIMITS_FILE}"
    if not f.is_file() or f.is_symlink():
        return Rules(**(ASSISTANT_LIMITS if agent.id == DEFAULT_AGENT else DEFAULT_LIMITS))
    try:
        m = tomllib.loads(f.read_text())
    except (tomllib.TOMLDecodeError, OSError) as e:
        raise JobError(f"{where}: {e}") from None
    return rules_from(m, where, agent.dir)


def rules_from(m, where, d, prefix=""):
    """Rules from a table (job.toml's [rules], limits.toml, or the Agents page's JSON), checked."""
    if not isinstance(m, dict) or set(m) - set(RULE_KEYS):
        raise JobError(f"{where}: it holds only {', '.join(RULE_KEYS)}")
    for k, t in RULE_KEYS.items():
        if k in m and not isinstance(m[k], t) or (t is list and not all(isinstance(x, str) for x in m.get(k, []))):
            raise JobError(f"{where}: {prefix}{k} is {'true or false' if t is bool else 'a list of text'}")
    r = Rules(**m)
    for p in r.read + r.write:
        place_path(d, p)  # raises on a bad place
    return r


def _sub(place):
    base, _, sub = place.partition(":")
    return base, with_folders(sub).strip("/")


def covers(places, place):
    """Whether one of `places` holds `place`: `notes` holds every note, `notes:Study` holds
    `notes:Study/Rust`, `job` holds `job:data`."""
    base, sub = _sub(place)
    for p in places:
        b, s = _sub(p)
        if b == base and (not s or sub == s or sub.startswith(s + "/")):
            return True
    return False


def command_covered(commands, cmd):
    """Whether a command is one the list allows: `cargo` allows `cargo test`."""
    c = " ".join(cmd.split())
    return any(c == l or c.startswith(l + " ") for l in (" ".join(x.split()) for x in commands))


def beyond(rules, lim):
    """What `rules` ask for past the limits `lim`, in plain words ([] if they fit)."""
    out = []
    if rules.web and not lim.web:
        out.append("the web")
    if rules.agents and not lim.agents:
        out.append("helper agents")
    if rules.calendar and not lim.calendar:
        out.append("your calendar")
    if rules.shell and not lim.shell:
        out.append("any command")
    out += [f"reading {place_words(p)}" for p in rules.read if not covers(lim.read + lim.write, p)]
    out += [f"writing {place_words(p)}" for p in rules.write if not covers(lim.write, p)]
    if not lim.shell:
        out += [f"running {c}" for c in rules.commands if not command_covered(lim.commands, c)]
    return out


def private(places):
    """The notes places among `places` that are, hold or are inside a private folder (PRIVATE). All the
    notes (`notes`) isn't listed: web_and_vault is about that."""
    def meets(sub, folder):
        a, b = f"{sub.lower()}/", f"{folder.lower()}/"
        return a.startswith(b) or b.startswith(a)
    return [p for p in places for base, sub in [_sub(p)] if base == "notes" and sub and any(meets(sub, f) for f in PRIVATE)]


def risk(rules):
    """What to think about before giving a job these rules, in a line; "" when nothing. Said, not refused:
    I decide what a job gets, and see this before it's made (access)."""
    if not rules.web:
        return ""
    named = ["all your notes"] if web_and_vault(rules) else list(dict.fromkeys(f"{_sub(p)[1]}/" for p in private(rules.read + rules.write)))
    named += ["your calendar"] if rules.calendar else []
    if not named:
        return ""
    return f"Has the web together with {' and '.join([', '.join(named[:-1])] * (len(named) > 1) + named[-1:])}: a web page could trick it into sending that out"


def web_and_vault(rules):
    """Whether it has the web and reads or writes all the notes."""
    return rules.web and any(_sub(p) == ("notes", "") for p in rules.read + rules.write)


def check_limits(job):
    """Raises JobError when the job asks for more than its agent allows."""
    agent = agent_of(job)
    more = beyond(job.rules, limits(agent))
    if more:
        raise JobError(f"jobs/{job.name}: needs more than {agent.label} allows: {', '.join(more)} (widen "
                       f"{agent.label} on the Agents page, or give the job to another agent)")


def widened(lim, rules):
    """The limits `lim` with what `rules` need added."""
    out = Rules(**dataclasses.asdict(lim))
    out.web, out.agents, out.shell = lim.web or rules.web, lim.agents or rules.agents, lim.shell or rules.shell
    out.calendar = lim.calendar or rules.calendar
    out.read += [p for p in rules.read if not covers(out.read + out.write, p)]
    out.write += [p for p in rules.write if not covers(out.write, p)]
    if not out.shell:
        out.commands += [c for c in rules.commands if not command_covered(out.commands, c)]
    return out


def limits_toml(lim):
    """limits.toml's text for `lim`."""
    lst = lambda xs: "[" + ", ".join(_q(x) for x in xs) + "]"  # noqa: E731
    return ("# The most this agent's jobs may do (lib/jobs.py checks every job against it). Widened only by\n"
            "# you, on the Agents page or by hand; a thread, a draft or a run never changes it.\n"
            f"web = {str(lim.web).lower()}\nagents = {str(lim.agents).lower()}\nshell = {str(lim.shell).lower()}\n"
            f"read = {lst(lim.read)}\nwrite = {lst(lim.write)}\ncommands = {lst(lim.commands)}\n"
            + ("calendar = true\n" if lim.calendar else ""))


def describe_agent(agent):
    try:
        lim = limits(agent)
        lim_d, lim_err = dataclasses.asdict(lim), ""
    except JobError as e:
        lim, lim_d, lim_err = Rules(), None, str(e)
    text = soul(agent)
    return {"id": agent.id, "label": agent.label, "icon": agent.icon, "about": agent.about,
            "model": agent.model, "default": agent.default, "soul": text, "instructions": text,
            "limits": lim_d, "limitsError": lim_err, "limitsAccess": access_of(lim) if lim_d else []}


def templates():
    """The shipped job types: templates/<name>/ with a prompt.md."""
    return sorted(d.name for d in TEMPLATES.iterdir() if (d / "prompt.md").exists()) if TEMPLATES.is_dir() else []


def copy_template(template, job_dir):
    """Copies the template's files the job doesn't have (its prompt, scripts and what they import) into
    its folder: its own from then on. Returns the paths made."""
    made = []
    # What its scripts do beyond its rules is the template's to say only when all of them are the template's.
    own_scripts = any((job_dir / n).exists() for n in ("prepare", "after"))
    for f in sorted((TEMPLATES / template).iterdir()):
        to = job_dir / f.name
        if f.name in NOT_COPIED or not f.is_file() or os.path.lexists(to) or (own_scripts and f.name == "scripts.txt"):
            continue
        # Under another name first: a copy cut short is never taken for the whole file. A link's file, not the link.
        part = to.with_name(f".{f.name}.part")
        shutil.copyfile(f, part)
        part.chmod(0o755 if os.access(f, os.X_OK) else 0o644)
        part.rename(to)
        made.append(to)
    return made


def own_copies():
    """Once per data folder: jobs from when a template's prompt and scripts were shared get their own copies,
    as they are now. Read from job.toml's line, not load(): a job that doesn't load gets them too.
    Returns the paths made (the mark, COPIED_MARK, included), [] when it was done before."""
    mark = ROOT / COPIED_MARK
    if mark.exists():
        return []
    made = []
    for d in sorted(JOBS.iterdir()) if JOBS.is_dir() else []:
        manifest = d / MANIFEST
        m = manifest.is_file() and re.search(r"""(?m)^template\s*=\s*["']([a-z0-9][a-z0-9-]*)["']""", manifest.read_text())
        if not m:
            continue
        if (TEMPLATES / m[1]).is_dir():
            made += copy_template(m[1], d)
        else:
            print(f"jobs/{d.name}: no template `{m[1]}` to copy from", file=sys.stderr)
    mark.write_text("Every job here has its own prompt and scripts (lib/jobs.py, own_copies). Keep this file.\n")
    return [*made, mark]


GALLERY = TEMPLATES / "gallery.toml"
IDEA_KEYS = {"id": str, "title": str, "template": str, "icon": str, "label": str, "line": str, "schedule": list,
             "ask": str, "example": str, "instructions": str}


def gallery():
    """The gallery's ideas (templates/gallery.toml): good first jobs, each a template with its
    instructions and times chosen. Raises JobError on an idea that isn't right, so a mistake shows in
    the tests, not on someone's New job page."""
    import scheduler  # here: scheduler reads jobs
    if not GALLERY.is_file():
        return []
    with GALLERY.open("rb") as f:
        ideas = tomllib.load(f).get("idea", [])
    seen, out = set(), []
    for i in ideas:
        where = f"templates/gallery.toml: idea `{i.get('id', '?')}`"
        if set(i) - set(IDEA_KEYS) or not all(isinstance(i.get(k, t()), t) for k, t in IDEA_KEYS.items()):
            raise JobError(f"{where}: its keys are {', '.join(IDEA_KEYS)}")
        missing = [k for k in ("id", "title", "template", "icon", "label", "line", "schedule", "instructions") if not i.get(k)]
        if missing:
            raise JobError(f"{where}: no {', '.join(missing)}")
        if not NAME.fullmatch(i["id"]) or i["id"] in seen:
            raise JobError(f"{where}: an id is lowercase with dashes, and once")
        if i["template"] not in templates():
            raise JobError(f"{where}: no template `{i['template']}`")
        if ("{answer}" in i["label"] + i["instructions"]) != bool(i.get("ask")):
            raise JobError(f"{where}: `ask` and an {{answer}} in its label or instructions go together")
        try:
            scheduler.check(i["schedule"])
        except scheduler.BadSchedule as e:
            raise JobError(f"{where}: {e}") from None
        seen.add(i["id"])
        out.append({"ask": "", "example": "", **i, "instructions": i["instructions"].strip() + "\n"})
    return out


def from_idea(idea, answer):
    """An idea made someone's: its label and instructions with their answer in."""
    answer = " ".join(answer.split())[:200]
    if idea.get("ask") and not answer:
        raise JobError(f"{idea['ask']}?")
    return {"label": idea["label"].replace("{answer}", answer)[:60],
            "instructions": idea["instructions"].replace("{answer}", answer)}


def instructions(job):
    """The job's own standing instructions (instructions.md, its HTML comments aside), or ''."""
    f = job.dir / "instructions.md"
    text = f.read_text() if f.is_file() else ""
    return re.sub(r"(?s)<!--.*?-->", "", text).strip()


INSTRUCTIONS_NOTE = ("Follow these in every run; where they differ from the rest of this prompt, they win "
                     "(but not over the files you must write, their format, or what you may do).")


def instructions_block(job):
    """What {{INSTRUCTIONS}} becomes in the prompt (bin/claude-job): its agent's standing instructions,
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


def folder_rules(folder):
    """A folder's Claude Code allow and deny lists, merged from .claude/settings.json and settings.local.json."""
    allow, deny = [], []
    for name in ("settings.json", "settings.local.json"):
        f = pathlib.Path(folder) / ".claude" / name
        if f.exists():
            perms = json.loads(f.read_text()).get("permissions", {})
            allow += perms.get("allow", [])
            deny += perms.get("deny", [])
    return allow, deny


# ---- places and rules ------------------------------------------------------------------------

def with_folders(sub):
    """{daily} (and the other [folders] names) in a place: that folder of this vault, so a template's
    job.toml (`notes:{daily}`) works whatever the vault calls it."""
    for k, v in FOLDERS.items():
        sub = sub.replace("{" + k + "}", v)
    return sub


PRIVATE = [with_folders(f).strip("/ ") for f in settings().get("private", DEFAULT_PRIVATE)]


def place_path(d, place):
    """'job' → the job's folder, 'job:data' → its data/, 'notes' → the vault, 'notes:Study' → Study/,
    'notes:{daily}' → the daily notes' folder (nocha.toml [folders])."""
    base, _, sub = place.partition(":")
    root = {"job": pathlib.Path(d), "notes": NOTES}.get(base)
    sub = with_folders(sub).strip("/")
    if root is None or any(s in ("", ".", "..") for s in sub.split("/") if sub):
        raise JobError(f"jobs/{pathlib.Path(d).name}: `{place}` isn't a place (job, job:<folder>, notes, notes:<folder>)")
    return (root / sub) if sub else root


def command_rule(cmd):
    """'video-search' → Bash(<root>/bin/video-search:*); 'cargo test' → Bash(cargo test:*)."""
    first, *args = cmd.split()
    prog = str(BIN / first) if (BIN / first).is_file() else first
    return f"Bash({' '.join([prog, *args])}:*)"


def permissions(job):
    """The job's rules as Claude Code allow and deny lists (absolute paths: //…)."""
    r = job.rules
    allow = []
    if r.web:
        allow += ["WebSearch", "WebFetch"]
    if r.agents:
        allow += ["Agent"]
    if r.read:
        allow += ["Glob", "Grep"]
    allow += [f"Read(/{place_path(job.dir, p)}/**)" for p in r.read]
    # Edit rules cover every tool that writes files.
    allow += [f"Edit(/{place_path(job.dir, p)}/**)" for p in r.write]
    home = home_notes(job)
    if home:
        allow += [r for r in ("Glob", "Grep") if r not in allow] + [f"Read(/{home}/**)", f"Edit(/{home}/**)"]
    allow += ["Bash"] if r.shell else [command_rule(c) for c in r.commands]
    return allow, []


def place_words(place):
    """A place in plain words: 'job' → its own folder, 'notes:Study' → your notes in Study/."""
    base, _, sub = place.partition(":")
    sub = with_folders(sub).strip("/")
    if base == "job":
        return {"": "its own folder", "data": "its results"}.get(sub, f"its folder {sub}/")
    return f"your notes in {sub}/" if sub else "all your notes"


def access(job):
    """What a job may do, in plain words, for the screen that shows it before it's saved (New job):
    [{"text", "wide"}]; wide is access that reaches past the job (docs/what-a-job-can-do.md)."""
    own = [{"text": "Can keep notes of its own, in its channel’s folder", "wide": False}] if job.post["kind"] == "channel" else []
    warn = [{"text": risk(job.rules), "wide": True}] if risk(job.rules) else []
    return access_of(job.rules) + warn + own + [{"text": t, "wide": True} for t in script_access(job)]


def script_access(job):
    """What its prepare and after do beyond its [rules] (they run unconfined): one line each in its
    scripts.txt (copied from its template; # starts a comment). Without one, what lib/prepare.py lets its
    prepare open."""
    if not job.file("prepare") and not job.file("after"):
        return []
    says = job.dir / "scripts.txt"
    if says.is_file():
        return [l.strip() for l in says.read_text().splitlines() if l.strip() and not l.startswith("#")]
    if not job.file("prepare"):
        return []
    return ["Its own script runs first, and can open only the notes it may read" if job.rules.web
            else "Its own script runs first, and may hand it any of your notes"]


def access_of(r):
    """access() for any Rules: a job's, or an agent's limits."""
    out = []
    say = lambda text, wide=False: out.append({"text": text, "wide": wide})  # noqa: E731
    if r.read:
        say("Can read: " + ", ".join(place_words(p) for p in r.read), wide=any(p == "notes" for p in r.read))
    if r.write:
        say("Can write: " + ", ".join(place_words(p) for p in r.write), wide=any(p == "notes" for p in r.write))
    else:
        say("Writes nothing (its reply is what's posted)")
    say("Can search and read the web" if r.web else "No web")
    if r.calendar:
        say("Sees today’s events on your calendar (titles and times)")
    if r.shell:
        say("Can run any command (a command can read any file this account can, and reach the network)", wide=True)
    elif r.commands:
        say("Can run: " + ", ".join(r.commands))
    else:
        say("Runs no commands")
    if r.agents:
        say("Can start helper agents (with the same rules)")
    return out


def real_place(d, place):
    """place_path, refusing one that a link takes somewhere else (`notes:Daily` made a link to the data
    folder by an earlier run): Landlock grants where a path really is, so it would get that instead."""
    path = place_path(d, place)
    root = place_path(d, place.partition(":")[0])
    if path.exists() and path.resolve() != root.resolve() / path.relative_to(root):
        raise JobError(f"jobs/{pathlib.Path(d).name}: `{place}` is a link ({path} → {path.resolve()}): "
                       "a place must be a folder of its own, not a link")
    return path


# Every job that posts to a channel keeps notes of its own, in Notes/ inside that channel's folder: its to
# read and write whatever its rules say, so making a job always gives it somewhere to write. A subfolder,
# because a note directly in a channel's folder is a post there.
HOME_NOTES = "Notes"


def _channel_of(folder):
    """The channel a folder is tagged as (its .channel file), or ''."""
    try:
        m = re.search(r"(?m)^\s*channel\s*:\s*(\S+)\s*$", (folder / ".channel").read_text())
    except (OSError, UnicodeDecodeError):
        return ""
    return m.group(1) if m else ""


def _tagged(channel):
    """The folder tagged as this channel, wherever it was moved to; None if there's none. A run can write a
    tag in the notes it may write, so that another job would keep its notes there: a tag inside a channel's
    folder (its Notes/, say) isn't one, as in Nocha, and two folders with the same tag are refused."""
    found = []
    for here, dirs, files in os.walk(NOTES):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        if ".channel" in files:
            dirs[:] = []
            if _channel_of(pathlib.Path(here)) == channel:
                found.append(pathlib.Path(here))
    if len(found) > 1:
        raise JobError(f"two folders are tagged as the channel {channel}: "
                       f"{' and '.join(str(f.relative_to(NOTES)) for f in found)}. Delete the .channel file in the wrong one")
    return found[0] if found else None


def channel_folder(job):
    """The job's channel folder: the one tagged with it; before its first post, the one Nocha would give
    it (Jobs/<label>, numbered if another has the name)."""
    if found := _tagged(job.name):
        return found
    # As Nocha's safeName (web/src/lib/names.ts).
    label = " ".join(re.sub(r'[\\/:*?"<>|#^\[\]]', " ", job.label).split()).lstrip(".") or job.name
    base = NOTES / FOLDERS["jobs"] / label
    folder, n = base, 2
    while folder.exists():
        folder, n = base.with_name(f"{label} {n}"), n + 1
    return folder


def home_notes(job):
    """The job's own notes folder, or None (it posts to no channel of its own)."""
    return channel_folder(job) / HOME_NOTES if job.post["kind"] == "channel" else None


def make_home_notes(job):
    """Makes it before a run (Landlock only grants what exists), tagging the channel's folder if Nocha
    hasn't yet. Refuses one a link takes elsewhere: the run would be granted wherever that goes."""
    home = home_notes(job)
    if home is None:
        return
    folder = home.parent
    if home.resolve() != NOTES.resolve() / home.relative_to(NOTES):
        raise JobError(f"jobs/{job.name}: its notes folder ({home}) is a link: it must be a folder of its own")
    home.mkdir(parents=True, exist_ok=True)
    if not _channel_of(folder):
        (folder / ".channel").write_text("# This folder is a channel: Nocha shows its notes as posts in a channel.\n"
                                         f"channel: {job.name}\n")


def writable(job):
    """The folders a run may write to (the OS enforces it: claude_run.run, confine)."""
    home = home_notes(job)
    return [real_place(job.dir, p) for p in job.rules.write] + ([home] if home else [])


def readable(job):
    """The places a run may read besides its write places (the OS enforces it: claude_run.run, read)."""
    return [real_place(job.dir, p) for p in job.rules.read]


def programs(job):
    """The programs its `commands` name that aren't the code's own bin/ tools (claude_run.read_places
    lets a run read and run them where they're installed)."""
    return [c.split()[0] for c in job.rules.commands if c.split() and not (BIN / c.split()[0]).is_file()]


def _q(s):
    return json.dumps(s, ensure_ascii=False)


def notes_places(job):
    """The job's write places in the notes vault (notes, notes:Study): where its run can change notes."""
    return [p for p in writable(job) if p.resolve() == NOTES or p.resolve().is_relative_to(NOTES)]


def how_notes_work():
    """lib/how-notes-work.md: links, to-dos, checklists. For every answer and every run
    (daily-review sees no notes itself: its scripts hand it one to rewrite)."""
    return (CODE / "lib" / "how-notes-work.md").read_text()


def work_places(job):
    """The job's own write places inside its folder other than data/ (its results) and the folder as a
    whole: its work space, e.g. study-rust's scratch/ to build examples in. A conversation in its
    thread may use them too (bin/bot-reply); its setup files stay out of reach."""
    d = job.dir.resolve()
    return [p for p in writable(job) if p.resolve() != d and p.resolve() != d / "data" and p.resolve().is_relative_to(d)]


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
    """job.toml's settings without its schedule (bin/bot-reply: a reply may change only that)."""
    m = tomllib.loads(text)
    m.pop("schedule", None)
    return m


def describe(job):
    """The job as JSON-able data (bin/job-config --json, for the shell scripts and Nocha)."""
    allow, deny = permissions(job)
    return {
        "name": job.name, "label": job.label, "icon": job.icon, "channelName": job.channel_name,
        "agent": agent_of(job).id, "paused": job.paused, "schedule": job.schedule, "post": job.post, "template": job.template, "maxMinutes": job.max_minutes,
        "rules": dataclasses.asdict(job.rules),
        "editable": [p.name for p in job.editable()],
        "files": {n: ({"path": str(f)} if (f := job.file(n)) else None) for n in JOB_FILES},
        "instructions": instructions(job),
        # What it may do, in plain words (the Agents page shows it on every job).
        "access": access(job),
        "permissions": {"allow": allow, "deny": deny},
        "writable": [str(p) for p in writable(job)],
    }
