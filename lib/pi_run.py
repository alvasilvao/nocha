"""Pi commands and events for jobs and conversations.

The runner supplies permissions, instructions and an optional session ID. The
pi-rules.ts extension enforces tool access and adds web search and fetch.
"""

import json
import os
import pathlib
import re
import shutil

import runner
import jobs
import local_model
import connectors

HOSTS = {
    "openai-codex": ("chatgpt.com", "auth.openai.com"),
    "openai": ("api.openai.com", "auth.openai.com"),
    "github-copilot": ("githubcopilot.com", "api.github.com"),
    "kimi-coding": ("api.kimi.com", "auth.kimi.com"),
    "xai": ("api.x.ai", "auth.x.ai"),
    "opencode-go": ("opencode.ai",),
    "zai": ("api.z.ai",),
    "anthropic": ("api.anthropic.com",),
    "openrouter": ("openrouter.ai",),
    "local": (),  # a server of your own, only through the run's proxy (lib/local_model.py)
}

# Providers whose own API searches the web when asked to (lib/pi-rules.ts). The others get a web_search
# tool of Nocha's (lib/websearch.py).
NATIVE_SEARCH = ("openai", "openai-codex")

# Only with an API key: Anthropic doesn't allow a Claude subscription in other agents (bin/pi-login has it too).
KEY_ONLY = ("anthropic",)


NEEDS_MODEL = "Choose a model in Settings → AI and review the models for your agents and jobs"


def rules(perms, cwd):
    """Resolve path patterns and tool grants for lib/pi-rules.ts."""
    cwd = pathlib.Path(cwd).resolve()
    out = {"write": [], "noRead": [], "noWrite": [], "commands": [], "web": False, "search": False, "agents": False, "connectors": []}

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
        elif m := re.fullmatch(r"Connector\((.+)\)", rule):  # its id, or id:read for its tools that change nothing
            out["connectors"].append(m.group(1))
    for rule in perms.get("deny", []):
        if p := paths(rule):
            out["noRead" if p[0] == "Read" else "noWrite"].append(p[1])
    return out


def instructions(cwd):
    """What a run in this folder is told of it: its AGENTS.md (with the files it imports on lines of their own,
    @name) and, in the notes, my instructions (jobs.instructions_files)."""
    cwd = pathlib.Path(cwd).resolve()
    out = []
    for main in jobs.instructions_files(cwd):
        def imported(m, folder=main.parent):
            f = (folder / m.group(1)).resolve()
            return f.read_text(errors="replace") if f.is_relative_to(cwd) and f.is_file() else m.group(0)
        out.append(re.sub(r"(?m)^@(\S+)[ \t]*$", imported, main.read_text(errors="replace")))
    return out


def signed_in(model):
    """Whether pi has a sign-in for the model's provider (a server of your own: whether it's set)."""
    if Pi(model).local():
        return bool(local_model.url())
    try:
        auth = json.loads((Pi(model).folder() / "auth.json").read_text())
    except (OSError, ValueError):
        return False
    provider = model.partition("/")[0]
    return provider in auth and (provider not in KEY_ONLY or auth[provider].get("type") == "api_key")


def sign_in_first(model):
    """What to do about a run that failed because its AI isn't signed in; "" when that isn't why."""
    provider = model.partition("/")[0]
    return "" if signed_in(model) else f"{jobs.PI_PROVIDERS.get(provider, provider)} isn't signed in: Settings → AI"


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
        return runner.is_session_id(sid) and any(self.sessions(cwd).glob(f"*{sid}.jsonl"))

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

    def command(self, permissions, cwd, *, system="", resume=None):
        """Build Pi's command and the rules shared with its helper agents."""
        r = rules(permissions, cwd)
        tools = ["read", "grep", "find", "ls"]
        tools += ["edit", "write"] if r["write"] else []
        tools += ["bash"] if r["commands"] else []
        tools += ["web_fetch"] if r["web"] else []
        tools += ["web_search"] if r["search"] and not self.native_search() else []
        tools += [t["name"] for t in connectors.run_tools(r["connectors"])]  # the extension asks the proxy what they are
        extension = ["--extension", str(jobs.CODE / "lib" / "pi-rules.ts")]
        extra = instructions(cwd)
        if system:
            extra.append(system)
        system = ["--append-system-prompt", "\n\n".join(extra)] if extra else []
        # A helper agent: the same rules and instructions, no session, no helpers of its own.
        child = [*self.base(tools), *extension, *system, "--no-session"]
        cmd = [*self.base([*tools, *(["agent"] if r["agents"] else [])]), *extension, *system,
               "--session-dir", str(self.sessions(cwd))]
        if resume:
            cmd += ["--session", resume]
        checked = {**r, "search": r["search"] and self.native_search(), "closed": str(self.folder()), "child": child if r["agents"] else []}
        return cmd, {"NOCHA_PI_RULES": json.dumps(checked), **self.environment()}

    @staticmethod
    def steps(ev):
        """The progress line for an event, as runner.step's."""
        if ev.get("type") != "tool_execution_start":
            return []
        name, a = ev.get("toolName"), ev.get("args") or {}
        if "__" in str(name):  # a connector's (connectors.run_tools)
            return [f"🔌 {name.replace('__', ': ', 1).replace('_', ' ')}"]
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
        text = runner.step(tool, inp)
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
