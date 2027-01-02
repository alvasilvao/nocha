"""Shared execution, progress and confinement for jobs and thread replies."""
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
import permissions
import usage

def step(tool, inp):
    """One short progress line for a tool call, or None to skip it. Shown live in Nocha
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
        mine = _bash_inner(permissions.command_rule(c))
        if any(mine[:len(v)] == v for v in map(_bash_inner, vault)):
            out.append(permissions.command_rule(c))
    return out


# What a run may never change in a write place: what's there is run later outside any confinement.
# In any folder: git's hooks and config (by notes-commit, and by you on your computer), Obsidian's
# plugins, what keeps notes out of their history or stops it (.gitignore, .gitattributes), Claude Code's settings and hooks (your own sessions there). In a job's folder (write =
# ["job"]): its settings, prompt and scripts (prepare and after run unconfined, and import its *.py). A reply changes the
# ones it may as places of their own (bin/bot-reply), which this doesn't touch.
PROTECTED = (".nocha", ".git", ".obsidian", ".claude", ".pi", "AGENTS.md", "CLAUDE.md",
             ".gitignore", ".gitattributes")
JOB_SETUP = jobs.SETUP


def protected(places):
    """What run()'s keep adds for these write places (see PROTECTED). A vault with none of them
    gets a .claude, as Landlock can only keep what exists: with one kept, a run can't make the others either."""
    out = []
    for place in places:
        place = pathlib.Path(place)
        if not place.is_dir():
            continue
        if place.resolve() == pathlib.Path(jobs.NOTES).resolve() and not any((place / n).exists() for n in PROTECTED):
            (place / ".claude").mkdir(exist_ok=True)
        out += [place / n for n in PROTECTED]
        if (place / jobs.MANIFEST).is_file():
            out += [place / n for n in JOB_SETUP] + sorted(place.glob("*.py"))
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


def run_rules(job_dir, writable=None, vault=None, also=(), may=None, seen=(), only=None):
    """Resolve allow and deny lists for a run. Keep denies when combining access from
    the job and vault.

    writable (a list of files; bin/bot-reply, for an answer in a job's thread): the job's own write
    rules are dropped (an answer doesn't touch data/, the job's output) and only these files may be
    written in the job.
    vault (a folder; bin/bot-reply, for an answer in a job's thread): the notes vault's own rules are
    added, anchored to it. A conversation with me follows the vault's rules, whichever job it's on;
    a scheduled run follows only its job's. The web, though, as the job says: a job with web = false
    has no web in its threads either, whatever the vault allows. And one with the web gets only what the
    vault refuses, not what it allows: it keeps to the job's own notes (access.thread).
    only (folders; with vault): the same for a project agent's job, which may read these.
    also (files; bin/bot-reply, for a DM with an agent): files outside the folder it may also read and
    write, on top of its own rules (the agent's jobs' editable files).
    seen (files; the default agent's DM): files outside the folder it may only read (other jobs' prompts).
    may (access.dm or access.mention; bin/bot-reply): the vault's rules narrowed to it, whatever folder it
    runs in. It reads as the vault allows, or only its places; writes only in its places (the vault's
    deny rules still hold); and has the web and the vault's commands only as far as it says."""
    job = None
    if may is not None:
        allow, deny = jobs.conversation_rules()
    elif (pathlib.Path(job_dir) / jobs.MANIFEST).is_file():  # a job: rules from its job.toml
        job = jobs.load(pathlib.Path(job_dir))
        allow, deny = permissions.tool_rules(job)
    else:  # the vault (bin/bot-reply)
        allow, deny = jobs.conversation_rules()
    if may is not None:
        tool = lambda r: r.split("(", 1)[0]  # noqa: E731
        commands = dm_commands(allow, may.limits)
        web = [r for r in allow if may.web and tool(r) in WEB_TOOLS]
        if may.all_notes:
            allow = [r for r in allow if tool(r) not in (*WRITE_TOOLS, *WEB_TOOLS, "Bash")]
        else:
            allow = ["Glob", "Grep", *(f"Read(/{p.resolve()}/**)" for p in may.read)]
            deny = [anchored(r, jobs.NOTES) for r in deny]  # it doesn't run in the vault
        allow += web + [f"Edit(/{p.resolve()}/**)" for p in may.write] + commands
    if writable is not None:
        allow = [r for r in allow if r.split("(", 1)[0] not in WRITE_TOOLS]
        # //path: an absolute path in a permission rule. Edit rules cover every tool that writes files.
        # A folder (a job's work place, scratch/): everything in it.
        allow += [f"Edit(/{pathlib.Path(p).resolve()}{'/**' if pathlib.Path(p).is_dir() else ''})" for p in writable]
    if vault is not None:
        v_allow, v_deny = jobs.conversation_rules()
        if job is not None:
            v_allow = [] if job.rules.outside or only is not None else [r for r in v_allow if r.split("(", 1)[0] not in WEB_TOOLS]
        allow += [anchored(r, vault) for r in v_allow] + [f"Read(/{pathlib.Path(p).resolve()}/**)" for p in only or ()]
        deny += [anchored(r, vault) for r in v_deny]
    for p in also:
        p = pathlib.Path(p).resolve()
        allow += [f"Read(/{p})", f"Edit(/{p})"]
    allow += [f"Read(/{pathlib.Path(p).resolve()})" for p in seen]
    # Read later's articles are strangers' text, which could tell an agent what to do: no run reads them.
    deny += [f"Read(/{pathlib.Path(jobs.NOTES).resolve() / f}/**)" for f in jobs.article_folders()]
    return {"allow": allow, "deny": deny}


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


# The most memory a run may use, all its processes together (NOCHA_RUN_MEMORY, MB): over it, it's stopped.
MEMORY_MAX = int(os.environ.get("NOCHA_RUN_MEMORY", "3072")) * 1024 * 1024

# What every confined run may read: the system's own folders (programs, libraries, certificates, time
# zones, /proc and /sys for the programs themselves; other processes' /proc entries stay out of reach,
# Landlock's ptrace rule). Not the home folder, the data folder (Nocha's database, other jobs), Nocha's keys
# or the notes, but for the places a run is given (read_places).
SYSTEM_READ = ("/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/etc", "/opt", "/proc", "/sys",
               "/run/systemd/resolve")
# Extra places every run may read (a tool installed somewhere else): NOCHA_RUN_READ, separated by ':'.
EXTRA_READ = [p for p in os.environ.get("NOCHA_RUN_READ", "").split(":") if p]

# What's never passed to a run: Nocha's keys (push, voice, calendars) and anything named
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


def allowed_commands(rules):
    return [r for r in rules["allow"] if r == "Bash" or r.startswith("Bash(")]


def outside_commands(rules):
    """External commands need Landlock network rules to keep them away from Nocha."""
    own = f"Bash({jobs.BIN}/"
    return [r for r in allowed_commands(rules) if not r.startswith(own)]


def run_env(base=None):
    """The environment a run starts with: this one, without secrets (SECRET_NAME, and every name
    Nocha's keys file sets) or ways into the user's session (SESSION_NAMES)."""
    env = dict(os.environ if base is None else base)
    names = set()
    try:
        for line in jobs.KEYS.read_text().splitlines():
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


# What lib/page-text.mjs, which reads web pages in a run, is made with.
PAGE_READER = ("web/package.json", "web/node_modules")


def read_places(cwd, places=(), programs=(), *, pi, own=True):
    """Runtime dependencies and this Pi session (own), in addition to the job's grants."""
    home = pathlib.Path.home()
    own = [pi.folder(), pi.sessions(cwd)] if own else []
    return [*SYSTEM_READ, cwd, *places, *(jobs.CODE / d for d in ("bin", "lib", "templates", *PAGE_READER)), jobs.SETTINGS,
            home / ".gitconfig", home / ".config" / "git", *own,
            *program_places([pi.program, "node", sys.executable, "python3", "git", *programs]), *EXTRA_READ]


def landlocked(cmd, cwd, env, writable, keep=(), read=None, port=None, *, own):
    """cmd confined with Landlock (lib/landlock.py): it, and whatever it runs, writes only to
    `writable`, Pi's state, /dev (null, tty) and a temp folder
    of its own (TMPDIR); reads only `read` and those (None: anywhere); and connects only to `port`,
    its proxy (lib/netproxy.py; None: anywhere). `keep`: folders inside those that stay read-only
    (only first-level ones: Landlock can't carve them, so new files directly in such a place are
    refused; see landlock.py).
    Returns (the command, the temp folder to delete after)."""
    import tempfile

    tmp = tempfile.mkdtemp(prefix="nocha-run-")
    os.chmod(tmp, 0o700)
    env["TMPDIR"] = tmp
    rw = [*own, "/dev", tmp, *[p for p in writable if pathlib.Path(p).exists()]]
    args = [shutil.which("python3") or "python3", str(jobs.CODE / "lib" / "landlock.py"),
            "--write", *map(str, rw)]
    kept = [str(p) for p in keep if pathlib.Path(p).exists()]
    if kept:
        args += ["--keep", *kept]
    if read is not None:
        args += ["--read", *[str(p) for p in read if os.path.exists(p)]]
    if port is not None:
        # Pi's own and its temp folder: not its commands' (command_box), but for theirs in it.
        args += ["--connect", str(port), "--own", *map(str, own), tmp, "--boxed", os.path.join(tmp, "cmd")]
    return [*args, "--", *cmd], tmp


def command_box(cwd, writable, keep, read, tmp, unread, *, pi):
    """What lib/pi-rules.ts puts before each command of the run: a second, tighter confinement inside the run's own
    (Landlock only ever adds). A command gets the run's places but nothing of Pi's: not its folder (the AI
    sign-in), the conversation, or its temp folder, where Pi keeps code it runs; a command's is cmd/ in
    it. Nor can it look into Pi's process. `unread`: what it can't read inside its places."""
    own = pathlib.Path(tmp) / "cmd"
    own.mkdir()
    args = [shutil.which("python3") or "python3", str(jobs.CODE / "lib" / "landlock.py"),
            "--write", "/dev", str(own), *[str(p) for p in writable if pathlib.Path(p).exists()]]
    if kept := [str(p) for p in keep if pathlib.Path(p).exists()]:
        args += ["--keep", *kept]
    args += ["--read", *[str(p) for p in read_places(cwd, read or (), pi=pi, own=False) if os.path.exists(p)],
             "--unread", str(pi.folder()), *map(str, unread), "--command"]
    return {"box": [*args, "--"], "tmp": str(own)}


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
    """From now on SIGTERM and SIGINT go to the run too (Started), then, once the run is gone (2 s, then
    killed), to what handled them before. With nothing to handle them, this process ends there: `last` is called first. Returns what puts the old handlers back. Only in the main thread (signals are handled there)."""
    import signal
    import threading as _t

    if _t.current_thread() is not _t.main_thread():
        return lambda: None
    old = {}

    def handler(signum, frame):
        started.send(signum)
        prev = old.get(signum)
        if prev == signal.SIG_IGN:
            return
        # Gone before anything looks at what it left (bot-reply checks the job's files): one that ignores the
        # signal could change them after that.
        until = time.monotonic() + 2
        while started.alive() and time.monotonic() < until:
            time.sleep(0.05)
        started.kill()
        if callable(prev):
            prev(signum, frame)
        else:
            last()
            signal.signal(signum, signal.SIG_DFL)
            os.kill(os.getpid(), signum)

    for sig in (signal.SIGTERM, signal.SIGINT):
        old[sig] = signal.signal(sig, handler)

    def restore():
        for sig, h in old.items():
            signal.signal(sig, h)

    return restore


def run(prompt, cwd, transcript, *, pi, rules=None, system="", resume=None, on_step=None,
        timeout=None, confine=None, keep=(), read=None, web=True, who=None):
    """Stream progress and return (session id, success, result). Send the prompt on stdin."""
    prune_transcripts(pathlib.Path(transcript).parent)
    env, tmp, proxy = run_env(), None, None
    if rules is None:
        rules = {"allow": [], "deny": []}
    if confine is None:
        raise ConfineError("a pi run is always confined")
    cmd, extra = pi.command(rules, cwd, system=system, resume=resume)
    env.update(extra)
    prune_transcripts(pi.sessions(cwd))
    import landlock
    import netproxy
    import pi_run

    if landlock.abi() < 1:
        raise ConfineError("this run must be confined (it writes only where its rules say), and that needs "
                           "Landlock (Linux 5.13 or later)")
    if not landlock.holds(jobs.ROOT):
        raise ConfineError(landlock.REFUSED)
    if "Bash" in rules["allow"] and user_runtime() and os.environ.get("NOCHA_NATIVE_SHELL") != "1":
        raise ConfineError(f"this job may run any command (shell = true), and on this machine a command could get "
                           f"out of its confinement through {user_runtime()} (your user's systemd and agents). "
                           "Run Nocha in Docker, give the job `commands` instead, or, if you accept it, set "
                           "NOCHA_NATIVE_SHELL=1 (docs/what-a-job-can-do.md)")
    if landlock.abi() < 4 and outside_commands(rules):
        raise ConfineError("this job may run commands (shell or `commands`), and on Linux older than 6.7 nothing "
                           "keeps a command from reaching Nocha itself, which would let it act as you. Use a newer "
                           "kernel (uname -r), or give the job no commands (docs/what-a-job-can-do.md)")
    if outside_commands(rules) and not landlock._can_look():
        raise ConfineError("this job may run commands (shell or `commands`), and on this machine (Yama's "
                           "ptrace_scope is 2 or more) a command could change the mode or times of any file you own, "
                           "even the AI sign-in, outside its confinement. Set /proc/sys/kernel/yama/ptrace_scope to "
                           "0 or 1, run Nocha in Docker, or give the job no commands (docs/what-a-job-can-do.md)")
    import connectors

    asks = pi_run.rules(rules, cwd)["connectors"]
    searches = None
    if web and not pi.native_search():
        import websearch

        searches = websearch.Searches()
    proxy = netproxy.Proxy(web, service=pi.hosts(), search=searches,
                           model=pi.server(), connectors=connectors.Connectors(asks) if asks else None)
    port = proxy.start()
    env.update(proxy.env(port))
    for k in ("NO_PROXY", "no_proxy"):
        env.pop(k, None)
    keep = [*keep, *protected(confine)]
    cmd, tmp = landlocked(cmd, cwd, env, confine, keep,
                          read=None if read is None else read_places(cwd, read, pi=pi), port=port,
                          own=[pi.folder(), pi.sessions(cwd)])
    if allowed_commands(rules):
        closed = [p.removesuffix("/**") for p in pi_run.rules(rules, cwd)["noRead"] if "*" not in p.removesuffix("/**")]
        env["NOCHA_PI_COMMANDS"] = json.dumps(command_box(cwd, confine, keep, read, tmp, closed, pi=pi))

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
    meter = usage.Meter("pi")
    try:
        with open(transcript, "w") as raw, subprocess.Popen(
            cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            stdin=subprocess.PIPE if prompt is not None else subprocess.DEVNULL, start_new_session=True,
        ) as proc:
            # A SIGTERM or SIGINT for whoever runs this (Stop in a thread, a reply's time, docker stop,
            # bin/run-record passing one on) reaches Pi too, in its session of its own; then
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
                meter.feed(ev)
                if ev.get("type") == "session":
                    sid = ev.get("id")
                for text in pi.steps(ev):
                    if on_step:
                        on_step(text)
                if (end := pi.end(ev)) is not None:
                    ok, result = end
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
        if who:  # stopped too: what it used by then, if it said
            usage.record(meter, who, bool(resume), pathlib.Path(transcript).name)
        if "restore" in locals():
            restore()
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
        set_aside(confine or (), had)
    if why:
        return sid, False, result or f"Stopped: {why[0]}."
    return sid, ok and proc.returncode == 0, result


UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def is_session_id(sid):
    """A session id is a UUID: anything else (a glob, a flag) is refused."""
    return isinstance(sid, str) and UUID.fullmatch(sid) is not None
