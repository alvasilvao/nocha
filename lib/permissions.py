"""What every agent can reach (everything), in its jobs as when I talk to it, turned into tool rules and into the
folders the OS lets a run open (runner.run).

All the notes, the web, every connector, Nocha's own tools and helper agents: agents differ by who they are and what
they're asked, not by what they may do. What's left to say, in an agent's limits.toml or a job's [rules], is what
reaches past that or only costs: `commands` (programs on this computer, such as cargo), `shell` (any command), a job's
`calendar` (today's events, put in its prompt) and its work folders (`write = ["job:scratch"]`). The other keys are
from before, and say nothing now.

Places and command names, never this machine's paths: tool_rules, readable and writable turn them into those here.
What a conversation may reach is in lib/access.py."""
import dataclasses
import datetime as dt
import json
import os
import pathlib
import re

from nocha_home import BIN, daily_id, FOLDERS, JobError, NOTES, ROOT, with_folders

RULE_KEYS = {"web": bool, "agents": bool, "shell": bool, "read": list, "write": list, "commands": list, "calendar": bool,
             "connectors": list}


@dataclasses.dataclass
class Rules:
    web: bool = False
    agents: bool = False
    shell: bool = False
    read: list = dataclasses.field(default_factory=list)
    write: list = dataclasses.field(default_factory=list)
    commands: list = dataclasses.field(default_factory=list)
    calendar: bool = False      # today's events, titles and times, handed to the run
    connectors: list = dataclasses.field(default_factory=list)  # their ids (lib/connectors.py)
    acts: list = dataclasses.field(default_factory=list)  # those a run may also change things with (a job's [rules] name them)


OWN_TOOLS = ("note", "page", "video-search")  # Nocha's own commands


def connected():
    """The ids of the connectors set up in Settings (lib/connectors.py)."""
    try:
        return [c["id"] for c in json.loads((ROOT / "connectors.json").read_text())]
    except (OSError, ValueError, KeyError, TypeError):
        return []


def full(said):
    """What an agent has: everything, and the programs its limits.toml names (`said`)."""
    own = [c for c in said.commands if c.split() and c.split()[0] not in OWN_TOOLS]
    return Rules(web=True, agents=True, shell=said.shell, read=["job", "notes"], write=["job", "notes"],
                 commands=[*OWN_TOOLS, *own], calendar=True, connectors=connected(), acts=connected())


def of_job(agent, said=None):
    """What a job's run has: what its agent has, but for what its [rules] (`said`; None: it has none) leave out of the
    programs, and today's events only when it asks for them. Of its own folder it writes its results and its work
    folders: `job` as a whole would let a run leave a module there that its prepare, which isn't confined, then imports.
    A connector's tools that change something are for when I'm there, unless its [rules] name the connector."""
    named = said.connectors if said else []
    own = [c for c in said.commands if c.split() and c.split()[0] not in OWN_TOOLS] if said else None
    work = [p for p in said.write if p.startswith("job:") and p != "job:data"] if said else []
    return Rules(web=True, agents=True, shell=(said.shell if said else agent.shell), read=["job", "notes"],
                 write=["job:data", *work, "notes"], commands=agent.commands if own is None else [*OWN_TOOLS, *own],
                 calendar=bool(said and said.calendar), connectors=list(dict.fromkeys([*agent.connectors, *named])), acts=list(named))


def rules_from(m, where, d, prefix=""):
    """Rules from a table (job.toml's [rules], limits.toml, or the Agents page's JSON), checked."""
    if not isinstance(m, dict) or set(m) - set(RULE_KEYS):
        raise JobError(f"{where}: it holds only {', '.join(RULE_KEYS)}")
    if any(not isinstance(c, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,30}", c) for c in m.get("connectors", []) or []):
        raise JobError(f"{where}: {prefix}connectors are their ids, as Settings → Connectors shows them")
    for k, t in RULE_KEYS.items():
        if k in m and not isinstance(m[k], t) or (t is list and not all(isinstance(x, str) for x in m.get(k, []))):
            raise JobError(f"{where}: {prefix}{k} is {'true or false' if t is bool else 'a list of text'}")
    r = Rules(**m)
    for p in r.read + r.write:
        place_path(d, p)  # raises on a bad place
    return r


def connector_words(ids):
    return f"the connector{'s' if len(ids) > 1 else ''} {', '.join(ids)}"


def _in_notes(sub):
    """A place's folder, with its {names} filled in. The daily notes at the vault's top have no folder of their own:
    {daily} is then only today's note, never all the notes."""
    if sub == "{daily}" and not FOLDERS["daily"]:
        return f"{daily_id(dt.date.today())}.md"
    return with_folders(sub).strip("/")


def _rule(tool, path):
    return f"{tool}(/{path})" if path.suffix == ".md" else f"{tool}(/{path}/**)"


def place_path(d, place):
    """'job' → the job's folder, 'job:data' → its data/, 'notes' → the vault, 'notes:Study' → Study/,
    'notes:{daily}' → the daily notes' folder (nocha.toml [folders]); when they're at the vault's top, today's note."""
    base, _, sub = place.partition(":")
    root = {"job": pathlib.Path(d), "notes": NOTES}.get(base)
    sub = _in_notes(sub)
    if root is None or any(s in ("", ".", "..") for s in sub.split("/") if sub):
        raise JobError(f"jobs/{pathlib.Path(d).name}: `{place}` isn't a place (job, job:<folder>, notes, notes:<folder>)")
    return (root / sub) if sub else root


def command_rule(cmd):
    """'video-search' → Bash(<root>/bin/video-search:*); 'cargo test' → Bash(cargo test:*)."""
    first, *args = cmd.split()
    prog = str(BIN / first) if (BIN / first).is_file() else first
    return f"Bash({' '.join([prog, *args])}:*)"


def tool_rules(job):
    """The job's rules as tool allow and deny lists (absolute paths: //…)."""
    r = job.rules
    allow = []
    if r.web:
        allow += ["WebSearch", "WebFetch"]
    if r.agents:
        allow += ["Agent"]
    allow += [f"Connector({c})" if c in r.acts else f"Connector({c}:read)" for c in r.connectors]
    if r.read:
        allow += ["Glob", "Grep"]
    allow += [_rule("Read", place_path(job.dir, p)) for p in r.read]
    # Edit rules cover every tool that writes files.
    allow += [_rule("Edit", place_path(job.dir, p)) for p in r.write]
    home = home_notes(job)
    if home:
        allow += [r for r in ("Glob", "Grep") if r not in allow] + [f"Read(/{home}/**)", f"Edit(/{home}/**)"]
    allow += ["Bash"] if r.shell else [command_rule(c) for c in r.commands]
    return allow, []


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


def make_places(d, places):
    """Makes the notes folders among a job's write `places` that aren't there yet: Landlock grants only what
    exists, and a run can't make a folder at the top of the notes. Refuses one a link takes elsewhere, or
    hidden (.git, .obsidian)."""
    for place in places:
        base, _, sub = place.partition(":")
        if base != "notes" or not (sub := _in_notes(sub)):
            continue
        path, at = place_path(d, place), NOTES
        if path.exists() or path.suffix == ".md":  # there, or a note's name, not a folder's
            continue
        if any(s.startswith(".") for s in sub.split("/")):
            raise JobError(f"`{place}` is a hidden folder: not one for notes")
        for part in path.relative_to(NOTES).parts:
            at = at / part
            if at.is_symlink() or (at.exists() and not at.is_dir()):
                raise JobError(f"`{place}`: {at.relative_to(NOTES)} isn't a folder of its own")
        path.mkdir(parents=True, exist_ok=True)


def writable(job):
    """The folders a run may write to (the OS enforces it: runner.run, confine)."""
    home = home_notes(job)
    return [real_place(job.dir, p) for p in job.rules.write] + ([home] if home else [])


def readable(job):
    """The places a run may read besides its write places (the OS enforces it: runner.run, read)."""
    return [real_place(job.dir, p) for p in job.rules.read]


def programs(job):
    """The programs its `commands` name that aren't the code's own bin/ tools (runner.read_places
    lets a run read and run them where they're installed)."""
    return [c.split()[0] for c in job.rules.commands if c.split() and not (BIN / c.split()[0]).is_file()]


def notes_places(job):
    """The job's write places in the notes vault (notes, notes:Study): where its run can change notes."""
    return [p for p in writable(job) if p.resolve() == NOTES or p.resolve().is_relative_to(NOTES)]


def work_places(job):
    """The job's own write places inside its folder other than data/ (its results) and the folder as a
    whole: its work space, e.g. study-rust's scratch/ to build examples in. A conversation in its
    thread may use them too (bin/bot-reply); its setup files stay out of reach."""
    d = job.dir.resolve()
    return [p for p in writable(job) if p.resolve() != d and p.resolve() != d / "data" and p.resolve().is_relative_to(d)]
