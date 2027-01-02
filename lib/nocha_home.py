"""Where Nocha's things are, and its settings (nocha.toml): the data folder, the notes and their folders, the AI that
answers. The bottom of lib/: it reads no other module but daily.py (what a daily note is called). Everything here is also in jobs (jobs.NOTES), as jobs' own scripts
know it."""
import datetime as dt
import json
import os
import pathlib
import re
import shlex
import subprocess
import time
import zoneinfo

import daily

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
INSTRUCTIONS = ROOT / "instructions.md"  # mine for the notes (Settings → Instructions); not there: Nocha's default
# Nocha's keys: a Docker volume's file, not the space's (compose.yml); without one (tests, a trial), the data folder's .env.
KEYS = pathlib.Path(os.environ["NOCHA_SECRETS"]) / "keys.env" if os.environ.get("NOCHA_SECRETS") else ROOT / ".env"
BIN = CODE / "bin"
TEMPLATES = CODE / "templates"


def is_time_zone(name):
    try:
        return isinstance(name, str) and bool(name) and bool(zoneinfo.ZoneInfo(name))
    except (ValueError, OSError, zoneinfo.ZoneInfoNotFoundError):
        return False


def use_time_zone():
    """This process, and what it starts, in nocha.toml's `timezone` (Settings → Profile); none there: as it was
    started (TZ in .env). A run of a job fixed to a time zone is in that one (bin/job-run sets it). Whether that changed it: what runs for long asks again (bin/nocha-scheduler)."""
    name = os.environ.get("NOCHA_JOB_TIMEZONE") or settings().get("timezone")
    if not name or name == os.environ.get("TZ"):
        return False
    os.environ["TZ"] = name
    time.tzset()
    return True


def time_zone():
    """The one Nocha is in now, by its name."""
    return settings().get("timezone") or os.environ.get("TZ") or "UTC"


def settings():
    """nocha.toml, the data folder's settings ({} if there's none): `notes`, the vault's folder,
    `timezone`, the time zone it all happens in (use_time_zone),
    `hosts`, the names Nocha answers to besides this machine (e.g. its tailnet name),
    `private`, the folders to warn about with the web (PRIVATE),
    `reply`, the command that answers replies in threads (REPLY), `[folders]`, the vault's
    folders Nocha and the templates use (FOLDERS), `[conversations]`, what threads and DMs may change
    (conversation_rules), and `[voice]`, Nocha's voice capture (VOICE)."""
    try:
        with open(SETTINGS, "rb") as f:
            s = tomllib.load(f)
    except FileNotFoundError:
        return {}
    except (tomllib.TOMLDecodeError, OSError) as e:
        raise SystemExit(f"{SETTINGS}: {e}")
    if "notes" in s and not isinstance(s["notes"], str):
        raise SystemExit(f"{SETTINGS}: notes is a folder, e.g. \"~/notes\"")
    if "timezone" in s and not is_time_zone(s["timezone"]):
        raise SystemExit(f"{SETTINGS}: timezone is a time zone's name, e.g. \"America/Santiago\"")
    if "hosts" in s and not (isinstance(s["hosts"], list) and all(isinstance(h, str) and h and "," not in h for h in s["hosts"])):
        raise SystemExit(f"{SETTINGS}: hosts is a list of names, e.g. [\"me.tailnet.ts.net\"]")
    if "reply" in s and not isinstance(s["reply"], str):
        raise SystemExit(f"{SETTINGS}: reply is a command, e.g. \"bin/nocha-reply\" (\"\" for none)")
    folders = s.get("folders", {})
    if not isinstance(folders, dict) or set(folders) - {*DEFAULT_FOLDERS, "daily_format"}:
        raise SystemExit(f"{SETTINGS}: [folders] has {', '.join(DEFAULT_FOLDERS)}, daily_format")
    for key, f in folders.items():
        if key == "daily_format":
            if not isinstance(f, str) or daily.problem(f):
                raise SystemExit(f"{SETTINGS}: folders.daily_format is a daily note's name with its day, month and year, e.g. \"DD-MM-YYYY\" or \"YYYY/MM/YYYY-MM-DD\"")
            continue
        if key == "daily" and f == "":  # the vault's top
            continue
        parts = f.split("/") if isinstance(f, str) else []
        if not parts or any(p in ("", ".", "..") or p.startswith(".") for p in parts):
            raise SystemExit(f"{SETTINGS}: folders.{key} is a folder in the vault, e.g. \"{DEFAULT_FOLDERS[key]}\"")
    # The agents' DM folders can't be in the Journal's: a channel's folder doesn't hold another channel's.
    vault = pathlib.Path(os.environ.get("NOTES_DIR") or s.get("notes") or "~/notes").expanduser().resolve()
    every = {**DEFAULT_FOLDERS, **folders, "daily": daily_setup(vault, folders)["folder"]}
    if every["daily"] and (every["dms"] + "/").lower().startswith(every["daily"].lower() + "/"):
        raise SystemExit(f"{SETTINGS}: folders.dms can't be in folders.daily ({every['daily']}): that's a channel's folder")
    private = s.get("private", [])
    if not isinstance(private, list) or not all(isinstance(f, str) and f.strip("/ ") and ".." not in f for f in private):
        raise SystemExit(f"{SETTINGS}: private is a list of folders in the vault, e.g. [\"{{daily}}\", \"People\"]")
    talk = s.get("conversations", {})
    if not isinstance(talk, dict) or set(talk) - set(DEFAULT_CONVERSATIONS):
        raise SystemExit(f"{SETTINGS}: [conversations] has {', '.join(DEFAULT_CONVERSATIONS)}")
    only = talk.get("read_only", [])
    if not isinstance(only, list) or not all(isinstance(f, str) and f.strip("/ ") and ".." not in f and "*" not in f for f in only):
        raise SystemExit(f"{SETTINGS}: conversations.read_only is a list of folders in the vault, e.g. [\"{{jobs}}\", \"Archive\"]")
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
    if not isinstance(voice.get("provider", ""), str):
        raise SystemExit(f"{SETTINGS}: voice.provider is who turns speech into text, e.g. \"openai\" (Settings → Voice)")
    langs = voice.get("languages", ["English"])
    if not isinstance(langs, list) or not langs or not all(isinstance(w, str) and w.strip() for w in langs):
        raise SystemExit(f"{SETTINGS}: voice.languages is a list of languages, e.g. [\"English\", \"Spanish\"]")
    return s


# Only read old engine keys for compatibility.
ENGINES = ("claude", "pi")
PI_PROVIDERS = {"openai-codex": "ChatGPT", "github-copilot": "GitHub Copilot", "kimi-coding": "Kimi Code", "xai": "Grok",
                "opencode-go": "OpenCode Go", "zai": "Z.AI", "openai": "OpenAI", "anthropic": "Claude",
                "openrouter": "OpenRouter", "local": "your own server"}  # local: lib/local_model.py


def env_value(name):
    """A setting kept with Nocha's keys (KEYS) as it is now ("" if it isn't there): one saved on the page counts at once."""
    try:
        for line in KEYS.read_text().splitlines():
            key, _, value = line.strip().removeprefix("export ").partition("=")
            if key.strip() == name:
                return "".join(shlex.split(value)[:1])
    except (OSError, ValueError):
        pass
    return ""


def default_model():
    """An empty model keeps notes available while setup or migration is pending."""
    s = settings()
    model = s.get("model", "")
    return model if s.get("engine", "pi") == "pi" and pi_model(model) else ""


def instructions_files(folder):
    """A folder's instructions, those that are there: its AGENTS.md and, for the notes, what Settings → Instructions
    keeps (INSTRUCTIONS)."""
    folder = pathlib.Path(folder).resolve()
    return [f for f in (folder / "AGENTS.md", *([INSTRUCTIONS] if folder == NOTES else [])) if f.is_file()]


def pi_model(model):
    provider, _, name = model.partition("/") if isinstance(model, str) else ("", "", "")
    return provider in PI_PROVIDERS and bool(name)


def claude_model(model):
    """A name Claude Code takes: an alias (sonnet, opus) or a full id, never pi's provider/model."""
    return isinstance(model, str) and re.fullmatch(r"[a-z][\w.\[\]-]*", model) is not None


def any_model(model):
    return claude_model(model) or pi_model(model)


def provider_of(model):
    return model.partition("/")[0] if pi_model(model) else ""


def models_from(value, where):
    """The `model` of a job.toml or agent.toml: one name, or a list with one for each provider it was
    chosen for (["opus", "openai/x"]). As a tuple."""
    names = [value] if isinstance(value, str) else value
    if not isinstance(names, list) or not all(isinstance(m, str) for m in names):
        raise JobError(f'{where}: model is a name ("sonnet", or pi\'s "<provider>/<model>"), or a list of them')
    return tuple(m for m in names if m)


def in_use():
    return provider_of(default_model())


def model_that_counts(models, using):
    """Of the models chosen for a job or an agent, the one for the provider in use; else one on a server of
    your own, which stays: chosen so its notes don't leave, it never gives way to a provider by itself.
    "" if neither."""
    return next((m for m in models if using and provider_of(m) == using), "") or next((m for m in models if provider_of(m) == "local"), "")


def with_model(models, new, using):
    """The models with `new` chosen, the other providers' kept (the last is the last chosen); new "": the
    default while on `using`, so the one that counted goes."""
    models = tuple(m for m in models if pi_model(m))
    if new and new == model_that_counts(models, using):
        return tuple(models)
    gone = (provider_of(new),) if new else (using, "local")
    return (*(m for m in models if provider_of(m) not in gone), *([new] if new else []))


def models_toml(models):
    """models_from's opposite: the TOML text, or None for no models."""
    return json.dumps(models[0] if len(models) == 1 else list(models), ensure_ascii=False) if models else None


def runs_on(engine, own, agents):
    """Resolve a Pi model. Empty means the item needs an explicit choice."""
    if engine == "claude":
        return ""
    default = default_model()
    using = provider_of(default)
    for pinned, choices in ((True, own), (False, agents)):
        if not choices:
            continue
        valid = [m for m in choices if pi_model(m)]
        if not valid:
            if pinned and not engine and model_that_counts(agents, using).startswith("local/"):
                return model_that_counts(agents, using)
            return ""  # a legacy alias cannot authorize sending work to a new provider
        if engine == "pi" and (pinned or not default):
            return next((m for m in valid if provider_of(m) == using), valid[0])
        selected = model_that_counts(valid, using)
        if selected:
            return selected
    return default


# What conversations about the notes may not change (nocha.toml's [conversations]; these are the defaults), and what
# they never may: the threads' notes and a channel's tag are Nocha's, the rest other tools' settings.
DEFAULT_CONVERSATIONS = {"read_only": ["{jobs}"]}
KEPT = ("**/Threads/**", "**/.channel", ".claude/**", ".git/**", ".obsidian/**")
# Voice capture in Nocha (nocha.toml's [voice]; these are the defaults).
DEFAULT_VOICE = {
    "task_words": ["task"],          # a capture starting with one is a to-do ("Task: call the bank")
    "price_per_hour": 0.18,          # what transcription costs (USD an hour), for the usage on /settings
    "keywords": "Voice/Keywords",    # a note whose lines help spell names right ("" for none)
    "languages": ["English"],        # the languages you speak in, for speech to text
    "provider": "",                  # who turns speech into text, or "device" (Settings → Voice; "": whoever has a key)
}
# The vault's folders with a meaning (nocha.toml's [folders]; these are the defaults). Nocha reads
# them through bin/nocha-config folders. Set one before it holds notes, or move the folder with it.
DEFAULT_FOLDERS = {
    "daily": "Journal",                    # a note a day: the Journal (or what daily_setup finds; "": the vault's top)
    "daily_template": "Templates/Daily",   # a new daily note starts from this note, if it's there
    "jobs": "Jobs",                        # a job's channel gets its folder here: Jobs/<label>
    "dms": "DMs",                          # direct messages with my agents, a folder each: DMs/Nocha
    "attachments": "Attachments",          # pictures and files pasted or dropped in Nocha: ![[name.png]]
    "reading": "Reading",                  # the text of links saved to Read later; jobs may not read it
}


def obsidian_file(vault, *path):
    """One of Obsidian's settings files ({} if it isn't there, or isn't one)."""
    try:
        found = json.loads(vault.joinpath(".obsidian", *path).read_text())
    except (OSError, ValueError):
        return {}
    return found if isinstance(found, (dict, list)) else {}


def obsidian_daily(vault):
    """(folder, format, template, whose) as set in Obsidian: in the Periodic Notes plugin when its daily notes are on
    ("periodic"), else in its own Daily notes ("obsidian"). None if it's in neither. A folder of "" is the vault's top."""
    whose, found = "obsidian", None
    if "periodic-notes" in obsidian_file(vault, "community-plugins.json"):
        theirs = obsidian_file(vault, "plugins", "periodic-notes", "data.json")
        sets = theirs.get("calendarSets") if isinstance(theirs, dict) else None  # its version 1
        if isinstance(sets, list) and sets:
            sets = [c for c in sets if isinstance(c, dict)]
            now = next((c for c in sets if c.get("id") == theirs.get("activeCalendarSet")), sets[0] if sets else {})
            found = now.get("day")
            if isinstance(found, dict):
                found = {**found, "template": found.get("templatePath")}
        elif isinstance(theirs, dict):
            found = theirs.get("daily")
        if isinstance(found, dict) and found.get("enabled"):
            whose = "periodic"
        else:
            found = None
    if found is None:
        found = obsidian_file(vault, "daily-notes.json")
        if not found and not (vault / ".obsidian" / "daily-notes.json").is_file():
            return None
    if not isinstance(found, dict):
        return None
    said = {k: v.strip() for k, v in found.items() if isinstance(v, str)}
    folder = said.get("folder", "").strip("/ ")
    if folder and not in_vault(folder):
        return None
    return folder, said.get("format", "").strip("/ ") or daily.ISO, in_vault(said.get("template", "").removesuffix(".md")), whose


def in_vault(path):
    """A folder or note Obsidian's settings name, without its slashes; None if it's empty or not in the vault."""
    path = (path or "").strip("/")
    return path if path and not any(p in ("", ".", "..") or p.startswith(".") for p in path.split("/")) else None


def within(folder, name):
    """A note or folder in this folder; "" is the vault's top."""
    return f"{folder}/{name}" if folder else name


def days_in(vault, folder, fmt):
    """[(day, path in the folder, no .md)] of every daily note in this folder. At the vault's top only as the format has
    them: a day's name in another folder there is someone else's (a job's post)."""
    base = vault / folder
    found = base.rglob("*.md") if folder else (f for deep in sorted({0, fmt.count("/")}) for f in base.glob("*/" * deep + "*.md"))
    rels = sorted(f.relative_to(base).as_posix()[:-3] for f in found)
    return [(day, rel) for rel in rels if (day := daily.day_in(rel, fmt, bool(folder)))]


def notes_named(vault, but, most=50_000):
    """The notes to look for daily ones among: not in `but` (first-level folders), a channel's, nor hidden ones."""
    out = []
    for here, dirs, files in os.walk(vault):
        at = pathlib.Path(here).relative_to(vault).as_posix()
        at = "" if at == "." else at
        if at and ".channel" in files:
            dirs[:] = []
            continue
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "Threads" and within(at, d) not in but)
        out += [within(at, f[:-3]) for f in sorted(files) if f.endswith(".md") and not f.startswith(".")]
        if len(out) > most:
            break
    return out


def daily_setup(vault, folders):
    """Where daily notes are and what they're called: {"folder", "format", "template", "refused", "from"}. nocha.toml's
    [folders] (`folders`) wins ("toml"); then Obsidian's settings ("periodic", "obsidian"); then the notes themselves
    ("notes"); else Journal/2026-12-15 ("default"). `refused`: Obsidian's format, when Nocha can't use it."""
    # What this process was started by found: a confined run can't see all the notes, and mustn't find other ones.
    key = [str(vault), folders]
    try:
        said = json.loads(os.environ.get("NOCHA_DAILY", ""))
        if said["for"] == key:
            return said["daily"]
    except (ValueError, KeyError, TypeError):
        pass
    theirs = obsidian_daily(vault)
    # No folder set there, but daily notes in Daily/ or Journal/ and none at the top: Nocha has kept them so till now.
    old = next((f for f in ("Daily", DEFAULT_FOLDERS["daily"]) if any(d for d, _ in days_in(vault, f, daily.ISO))), None)
    if theirs and not theirs[0] and old and not days_in(vault, "", theirs[1] if not daily.problem(theirs[1]) else daily.ISO):
        theirs = (old, *theirs[1:])
    if "daily" in folders and (not theirs or folders["daily"] != theirs[0]):
        theirs = None  # Obsidian's are about another folder
    where = None
    if theirs:
        folder, fmt, template, where = theirs
    elif "daily" in folders:
        folder, fmt, template = folders["daily"], daily.ISO, None
    elif old:
        found = daily.found_in([rel for _, rel in days_in(vault, old, daily.ISO)])
        folder, fmt, template, where = old, found[1] if found and not found[0] else daily.ISO, None, "notes"
    else:
        named = {**DEFAULT_FOLDERS, **folders}
        found = daily.found_in(notes_named(vault, {named[k] for k in ("jobs", "dms", "attachments", "reading")} | {"Archive", "Templates", "Study"}))
        (folder, fmt), template, where = found or (DEFAULT_FOLDERS["daily"], daily.ISO), None, "notes" if found else "default"
    refused = "daily_format" not in folders and daily.problem(fmt)
    out = {"folder": folder, "format": folders.get("daily_format") or (daily.ISO if refused else fmt),
           "template": folders.get("daily_template") or template or DEFAULT_FOLDERS["daily_template"],
           "refused": fmt if refused else None,
           "from": "toml" if {"daily", "daily_format"} & set(folders) else where}
    os.environ["NOCHA_DAILY"] = json.dumps({"for": key, "daily": out})
    return out


use_time_zone()

# The notes vault: NOTES_DIR (tests, a trial), else nocha.toml's `notes`, else ~/notes.
# For a space the container mount is authoritative. A stale setting must never
# redirect the notes explorer or an all-notes grant into application data.
NOTES = pathlib.Path(os.environ.get("NOTES_DIR") or settings().get("notes") or "~/notes").expanduser().resolve()
if os.environ.get("NOCHA_SPACE_ID") and ROOT == pathlib.Path("/data") and NOTES != pathlib.Path("/notes"):
    raise ValueError("A space must use /notes as its notes root")


def article_folders():
    """Every vault folder that holds Read later's articles: [folders]'s `reading`, and any it was before
    (Nocha notes each one it writes to in state/reading-folders), whose articles are still there."""
    try:
        used = (ROOT / "state" / "reading-folders").read_text().splitlines()
    except OSError:
        used = []
    return sorted({FOLDERS["reading"], *(f.strip() for f in used if f.strip())})


_folders = settings().get("folders", {})
# Where daily notes are and how they're named (moment.js's formats: daily.py). DAILY_REFUSED: Obsidian's format, if Nocha
# can't name them so. FOLDERS["daily"] is "" when they're at the vault's top (within).
DAILY_SETUP = daily_setup(NOTES, _folders)
DAILY_FORMAT, DAILY_REFUSED = DAILY_SETUP["format"], DAILY_SETUP["refused"]
FOLDERS = {**DEFAULT_FOLDERS, **{k: v for k, v in _folders.items() if k != "daily_format"},
           "daily": DAILY_SETUP["folder"], "daily_template": DAILY_SETUP["template"]}


def in_daily(name):
    """A path in the daily notes' folder."""
    return within(FOLDERS["daily"], name)


def daily_files():
    """{day: file} of every daily note, oldest first. Of a day's two, the one named as they are now, else the nearest the top."""
    found = {}
    for day, rel in days_in(NOTES, FOLDERS["daily"], DAILY_FORMAT):
        found.setdefault(day, []).append(rel)
    pick = lambda day, rels: min(rels, key=lambda r: (r != daily.format_date(day, DAILY_FORMAT), r.count("/"), r))  # noqa: E731
    return {day: NOTES / f"{in_daily(pick(day, rels))}.md" for day, rels in sorted(found.items())}


def daily_id(day):
    """A day's note: 'Journal/2026-12-15'. Named another way, or in another folder in there, if only that one is there
    (web/src/server/periodic.server.ts dailyId does the same)."""
    name = in_daily(daily.format_date(day, DAILY_FORMAT))
    if not (NOTES / f"{name}.md").exists() and (there := daily_files().get(day)):
        return there.relative_to(NOTES).as_posix()[:-3]
    return name


def daily_file(day):
    return NOTES / f"{daily_id(day)}.md"


def daily_original(day):
    """Where the daily review keeps a day's note as it was: Archive/Journal/2026-12-15 (original)."""
    return NOTES / "Archive" / f"{daily_id(day)} (original).md"


VOICE = {**DEFAULT_VOICE, **settings().get("voice", {})}


# What answers my replies in threads (nocha.toml's `reply`): a command with start/stop/running, as
# bin/nocha-reply, the default. A relative path is in this repo; "" means none: Nocha is a plain inbox
# (no bot answers, no DMs, no Schedule).
_reply = settings().get("reply", "bin/nocha-reply")
REPLY = str((CODE / pathlib.Path(_reply).expanduser()).resolve()) if _reply else ""
NAME = re.compile(r"[a-z0-9][a-z0-9-]*")


class JobError(Exception):
    """What's wrong with a job's files, in a line."""


def conversation_rules():
    """The allow and deny lists of every conversation about the notes (a thread, a DM): it may read and change them,
    add to them with bin/note and use the web, but not change nocha.toml's [conversations] `read_only` folders,
    the threads' notes, which Nocha writes, or other tools' settings (KEPT)."""
    only = [with_folders(f).strip("/") for f in {**DEFAULT_CONVERSATIONS, **settings().get("conversations", {})}["read_only"]]
    return (["Read(./**)", "Edit(./**)", f"Bash({BIN / 'note'}:*)", "WebSearch", "WebFetch"],
            [f"Edit(./{p})" for p in (*(f"{f}/**" if f else "**" for f in only), *KEPT)])


def with_folders(sub):
    """{daily} (and the other [folders] names) in a place: that folder of this vault, so a template's
    job.toml (`notes:{daily}`) works whatever the vault calls it."""
    if not FOLDERS["daily"]:  # {daily}/x is x at the vault's top
        sub = sub.replace("{daily}/", "")
    for k, v in FOLDERS.items():
        sub = sub.replace("{" + k + "}", v)
    return sub.replace("{daily_format}", DAILY_FORMAT)


def git(*args):
    """git in the data folder, which holds the jobs (NOCHA_HOME, its own repo): what's changed there is committed
    there. Not a repository: the change stays, not committed."""
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, timeout=60)


def toml_text(s):
    return json.dumps(s, ensure_ascii=False)


def how_notes_work():
    """lib/how-notes-work.md: links, to-dos, checklists. For every answer and every run
    (daily-review sees no notes itself: its scripts hand it one to rewrite)."""
    example = daily.format_date(dt.date(2026, 12, 20), DAILY_FORMAT)
    return (CODE / "lib" / "how-notes-work.md").read_text().replace("{daily_example}", in_daily(example))


def default_instructions():
    """lib/default-instructions.md with this vault's folder names: where things go in the notes and what an
    answer may change, for a vault without an AGENTS.md. Settings → Instructions shows it."""
    return with_folders((CODE / "lib" / "default-instructions.md").read_text())


# Nocha's Help page as text, for answers to read (written by web/tests/help-text.test.tsx).
HELP = CODE / "lib" / "help.md"


def how_nocha_works():
    """lib/how-nocha-works.md, with this vault's folder names: the app itself. For every answer, not a scheduled run."""
    return with_folders((CODE / "lib" / "how-nocha-works.md").read_text()).replace("{help}", str(HELP))
