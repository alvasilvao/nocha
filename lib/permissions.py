"""What a job may do: its [rules] checked, turned into tool rules and into the folders the OS lets a run open
(runner.run), compared with its agent's limits, and said in plain words.

Places and command names, never this machine's paths: tool_rules, readable and writable turn them into those here.
What a conversation may reach is in lib/access.py."""
import dataclasses
import datetime as dt
import os
import pathlib
import re

from nocha_home import BIN, daily_id, FOLDERS, JobError, NOTES, toml_text, with_folders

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

    @property
    def outside(self):
        """Whether it reaches past this computer: the web, or a connector. Either brings in other people's text, and
        either can carry my notes out, so both are treated alike (lib/access.py)."""
        return self.web or bool(self.connectors)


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


def _sub(place):
    base, _, sub = place.partition(":")
    return base, _in_notes(sub) if base == "notes" else with_folders(sub).strip("/")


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


def _own(place):
    return place.partition(":")[0] == "job"


def _shared(places, lim):
    """The part of `places` that `lim` holds too: `notes:Study` of `notes`, whichever of the two has it. A job's own
    folder is always its own."""
    out = [p for p in places if _own(p) or covers(lim, p)]
    return out + [p for p in lim if not _own(p) and not covers(out, p) and covers(places, p)]


def within(rules, lim):
    """`rules`, but for what the agent's access `lim` doesn't have: a job has less than its agent, never more."""
    if not rules.shell:
        commands = [c for c in rules.commands if lim.shell or command_covered(lim.commands, c)]
        commands += [] if lim.shell else [c for c in lim.commands if c not in commands and command_covered(rules.commands, c)]
    else:
        commands = list(rules.commands if lim.shell else lim.commands)
    write = _shared(rules.write, lim.write)
    return Rules(web=rules.web and lim.web, agents=rules.agents and lim.agents, shell=rules.shell and lim.shell,
                 read=_shared(rules.read, lim.read + [p for p in lim.write if not covers(lim.read, p)]), write=write, commands=commands,
                 calendar=rules.calendar and lim.calendar, connectors=[c for c in rules.connectors if c in lim.connectors])


def inherited(lim):
    """What a job without [rules] may do: what its agent can. Of its own folder it writes only its results: `job` as a
    whole would let a run leave a module there that its prepare, which isn't confined, then imports."""
    return Rules(**{**dataclasses.asdict(lim), "read": ["job"] + [p for p in lim.read if p != "job"],
                    "write": ["job:data"] + [p for p in lim.write if p not in ("job", "job:data")]})


def all_notes(rules):
    """Whether it reads or writes all the notes."""
    return any(_sub(p) == ("notes", "") for p in rules.read + rules.write)


def beyond(rules, lim):
    """What `rules` ask for past the limits `lim`, in plain words ([] if they fit). A job's own folder never is."""
    out = []
    if rules.web and not lim.web:
        out.append("the web")
    if rules.agents and not lim.agents:
        out.append("helper agents")
    if rules.calendar and not lim.calendar:
        out.append("your calendar")
    out += [f"the connector {c}" for c in rules.connectors if c not in lim.connectors]
    if rules.shell and not lim.shell:
        out.append("any command")
    out += [f"reading {place_words(p)}" for p in rules.read if not _own(p) and not covers(lim.read + lim.write, p)]
    out += [f"writing {place_words(p)}" for p in rules.write if not _own(p) and not covers(lim.write, p)]
    if not lim.shell:
        out += [f"running {c}" for c in rules.commands if not command_covered(lim.commands, c)]
    return out


def connector_words(ids):
    return f"the connector{'s' if len(ids) > 1 else ''} {', '.join(ids)}"


def web_and_vault(rules):
    """Whether it has the web (or a connector) and reads or writes all the notes."""
    return rules.outside and all_notes(rules)


def widened(lim, rules):
    """The limits `lim` with what `rules` need added."""
    out = Rules(**dataclasses.asdict(lim))
    out.web, out.agents, out.shell = lim.web or rules.web, lim.agents or rules.agents, lim.shell or rules.shell
    out.calendar = lim.calendar or rules.calendar
    out.connectors += [c for c in rules.connectors if c not in out.connectors]
    out.read += [p for p in rules.read if not covers(out.read + out.write, p)]
    out.write += [p for p in rules.write if not covers(out.write, p)]
    if not out.shell:
        out.commands += [c for c in rules.commands if not command_covered(out.commands, c)]
    return out


def rules_toml(r):
    """A job.toml's [rules] table."""
    lst = lambda xs: "[" + ", ".join(toml_text(x) for x in xs) + "]"  # noqa: E731
    return (f"[rules]\nweb = {str(r.web).lower()}\nagents = {str(r.agents).lower()}\nshell = {str(r.shell).lower()}\n"
            f"read = {lst(r.read)}\nwrite = {lst(r.write)}\ncommands = {lst(r.commands)}\n"
            + ("calendar = true\n" if r.calendar else "")
            + (f"connectors = {lst(r.connectors)}\n" if r.connectors else ""))


def limits_toml(lim):
    """limits.toml's text for `lim`."""
    lst = lambda xs: "[" + ", ".join(toml_text(x) for x in xs) + "]"  # noqa: E731
    return ("# What this agent can reach, in its DM and in its jobs (a job may have less, never more). Widened only by\n"
            "# you: on the Agents page, by asking Nocha in its DM, or by hand. A thread, a draft or a run never changes it.\n"
            f"web = {str(lim.web).lower()}\nagents = {str(lim.agents).lower()}\nshell = {str(lim.shell).lower()}\n"
            f"read = {lst(lim.read)}\nwrite = {lst(lim.write)}\ncommands = {lst(lim.commands)}\n"
            + ("calendar = true\n" if lim.calendar else "")
            + (f"connectors = {lst(lim.connectors)}\n" if lim.connectors else ""))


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
    allow += [f"Connector({c})" for c in r.connectors]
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


def place_words(place):
    """A place in plain words: 'job' → its own folder, 'notes:Study' → your notes in Study/."""
    base, _, sub = place.partition(":")
    if base == "notes" and sub == "{daily}" and not FOLDERS["daily"]:
        return "today’s note"
    sub = with_folders(sub).strip("/")
    if base == "job":
        return {"": "its own folder", "data": "its results"}.get(sub, f"its folder {sub}/")
    return f"your notes in {sub}/" if sub else "all your notes"


def access(job):
    """What a job may do, in plain words, for the screen that shows it before it's saved (New job):
    [{"text", "wide"}]; wide is access that reaches past the job (docs/what-a-job-can-do.md)."""
    own = [{"text": "Can keep notes of its own, in its channel’s folder", "wide": False}] if job.post["kind"] == "channel" else []
    if job.held:
        own.append({"text": f"Goes without what its agent doesn’t have: {', '.join(job.held)}", "wide": False})
    return access_of(job.rules) + own + [{"text": t, "wide": True} for t in script_access(job)]


def script_access(job):
    """What its prepare and after do beyond its [rules] (they run unconfined): one line each in its
    scripts.txt (copied from its template; # starts a comment). Without one, what lib/prepare.py lets its
    prepare open."""
    if job.gather:
        return ["Its own script runs first, with the web and none of your notes" if job.gather == "web"
                else "Its own script runs first, and can read what the job may, without the web"]
    if not job.file("prepare") and not job.file("after"):
        return []
    says = job.dir / "scripts.txt"
    if says.is_file():
        return [l.strip() for l in says.read_text().splitlines() if l.strip() and not l.startswith("#")]
    if not job.file("prepare"):
        return []
    return ["Its own script runs first, and can open only the notes it may read" if job.rules.outside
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
    if r.connectors:
        say(f"Can use {connector_words(r.connectors)} (what comes from there is other people’s text, and what it sends leaves this computer)")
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


def make_places(d, places):
    """Makes the notes folders among a job's write `places` that aren't there yet: Landlock grants only what
    exists, and a run can't make a folder at the top of the notes. Refuses one a link takes elsewhere, or
    hidden (.git, .obsidian)."""
    for place in places:
        base, sub = _sub(place)
        if base != "notes" or not sub:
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
