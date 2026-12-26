"""Where Nocha's things are, and its settings (nocha.toml): the data folder, the notes and their folders, the AI that
answers. The bottom of lib/: it reads no other module. Everything here is also in jobs (jobs.NOTES), as jobs' own scripts
know it."""
import json
import os
import pathlib
import re
import shlex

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
NAME = re.compile(r"[a-z0-9][a-z0-9-]*")


class JobError(Exception):
    """What's wrong with a job's files, in a line."""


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


def with_folders(sub):
    """{daily} (and the other [folders] names) in a place: that folder of this vault, so a template's
    job.toml (`notes:{daily}`) works whatever the vault calls it."""
    for k, v in FOLDERS.items():
        sub = sub.replace("{" + k + "}", v)
    return sub


def toml_text(s):
    return json.dumps(s, ensure_ascii=False)


def how_notes_work():
    """lib/how-notes-work.md: links, to-dos, checklists. For every answer and every run
    (daily-review sees no notes itself: its scripts hand it one to rewrite)."""
    return (CODE / "lib" / "how-notes-work.md").read_text()
