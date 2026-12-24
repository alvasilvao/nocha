"""Running Claude headless and following its progress: shared by bin/job-session (a job's run)
and bin/bot-reply (an answer in a Nocha thread)."""
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import threading
import time

import jobs

CLAUDE = os.environ.get("CLAUDE_BIN", str(pathlib.Path.home() / ".local/bin/claude"))


def step(tool, inp):
    """One short progress line for a Claude tool call, or None to skip it. Shown live in Nocha
    (a thread's answer, a job's run), so: what it's doing, in a few words."""
    if tool == "WebSearch":
        return f"🔎 {inp.get('query', '')}"
    if tool == "WebFetch":
        url = inp.get("url", "")
        m = re.match(r"https?://(?:www\.)?([^/?#]+)([^?#]*)", url)
        return f"🌐 {m.group(1)}{m.group(2)[:40] if m.group(2) not in ('', '/') else ''}" if m else f"🌐 {url}"
    if tool == "Bash":
        cmd = (inp.get("command") or "").strip().split("\n")[0]
        if "video-search --check" in cmd:
            return "✅ checking links"
        if "video-search" in cmd:
            return "▶  searching videos"
        if re.search(r"/bin/note\b", cmd):
            if "--today" in cmd or "--day" in cmd:
                return "📝 adding to the daily note"
            m = re.search(r"/bin/note\s+(?:--\S+\s+(?:\"[^\"]*\"|\S+)\s+)*[\"']?([^\"'-][^\"']*)", cmd)
            return f"📝 adding to {m.group(1).strip()}" if m else "📝 adding to a note"
        # Reading files with the shell (cat, grep, ls…, often after a cd): say so, not the command.
        words = set(re.findall(r"(?:^|[;&|]\s*)(\w+)", cmd))
        if words and words <= {"cd", "cat", "grep", "rg", "ls", "find", "head", "tail", "wc", "sed", "echo"}:
            return "🔍 searching notes" if words & {"grep", "rg", "find"} else "📖 reading notes"
        return f"$ {cmd}"
    if tool in ("Write", "Edit", "MultiEdit"):
        return f"💾 {pathlib.Path(inp.get('file_path', '')).stem}"
    if tool == "Read":
        return f"📖 {pathlib.Path(inp.get('file_path', '')).stem}"
    if tool == "Grep":
        return f"🔍 {inp.get('pattern', '')}"
    if tool == "Glob":
        return f"🔍 {inp.get('pattern', '')}"
    if tool == "Agent":
        return f"🤖 {inp.get('description', 'helper')}"
    return None



WRITE_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit")
WEB_TOOLS = ("WebSearch", "WebFetch")


def folder_rules(folder):
    """A folder's allow and deny lists, merged from .claude/settings.json and settings.local.json,
    with Nocha's own tools where they are here (own_tool)."""
    allow, deny = jobs.folder_rules(folder)
    return [own_tool(r) for r in allow], deny


def own_tool(rule):
    """A rule for one of Nocha's own tools by another copy's path, e.g. the vault's
    Bash(/home/me/nocha/bin/note:*) (written for my own sessions on this computer) in Docker, where
    it's /app/bin/note: the tool where it is here. Other rules as they are."""
    m = re.fullmatch(r"Bash\((/\S*/bin/([\w.-]+))((?:\s.*?)?)(:\*)?\)", rule, re.S)
    if not m or not (jobs.BIN / m.group(2)).is_file():
        return rule
    return f"Bash({jobs.BIN / m.group(2)}{m.group(3)}{m.group(4) or ''})"


def dm_places(limit, own=()):
    """Where a DM with an agent may write in the vault: its limits' notes places (`notes`, `notes:Study`;
    `job` places are its jobs' own) and its own DM folder. The vault's deny rules still hold there, and
    a place inside a folder they keep from edits (Study/ in mine) is left out."""
    keep = [k.resolve() for k in vault_places(jobs.NOTES)[1]]
    places = [jobs.place_path(jobs.NOTES, p) for p in limit.write if p.partition(":")[0] == "notes"]
    out = []
    for p in map(pathlib.Path, [*places, *own]):
        if not any(p.resolve().is_relative_to(k) for k in keep) and p not in out:
            out.append(p)
    return out


def thread_places(job):
    """An answer in a job's thread: (what it may write in the vault, what's read-only inside that, what it
    may read of it). The whole vault by its own rules, but not for a job with the web: its conversation holds
    what pages said, and one could tell it to send the notes out. So it reads only the notes its job may, and
    writes only its job's places that the vault's rules don't keep from conversations."""
    write, keep = vault_places(jobs.NOTES)
    if not job.rules.web:
        return write, keep, [pathlib.Path(jobs.NOTES)]
    jobs.make_home_notes(job)  # Landlock grants only what exists; refuses one that's a link
    vault, own = pathlib.Path(jobs.NOTES).resolve(), jobs.notes_places(job)
    read = own + [p for p in jobs.readable(job) if p.resolve().is_relative_to(vault) and p not in own]
    keep = [k.resolve() for k in keep]
    write = [p for p in own if not any(p.resolve().is_relative_to(k) for k in keep)]
    return write, [k for k in keep if any(k.is_relative_to(p.resolve()) for p in write)], read


def _bash_inner(rule):
    """Bash(/x/bin/note --day:*) → ['note', '--day'] (the program by its name); None if not a Bash rule.
    A bare Bash: [] (any command)."""
    if rule == "Bash":
        return []
    m = re.fullmatch(r"Bash\((.*?)(?::\*)?\)", rule, re.S)
    if not m:
        return None
    words = m.group(1).split()
    return [os.path.basename(words[0]), *words[1:]] if words else []


def dm_commands(allow, limit):
    """The commands a DM may run: the vault's, within the agent's limits (`note --day` of the vault's
    `note`). Its limits' shell: the vault's as they are."""
    vault = [r for r in allow if _bash_inner(r) is not None]
    if limit.shell:
        return vault
    out = []
    for c in limit.commands:
        mine = _bash_inner(jobs.command_rule(c))
        if any(mine[:len(v)] == v for v in map(_bash_inner, vault)):
            out.append(jobs.command_rule(c))
    return out


def vault_places(vault):
    """What a conversation may write in the vault, for confined(): the vault, and the folders its own
    deny rules keep from edits (Edit(./Jobs/**) → Jobs/), which stay read-only. A glob rule
    (./**/.channel) has no folder: Claude's rules still refuse it."""
    vault = pathlib.Path(vault).resolve()
    keep = []
    for rule in folder_rules(vault)[1]:
        m = re.fullmatch(r"(?:Edit|Write)\(\./([^*]+?)/?\*\*\)", rule.strip())
        if m:
            keep.append(vault / m.group(1))
    return [vault], keep


# What a run may never change in a write place: what's there is run later outside any confinement.
# In any folder: git's hooks and config (by notes-commit, and by you on your computer), Obsidian's
# plugins, Claude Code's settings and hooks (your own sessions there). In a job's folder (write =
# ["job"]): its settings, prompt and scripts (prepare and after run unconfined). A reply changes the
# ones it may as places of their own (bin/bot-reply), which this doesn't touch.
PROTECTED = (".git", ".obsidian", ".claude", ".pi", "AGENTS.md", "CLAUDE.md")
JOB_SETUP = jobs.SETUP


def protected(places):
    """What run()'s keep adds for these write places (see PROTECTED). The vault's .claude is made if
    it isn't there, so a run can't make one either (Landlock can only keep what exists)."""
    out = []
    for place in places:
        place = pathlib.Path(place)
        if not place.is_dir():
            continue
        if place.resolve() == pathlib.Path(jobs.NOTES).resolve():
            (place / ".claude").mkdir(exist_ok=True)
        out += [place / n for n in PROTECTED]
        if (place / jobs.MANIFEST).is_file():
            out += [place / n for n in JOB_SETUP]
    return out


def nested_config(places):
    """Every PROTECTED entry inside the vault's folders among `places`, not the vault's own (Landlock
    keeps those: protected)."""
    vault = pathlib.Path(jobs.NOTES).resolve()
    found = set()
    for place in places:
        place = pathlib.Path(place).resolve()
        if not place.is_dir() or not place.is_relative_to(vault):
            continue
        for here, dirs, files in os.walk(place):
            if pathlib.Path(here) != vault:
                found.update(pathlib.Path(here) / n for n in (*dirs, *files) if n in PROTECTED)
            dirs[:] = [d for d in dirs if d not in PROTECTED]
    return found


def set_aside(places, before):
    """After a run: moves the PROTECTED entries it made in the vault's folders (those not in `before`)
    to the data folder's state/set-aside/. Landlock can't refuse a new name in a folder it grants, and a
    .git there runs its config's commands at the next `git status` in that folder. Never fails the run."""
    for p in sorted(nested_config(places) - before):
        try:
            # First out of the way under a name nothing follows (at once), then out of the vault.
            aside = p.with_name(f".set-aside-{p.name.lstrip('.')}-{time.time_ns()}")
            p.rename(aside)
            print(f"set aside {p}: a run may not make one", flush=True)
            (jobs.STATE / "set-aside").mkdir(parents=True, exist_ok=True)
            shutil.move(aside, jobs.STATE / "set-aside" / aside.name.lstrip("."))
        except (OSError, shutil.Error) as e:
            print(f"couldn't move {p} away ({e})", file=sys.stderr, flush=True)


def anchored(rule, folder):
    """A rule written for a run in folder (Edit(./Daily/**)), for a run elsewhere: its ./ path made
    absolute (Edit(//home/me/notes/Daily/**)). Rules without a ./ path (WebSearch, Bash(/bin/x:*))
    stay as they are."""
    m = re.fullmatch(r"(\w+)\(\./(.*)\)", rule, re.S)
    return f"{m.group(1)}(/{pathlib.Path(folder).resolve()}/{m.group(2)})" if m else rule


def strict_args(job_dir, writable=None, vault=None, also=(), limit=None, own=()):
    """Flags for a job that may do only what its own rules say: dontAsk (refuse everything else
    instead of falling back to the default mode in ~/.claude/settings.json), no MCP servers, and the
    allow and deny lists, merged from .claude/settings.json and settings.local.json and passed with
    --settings. Passed, not left in the folder: Claude Code ignores a folder's own permissions until
    that folder has been trusted interactively, and the job folders never are. Deny rules matter as
    much as allow ones: a broad allow (Edit(./**)) is only safe with its exceptions.

    writable (a list of files; bin/bot-reply, for an answer in a job's thread): the job's own write
    rules are dropped (an answer doesn't touch data/, the job's output) and only these files may be
    written in the job.
    vault (a folder; bin/bot-reply, for an answer in a job's thread): the notes vault's own rules are
    added, anchored to it. A conversation with me follows the vault's rules, whichever job it's on;
    a scheduled run follows only its job's. The web, though, as the job says: a job with web = false
    has no web in its threads either, whatever the vault allows. And one with the web gets only what the
    vault refuses, not what it allows: it keeps to the job's own notes (thread_places).
    also (files; bin/bot-reply, for a DM with an agent): files outside the folder it may also read and
    write, on top of its own rules (the agent's jobs' editable files).
    limit (an agent's limits, Rules; bin/bot-reply, for a DM): the vault's rules narrowed to them. It
    reads as the vault allows, writes only in dm_places (its limits' notes places and `own`, its DM
    folder; the vault's deny rules still hold), and has the web and the vault's commands only as far
    as its limits go."""
    job = None
    if (pathlib.Path(job_dir) / jobs.MANIFEST).is_file():  # a job: rules from its job.toml
        job = jobs.load(pathlib.Path(job_dir))
        allow, deny = jobs.permissions(job)
    else:  # the vault (Claude in Nocha, bin/bot-reply): its own .claude/settings.json
        allow, deny = folder_rules(job_dir)
    if limit is not None:
        tool = lambda r: r.split("(", 1)[0]  # noqa: E731
        commands = dm_commands(allow, limit)
        allow = [r for r in allow if tool(r) not in (*WRITE_TOOLS, "Bash") and (limit.web or tool(r) not in WEB_TOOLS)]
        allow += [f"Edit(/{p.resolve()}/**)" for p in dm_places(limit, own)] + commands
    if writable is not None:
        allow = [r for r in allow if r.split("(", 1)[0] not in WRITE_TOOLS]
        # //path: an absolute path in a permission rule. Edit rules cover every tool that writes files.
        # A folder (a job's work place, scratch/): everything in it.
        allow += [f"Edit(/{pathlib.Path(p).resolve()}{'/**' if pathlib.Path(p).is_dir() else ''})" for p in writable]
    if vault is not None:
        v_allow, v_deny = folder_rules(vault)
        if job is not None:
            v_allow = [] if job.rules.web else [r for r in v_allow if r.split("(", 1)[0] not in WEB_TOOLS]
        allow += [anchored(r, vault) for r in v_allow]
        deny += [anchored(r, vault) for r in v_deny]
    for p in also:
        p = pathlib.Path(p).resolve()
        allow += [f"Read(/{p})", f"Edit(/{p})"]
    # Read later's articles are strangers' text, which could tell an agent what to do: no run reads them.
    deny += [f"Read(/{pathlib.Path(jobs.NOTES).resolve() / f}/**)" for f in jobs.article_folders()]
    return ["--permission-mode", "dontAsk", "--strict-mcp-config",
            "--settings", json.dumps({"permissions": {"allow": allow, "deny": deny}})]


KEEP_DAYS = 30  # transcripts (logs/*.jsonl) older than this are deleted when the next run starts


def prune_transcripts(folder, days=KEEP_DAYS):
    """Deletes Claude transcripts (*.jsonl) in folder older than `days`. Never fails a run."""
    cutoff = time.time() - days * 86400
    for p in pathlib.Path(folder).glob("*.jsonl"):
        try:
            if p.stat().st_mtime < cutoff:
                p.unlink()
        except OSError:
            pass


class ConfineError(Exception):
    """A run that must be confined can't be (no Landlock here: lib/landlock.py)."""


def claude_dir():
    """Claude's own folder: CLAUDE_CONFIG_DIR, else ~/.claude."""
    return pathlib.Path(os.environ.get("CLAUDE_CONFIG_DIR") or pathlib.Path.home() / ".claude")


def project_dir(cwd):
    """Claude's folder for a working folder's sessions: <Claude's folder>/projects/<the path, every / and . as ->."""
    return claude_dir() / "projects" / re.sub(r"[^A-Za-z0-9]", "-", str(pathlib.Path(cwd).resolve()))


# What a run may write in Claude's folder where nothing else protects it (a native install, see
# landlocked): its session, Claude's working state, the sign-in. Everything else there (settings,
# CLAUDE.md, plugins, skills, agents, commands, hooks, other projects' sessions and memory) is
# read-only to it: else a shell command in a run could add a hook or instructions that later
# sessions, my own interactive ones included, follow unconfined (docs/what-a-job-can-do.md).
CLAUDE_RUNTIME_DIRS = ("session-env", "shell-snapshots", "todos", "statsig", "telemetry", "debug", "file-history",
                       "paste-cache", "cache", "backups", "sessions", "ide", "feedback")
CLAUDE_RUNTIME_FILES = (".credentials.json", "history.jsonl", "stats-cache.json", ".last-cleanup", ".claude.json")


def docker_layout(base):
    """Whether Claude's folder is as docker/Dockerfile makes it: projects/ a link, root's."""
    links = base / "projects"
    return links.is_symlink() and links.lstat().st_uid == 0


def claude_places(cwd):
    """What a run in `cwd` may write of Claude's folder, made first where they're folders (the run
    itself couldn't make them).

    In Docker (docker/Dockerfile) the folder is the run's, whole: its config entries are root's (the
    folder is like /tmp, so a run can't replace them) and projects/ is a link, root's, to a folder
    outside it; Landlock goes by where a path really is, so of projects/ only the run's own folder is
    writable. Elsewhere only the runtime entries and its own project folder are, one by one: nothing
    new directly in Claude's folder (Landlock can't grant less than a folder and all inside it)."""
    base = claude_dir()
    own = project_dir(cwd)
    own.mkdir(parents=True, exist_ok=True)
    if docker_layout(base):
        return [base, own]
    places = [own]
    for d in CLAUDE_RUNTIME_DIRS:
        try:
            (base / d).mkdir(exist_ok=True)
            places.append(base / d)
        except OSError:
            pass
    return places + [base / f for f in CLAUDE_RUNTIME_FILES if (base / f).exists()]


# The most memory a run may use, all its processes together (NOCHA_RUN_MEMORY, MB): over it, it's stopped.
MEMORY_MAX = int(os.environ.get("NOCHA_RUN_MEMORY", "3072")) * 1024 * 1024

# What every confined run may read: the system's own folders (programs, libraries, certificates, time
# zones, /proc and /sys for the programs themselves; other processes' /proc entries stay out of reach,
# Landlock's ptrace rule). Not the home folder, the data folder (.env, Nocha's database, other jobs)
# or the notes, but for the places a run is given (read_places).
SYSTEM_READ = ("/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/etc", "/opt", "/proc", "/sys",
               "/run/systemd/resolve")
# Extra places every run may read (a tool installed somewhere else): NOCHA_RUN_READ, separated by ':'.
EXTRA_READ = [p for p in os.environ.get("NOCHA_RUN_READ", "").split(":") if p]

# What's never passed to a run: the data folder's .env (push keys, the voice key) and anything named
# like a secret. A run has no use for them, and a page it read could ask it to send them somewhere.
SECRET_NAME = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)(_|$)", re.I)


# Ways to the user's session a run has no use for: its agents (ssh, gpg, the keyring) and the user bus.
SESSION_NAMES = ("SSH_AUTH_SOCK", "SSH_AGENT_PID", "GPG_AGENT_INFO", "DBUS_SESSION_BUS_ADDRESS",
                 "GNOME_KEYRING_CONTROL", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY")


def user_runtime():
    """This account's runtime folder (/run/user/<uid>), when there is one: a desktop or systemd
    session, with the user bus, agents' sockets and the keyring in it. Landlock doesn't stop a
    connection to a socket there, so a run with a shell could start an unconfined process through
    the user's systemd (docs/what-a-job-can-do.md). None in Docker."""
    d = pathlib.Path(f"/run/user/{os.getuid()}")
    return d if d.is_dir() else None


def allows_shell(args):
    """Whether the rules passed with --settings let it run any command (a bare "Bash")."""
    try:
        allow = json.loads(args[args.index("--settings") + 1])["permissions"]["allow"]
    except (ValueError, IndexError, KeyError, TypeError):
        return False
    return "Bash" in allow


def allowed_commands(args):
    """The Bash rules passed with --settings ("Bash" for any command, Bash(/x/bin/note:*) for one)."""
    try:
        allow = json.loads(args[args.index("--settings") + 1])["permissions"]["allow"]
    except (ValueError, IndexError, KeyError, TypeError):
        return []
    return [r for r in allow if r == "Bash" or r.startswith("Bash(")]


def outside_commands(args):
    """The commands the rules passed with --settings let it run that aren't the code's own bin/ tools
    ("Bash" for any command). Without Landlock's network rules (Linux 6.7) such a command could reach
    Nocha on 127.0.0.1, which lets this computer in as you."""
    try:
        allow = json.loads(args[args.index("--settings") + 1])["permissions"]["allow"]
    except (ValueError, IndexError, KeyError, TypeError):
        return []
    own = f"Bash({jobs.BIN}/"
    return [r for r in allow if (r == "Bash" or r.startswith("Bash(")) and not r.startswith(own)]


def run_env(base=None):
    """The environment a run starts with: this one, without secrets (SECRET_NAME, and every name
    the data folder's .env sets) or ways into the user's session (SESSION_NAMES)."""
    env = dict(os.environ if base is None else base)
    names = set()
    try:
        for line in (jobs.ROOT / ".env").read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                names.add(line.split("=", 1)[0].removeprefix("export ").strip())
    except OSError:
        pass
    for k in list(env):
        if k in names or k in SESSION_NAMES or SECRET_NAME.search(k):
            del env[k]
    return env


def program_places(names):
    """Where the programs `names` (on PATH, or paths) are installed, to read and run them: the folder
    of the program's real file and, when that's a bin/, the lib/ next to it (Node in
    ~/.nvm/versions/node/vX, its global packages). Never the home folder or / itself (then only the
    program's file)."""
    home = pathlib.Path.home().resolve()
    out = []
    for n in names:
        found = shutil.which(n) if n and "/" not in n else n
        if not found or not os.path.exists(found):
            continue
        real = pathlib.Path(os.path.realpath(found))
        d = real.parent
        out.append(real if d in (home, pathlib.Path("/"), home.parent) else d)
        if d.name == "bin" and (d.parent / "lib").is_dir() and d.parent != home:
            out.append(d.parent / "lib")
    return out


def claude_read_places(cwd):
    """What a run may read of Claude's folder: all of it in Docker (projects/ leads outside it, so not
    other jobs' sessions), else all of it but other projects' sessions and memory (mine, of my own
    interactive sessions, among them)."""
    base = claude_dir()
    if docker_layout(base) or not base.is_dir():
        return [base]
    return [base / n for n in sorted(os.listdir(base)) if n != "projects"] + [project_dir(cwd)]


def read_places(cwd, places=(), programs=(), pi=None):
    """Everything a confined run may read: SYSTEM_READ, its working folder and `places`, the code's
    bin/, lib/ and templates/, nocha.toml, Claude's folder (claude_read_places), git's settings, and where
    Claude, Node, Python, git and `programs` are installed."""
    home = pathlib.Path.home()
    if pi is not None:  # pi's folder instead of Claude's: neither reads the other's sign-in
        own, engine = [pi.folder(), pi.sessions(cwd)], pi.program
    else:
        own, engine = [home / ".claude.json", *claude_read_places(cwd)], CLAUDE
    return [*SYSTEM_READ, cwd, *places, *(jobs.CODE / d for d in ("bin", "lib", "templates")), jobs.SETTINGS,
            home / ".gitconfig", home / ".config" / "git", *own,
            *program_places([engine, "node", sys.executable, "python3", "git", *programs]), *EXTRA_READ]


def landlocked(cmd, cwd, env, writable, keep=(), read=None, port=None, own=None):
    """cmd confined with Landlock (lib/landlock.py): it, and whatever it runs, writes only to
    `writable`, what it needs of Claude's folder (claude_places), /dev (null, tty) and a temp folder
    of its own (TMPDIR); reads only `read` and those (None: anywhere); and connects only to `port`,
    its proxy (lib/netproxy.py; None: anywhere). `keep`: folders inside those that stay read-only
    (only first-level ones: Landlock can't carve them, so new files directly in such a place are
    refused; see landlock.py).
    Returns (the command, the temp folder to delete after)."""
    import tempfile

    tmp = tempfile.mkdtemp(prefix="claude-run-")
    os.chmod(tmp, 0o700)
    env["TMPDIR"] = tmp
    rw = [*(claude_places(cwd) if own is None else own), "/dev", tmp, *[p for p in writable if pathlib.Path(p).exists()]]
    args = [shutil.which("python3") or "python3", str(jobs.CODE / "lib" / "landlock.py"),
            "--write", *map(str, rw)]
    kept = [str(p) for p in keep if pathlib.Path(p).exists()]
    if kept:
        args += ["--keep", *kept]
    if read is not None:
        args += ["--read", *[str(p) for p in read if os.path.exists(p)]]
    if port is not None:
        args += ["--connect", str(port)]
    return [*args, "--", *cmd], tmp


def subreaper(on):
    """While on, what a run leaves behind (its parent gone) becomes this process's child, not init's: so
    everything the run started stays below this process, whatever session it moves to (setsid)."""
    import ctypes

    try:
        ctypes.CDLL(None).prctl(36, int(on), 0, 0, 0)  # PR_SET_CHILD_SUBREAPER
    except (OSError, AttributeError):
        pass


def descendants(but=()):
    """{pid: (parent, state, resident memory in bytes)} of every process below this one, but for the
    children in `but` (there before the run) and what's below them."""
    page, below = os.sysconf("SC_PAGE_SIZE"), {}
    for d in os.listdir("/proc"):
        if not d.isdigit():
            continue
        try:
            with open(f"/proc/{d}/stat") as f:
                fields = f.read().rsplit(")", 1)[1].split()
        except OSError:
            continue
        # After the name: state, ppid, … rss is the 24th field of the whole line (22nd here).
        below.setdefault(int(fields[1]), []).append((int(d), fields[0], int(fields[21]) * page))
    out, look = {}, [os.getpid()]
    while look:
        parent = look.pop()
        for pid, state, rss in below.get(parent, ()):
            if pid not in but and pid not in out:
                out[pid] = (parent, state, rss)
                look.append(pid)
    return out


class Started:
    """Everything a run starts, found by its parents (subreaper, descendants). Made before the run does."""

    def __init__(self):
        self.before = set(descendants())
        self.root = None  # the run's first process: its Popen reaps it
        # One kill at a time (its time, its memory and its end each may), and none once it's over: what's
        # below this process then is the next run's. Reentrant: a signal's handler may come in the middle.
        self.lock, self.over = threading.RLock(), False
        subreaper(True)

    def alive(self):
        return {pid: rss for pid, (_, state, rss) in descendants(self.before).items() if state not in "ZX"}

    def send(self, sig, pids=None):
        for pid in self.alive() if pids is None else pids:
            try:
                os.kill(pid, sig)
            except (ProcessLookupError, PermissionError):
                pass

    def kill(self, within=5):
        """Kills it all: held still first, so none starts another meanwhile."""
        with self.lock:
            if not self.over:
                self._kill(within)

    def _kill(self, within):
        import signal

        until, held = time.monotonic() + within, set()
        while (new := set(self.alive()) - held) and time.monotonic() < until:
            self.send(signal.SIGSTOP, new)
            held |= new
        while (left := self.alive()) and time.monotonic() < until:
            self.send(signal.SIGKILL, left)
            time.sleep(0.02)
        me = os.getpid()
        for pid, (parent, state, _) in descendants(self.before).items():
            if parent == me and state == "Z" and pid != self.root:
                try:
                    os.waitpid(pid, os.WNOHANG)
                except ChildProcessError:
                    pass

    def end(self):
        with self.lock:
            self.kill()
            self.over = True
            subreaper(False)


def forward_signals(started, last=lambda: None):
    """From now on SIGTERM and SIGINT go to the run too (Started), then to what handled them before.
    With nothing to handle them, this process ends there: `last` is called first, once the run is
    gone (2 s, then killed). Returns what puts the old handlers back. Only in the main thread (signals are handled there)."""
    import signal
    import threading as _t

    if _t.current_thread() is not _t.main_thread():
        return lambda: None
    old = {}

    def handler(signum, frame):
        started.send(signum)
        prev = old.get(signum)
        if callable(prev):
            prev(signum, frame)
        elif prev != signal.SIG_IGN:
            until = time.monotonic() + 2
            while started.alive() and time.monotonic() < until:
                time.sleep(0.05)
            started.kill()
            last()
            signal.signal(signum, signal.SIG_DFL)
            os.kill(os.getpid(), signum)

    for sig in (signal.SIGTERM, signal.SIGINT):
        old[sig] = signal.signal(sig, handler)

    def restore():
        for sig, h in old.items():
            signal.signal(sig, h)

    return restore


def run(args, cwd, transcript, on_step=None, timeout=None, confine=None, keep=(), read=None, web=True, pi=None):
    """Run `claude <args> --output-format stream-json --verbose` in cwd, writing every line to
    transcript. on_step(text) gets a progress line per tool call. Stopped, with everything it
    started, after `timeout` seconds (even if it prints nothing meanwhile) or when it uses more than
    MEMORY_MAX. Returns (session id, succeeded, the final result text).
    confine (a list of folders and files): the run may write only there (and Claude's own folder),
    whatever it runs: see landlocked(). None: not confined (an old job, not converted yet).
    read (places): with confine, what it may read besides the system's and Claude's (read_places);
    None: anywhere. pi (lib/pi_run.py's Pi): run pi instead of Claude, with what `args` would give Claude
    (its rules, instructions, session to resume). web: with confine, whether it may reach the web, or only Claude's own service
    (lib/netproxy.py). A run never gets Nocha's secrets in its environment (run_env)."""
    prune_transcripts(pathlib.Path(transcript).parent)
    args, prompt = list(args), None
    if len(args) > 1 and args[0] == "-p":
        # The prompt goes in on stdin: no limit on its length, and it's not in `ps`.
        prompt, args = args[1], ["-p", *args[2:]]
    env, tmp, proxy = run_env(), None, None
    if pi is None:
        cmd = [CLAUDE, *args, "--output-format", "stream-json", "--verbose"]
    else:
        if confine is None:
            raise ConfineError("a pi run is always confined")
        cmd, extra = pi.command(args, cwd)
        env.update(extra)
        prune_transcripts(pi.sessions(cwd))
    if confine is not None:
        import landlock
        import netproxy

        if landlock.abi() < 1:
            raise ConfineError("this run must be confined (it writes only where its rules say), and that needs "
                               "Landlock (Linux 5.13 or later)")
        if not landlock.holds(jobs.ROOT):
            raise ConfineError(landlock.REFUSED)
        if allows_shell(args) and user_runtime() and os.environ.get("NOCHA_NATIVE_SHELL") != "1":
            raise ConfineError(f"this job may run any command (shell = true), and on this machine a command could get "
                               f"out of its confinement through {user_runtime()} (your user's systemd and agents). "
                               "Run Nocha in Docker, give the job `commands` instead, or, if you accept it, set "
                               "NOCHA_NATIVE_SHELL=1 (docs/what-a-job-can-do.md)")
        if landlock.abi() < 4 and outside_commands(args):
            raise ConfineError("this job may run commands (shell or `commands`), and on Linux older than 6.7 nothing "
                               "keeps a command from reaching Nocha itself, which would let it act as you. Use a newer "
                               "kernel (uname -r), or give the job no commands (docs/what-a-job-can-do.md)")
        proxy = netproxy.Proxy(web, service=pi.hosts() if pi else netproxy.CLAUDE_HOSTS)
        port = proxy.start()
        env.update(proxy.env(port))
        for k in ("NO_PROXY", "no_proxy"):
            env.pop(k, None)
        keep = [*keep, *protected(confine)]
        cmd, tmp = landlocked(cmd, cwd, env, confine, keep,
                              read=None if read is None else read_places(cwd, read, pi=pi), port=port,
                              own=None if pi is None else [pi.folder(), pi.sessions(cwd)])

    had = nested_config(confine or ())
    why = []  # why it was stopped, if it was

    def stop(reason):
        why.append(reason)
        started.kill()  # and what it started

    def watch(done):
        while not done.wait(5):
            if sum(started.alive().values()) > MEMORY_MAX:
                stop(f"it used more than {MEMORY_MAX // 2**20} MB of memory")
                return
            if proc.poll() is not None:  # it ended: what it left running, its output still open, goes too
                started.kill()
                return

    sid, ok, result = None, False, ""
    done, started = threading.Event(), Started()
    try:
        with open(transcript, "w") as raw, subprocess.Popen(
            cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            stdin=subprocess.PIPE if prompt is not None else subprocess.DEVNULL, start_new_session=True,
        ) as proc:
            # A SIGTERM or SIGINT for whoever runs this (Stop in a thread, a reply's time, docker stop,
            # bin/run-record passing one on) reaches Claude too, in its session of its own; then
            # what was there before runs (bot-reply's on_term, or the default: the end).
            started.root = proc.pid
            restore = forward_signals(started, lambda: set_aside(confine or (), had))
            if prompt is not None:
                proc.stdin.write(prompt)
                proc.stdin.close()
            timer = threading.Timer(timeout, stop, [f"it ran longer than {int(timeout)} s"]) if timeout else None
            if timer:
                timer.daemon = True
                timer.start()
            threading.Thread(target=watch, args=(done,), daemon=True).start()
            for line in proc.stdout:
                raw.write(line)
                try:
                    ev = json.loads(line)
                except ValueError:
                    continue
                if pi is not None:
                    if ev.get("type") == "session":
                        sid = ev.get("id")
                    for text in pi.steps(ev):
                        if on_step:
                            on_step(text)
                    if (end := pi.end(ev)) is not None:
                        ok, result = end
                    continue
                sid = ev.get("session_id") or sid
                if ev.get("type") == "assistant":
                    for c in ev["message"].get("content", []):
                        if c.get("type") == "tool_use" and (text := step(c["name"], c.get("input", {}))):
                            if on_step:
                                on_step(text)
                elif ev.get("type") == "result":
                    ok = ev.get("subtype") == "success" and not ev.get("is_error")
                    result = ev.get("result") or ""
            if timer:
                timer.cancel()
            if why:
                raw.write(json.dumps({"type": "nocha", "stopped": why[0]}) + "\n")
            if proxy and proxy.refused:
                raw.write(json.dumps({"type": "nocha", "refused": proxy.refused}) + "\n")
    finally:
        done.set()
        started.end()  # before what it left is looked at (set_aside)
        if proxy:
            proxy.close()
        if "restore" in locals():
            restore()
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
        set_aside(confine or (), had)
        clean_leftovers(sid)
    if why:
        return sid, False, result or f"Stopped: {why[0]}."
    return sid, ok and proc.returncode == 0, result


# What a session leaves in Claude's folder that nothing reads again: copies of files before an edit
# (file-history), its environment, to-do lists, debug logs, shell snapshots and pastes. Every run shares
# the one folder (a decision), so a later run could read them: they go when the run ends. Not its
# transcript (projects/), which a thread reply resumes; and prompt caching is Anthropic's, not here.
LEFTOVER_DIRS = ("file-history", "session-env", "todos", "debug", "shell-snapshots", "paste-cache")
LEFTOVER_MAX_AGE = 6 * 3600  # older than any run: whatever a run that died left behind


def clean_leftovers(sid=None, base=None, now=None):
    """Removes session `sid`'s leftovers, and any untouched for LEFTOVER_MAX_AGE (another session's
    still running are newer). Returns how many entries went."""
    base = pathlib.Path(base) if base else claude_dir()
    now = time.time() if now is None else now
    gone = 0
    for d in LEFTOVER_DIRS:
        folder = base / d
        try:
            entries = list(folder.iterdir())
        except OSError:
            continue
        for e in entries:
            try:
                mine = bool(sid) and is_session_id(sid) and e.name.startswith(sid)
                old = now - e.lstat().st_mtime > LEFTOVER_MAX_AGE
                if not (mine or old):
                    continue
                if e.is_dir() and not e.is_symlink():
                    shutil.rmtree(e)
                else:
                    e.unlink()
                gone += 1
            except OSError:
                pass
    return gone


UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def is_session_id(sid):
    """A Claude session id is a UUID: anything else (a glob, a flag) is refused."""
    return isinstance(sid, str) and UUID.fullmatch(sid) is not None


def session_exists(sid, cwd):
    """Whether Claude still has this conversation (it deletes old ones, ~30 days), in the project
    folder of `cwd` (where `--resume` looks: the path with every / and . as -)."""
    if not is_session_id(sid):
        return False
    return (project_dir(cwd) / f"{sid}.jsonl").is_file()
