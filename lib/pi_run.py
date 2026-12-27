"""Running pi (https://github.com/earendil-works/pi) instead of Claude Code, for a job or a
conversation: `engine = "pi"` and `model = "<provider>/<model>"` in job.toml, or in nocha.toml for
everything that doesn't say. claude_run.run does the running (Landlock, the proxy, limits).

pi gets what Claude would: the same flags (claude_run.strict_args, the vault's instructions, the
session to resume) are read here. It has no permission rules of its own, so lib/pi-rules.ts (the only
extension loaded) holds the allow and deny lists, and adds web_search and web_fetch.
Sign in once: `bin/nocha exec pi`, then /login.
"""
import json
import os
import pathlib
import re
import shutil

import claude_run
import jobs
import local_model

HOSTS = {
    "openai-codex": ("chatgpt.com", "auth.openai.com"),
    "openai": ("api.openai.com", "auth.openai.com"),
    "github-copilot": ("githubcopilot.com", "api.github.com"),
    "kimi-coding": ("api.kimi.com", "auth.kimi.com"),
    "xai": ("api.x.ai", "auth.x.ai"),
    "opencode-go": ("opencode.ai",),
    "zai": ("api.z.ai",),
    "openrouter": ("openrouter.ai",),
    "local": (),  # a server of your own, only through the run's proxy (lib/local_model.py)
}

# Providers whose own API searches the web when asked to (lib/pi-rules.ts). The others get a web_search
# tool of Nocha's (lib/websearch.py).
NATIVE_SEARCH = ("openai", "openai-codex")


def engine_of(job=None, agent=None):
    """pi for this job (or, with None, a conversation with `agent`), or None when Claude runs it."""
    if job:
        engine, model = job.engine, job.model
    else:
        engine, model = jobs.runs_on("", (), agent.models if agent else ())
    return Pi(model) if engine == "pi" else None


def _flag(args, name):
    return [args[i + 1] for i, a in enumerate(args[:-1]) if a == name]


def rules(args, cwd):
    """Claude's flags (strict_args) as what lib/pi-rules.ts checks: path patterns (globs, absolute)
    that may be written and that may not be read or written, the commands, and the web."""
    settings = _flag(args, "--settings")
    perms = json.loads(settings[0])["permissions"] if settings else {"allow": [], "deny": []}
    cwd = pathlib.Path(cwd).resolve()
    out = {"write": [], "noRead": [], "noWrite": [], "commands": [], "web": False, "search": False, "agents": False}

    def paths(rule):
        m = re.fullmatch(r"(Read|Edit|Write)\((.*)\)", rule.strip(), re.S)
        if not m:
            return None
        p = m.group(2)
        if p.startswith("//"):
            p = p[1:]
        elif p.startswith("~/"):
            p = str(pathlib.Path.home() / p[2:])
        else:
            p = f"{cwd}/{p.removeprefix('./').lstrip('/')}"
        return m.group(1), p

    for rule in perms.get("allow", []):
        if (p := paths(rule)) and p[0] != "Read":
            out["write"].append(p[1])
        elif rule == "Bash":
            out["commands"] = "any"
        elif (m := re.fullmatch(r"Bash\((.*?)(:\*)?\)", rule, re.S)) and out["commands"] != "any":
            out["commands"].append({"words": m.group(1).split(), "more": bool(m.group(2))})
        elif rule.startswith("WebFetch"):
            out["web"] = True
        elif rule.startswith("WebSearch"):
            out["search"] = True
        elif rule == "Agent":
            out["agents"] = True
    for rule in perms.get("deny", []):
        if p := paths(rule):
            out["noRead" if p[0] == "Read" else "noWrite"].append(p[1])
    return out


def instructions(cwd):
    """What Claude Code reads of the working folder by itself: its AGENTS.md (with the files it imports
    on lines of their own, @name), and .claude/rules/."""
    cwd = pathlib.Path(cwd).resolve()
    out = []
    for main in jobs.instructions_files(cwd):
        def imported(m, folder=main.parent):
            f = (folder / m.group(1)).resolve()
            return f.read_text(errors="replace") if f.is_relative_to(cwd) and f.is_file() else m.group(0)
        out.append(re.sub(r"(?m)^@(\S+)[ \t]*$", imported, main.read_text(errors="replace")))
    return out + [f.read_text(errors="replace") for f in sorted((cwd / ".claude" / "rules").glob("**/*.md"))]


def signed_in(model):
    """Whether pi has a sign-in for the model's provider (a server of your own: whether it's set)."""
    if Pi(model).local():
        return bool(local_model.url())
    try:
        auth = json.loads((Pi(model).folder() / "auth.json").read_text())
    except (OSError, ValueError):
        return False
    return model.partition("/")[0] in auth


class Pi:
    program = os.environ.get("PI_BIN") or shutil.which("pi") or "pi"

    def __init__(self, model):
        self.model = model

    def folder(self):
        """pi's own folder: its sign-in and config."""
        d = pathlib.Path(os.environ.get("PI_CODING_AGENT_DIR") or pathlib.Path.home() / ".pi" / "agent")
        d.mkdir(parents=True, exist_ok=True)
        return d

    def sessions(self, cwd):
        """Where the conversations had in `cwd` are kept, in the data folder: a run sees only its own."""
        d = jobs.STATE / "pi-sessions" / re.sub(r"[^A-Za-z0-9]", "-", str(pathlib.Path(cwd).resolve()))
        d.mkdir(parents=True, exist_ok=True)
        return d

    def session_exists(self, sid, cwd):
        return claude_run.is_session_id(sid) and any(self.sessions(cwd).glob(f"*{sid}.jsonl"))

    def hosts(self):
        return HOSTS[self.model.partition("/")[0]]

    def provider(self):
        return self.model.partition("/")[0]

    def local(self):
        """The name of the model on a server of your own, or ""."""
        provider, _, name = self.model.partition("/")
        return name if provider == "local" else ""

    def server(self):
        """What answers the run's chat requests in its proxy, for a server of your own."""
        return local_model.forward if self.local() else None

    def native_search(self):
        return self.model.partition("/")[0] in NATIVE_SEARCH

    def base(self, tools):
        """pi headless with only Nocha's extension: nothing of a folder's or its own is loaded."""
        return [self.program, "--mode", "json", "-p", "--model", self.model,
                "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files",
                "--no-approve", *(["--extension", str(jobs.CODE / "lib" / "pi-local.ts")] if self.local() else []),
                *(["--tools", ",".join(tools)] if tools else ["--no-tools"])]

    def environment(self):
        return {"PI_CODING_AGENT_DIR": str(self.folder()), "PI_OFFLINE": "1", "PI_TELEMETRY": "0",
                "NODE_USE_ENV_PROXY": "1",
                **({"NOCHA_PI_LOCAL": json.dumps({"id": self.local(), "context": local_model.context()})}
                   if self.local() else {})}

    def command(self, args, cwd):
        """(the command, its extra environment) for a run Claude would get `args` for."""
        r = rules(args, cwd)
        tools = ["read", "grep", "find", "ls"]
        tools += ["edit", "write"] if r["write"] else []
        tools += ["bash"] if r["commands"] else []
        tools += ["web_fetch"] if r["web"] else []
        tools += ["web_search"] if r["search"] and not self.native_search() else []
        extension = ["--extension", str(jobs.CODE / "lib" / "pi-rules.ts")]
        extra = [*instructions(cwd), *_flag(args, "--append-system-prompt")]
        system = ["--append-system-prompt", "\n\n".join(extra)] if extra else []
        # A helper agent: the same rules and instructions, no session, no helpers of its own.
        child = [*self.base(tools), *extension, *system, "--no-session"]
        cmd = [*self.base([*tools, *(["agent"] if r["agents"] else [])]), *extension, *system,
               "--session-dir", str(self.sessions(cwd))]
        for sid in _flag(args, "--resume"):
            cmd += ["--session", sid]
        checked = {**r, "search": r["search"] and self.native_search(), "closed": str(self.folder()), "child": child if r["agents"] else []}
        return cmd, {"NOCHA_PI_RULES": json.dumps(checked), **self.environment()}

    @staticmethod
    def steps(ev):
        """The progress line for an event, as claude_run.step's."""
        if ev.get("type") != "tool_execution_start":
            return []
        name, a = ev.get("toolName"), ev.get("args") or {}
        tool, inp = {
            "bash": ("Bash", {"command": a.get("command")}),
            "read": ("Read", {"file_path": a.get("path", "")}),
            "write": ("Write", {"file_path": a.get("path", "")}),
            "edit": ("Edit", {"file_path": a.get("path", "")}),
            "grep": ("Grep", {"pattern": a.get("pattern", "")}),
            "find": ("Glob", {"pattern": a.get("pattern", "")}),
            "web_fetch": ("WebFetch", {"url": a.get("url", "")}),
            "web_search": ("WebSearch", {"query": a.get("query", "")}),
            "agent": ("Agent", {"description": a.get("description", "helper")}),
        }.get(name, (name, {}))
        text = claude_run.step(tool, inp)
        return [text] if text else []

    @staticmethod
    def end(ev):
        """(succeeded, last words) from the run's last event, else None."""
        if ev.get("type") != "agent_end":
            return None
        said = [m for m in ev.get("messages", []) if m.get("role") == "assistant"]
        if not said:
            return False, ""
        last = said[-1]
        text = "".join(c.get("text", "") for c in last.get("content", []) if c.get("type") == "text")
        ok = last.get("stopReason") not in ("error", "aborted")
        return ok, text if ok else (last.get("errorMessage") or text)
