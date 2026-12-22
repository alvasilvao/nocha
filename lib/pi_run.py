"""Running a job on pi (https://github.com/earendil-works/pi) instead of Claude Code: job.toml's
`engine = "pi"` and `model = "<provider>/<model>"`. claude_run.run does the running (Landlock, the
proxy, limits); this says what's different.

pi has no permission rules of its own: the OS holds `read`, `write` and `web` as for Claude, and
lib/pi-rules.ts (the only extension loaded) holds `commands` and keeps pi's tools out of pi's folder.
Sign in once: `bin/nocha exec pi`, then /login.
"""
import json
import os
import pathlib
import shutil

import claude_run
import jobs

HOSTS = {
    "openai-codex": ("chatgpt.com", "auth.openai.com"),
    "openai": ("api.openai.com", "auth.openai.com"),
    "github-copilot": ("githubcopilot.com", "api.github.com"),
}


class Pi:
    program = os.environ.get("PI_BIN") or shutil.which("pi") or "pi"

    def __init__(self, job):
        self.job = job
        self.shell = job.rules.shell

    def folder(self):
        """pi's own folder: its sign-in and config."""
        d = pathlib.Path(os.environ.get("PI_CODING_AGENT_DIR") or pathlib.Path.home() / ".pi" / "agent")
        d.mkdir(parents=True, exist_ok=True)
        return d

    def commands(self):
        """The job's commands as argv prefixes, Nocha's own tools by their path."""
        out = []
        for c in self.job.rules.commands:
            first, *rest = c.split()
            out.append([str(jobs.BIN / first) if (jobs.BIN / first).is_file() else first, *rest])
        return out

    def outside_commands(self):
        return self.shell or any(not c[0].startswith(f"{jobs.BIN}/") for c in self.commands())

    def tools(self):
        r = self.job.rules
        tools = ["read", "grep", "find", "ls"] if r.read or r.write else []
        tools += ["edit", "write"] if r.write else []
        tools += ["bash"] if r.shell or r.commands else []
        tools += ["web_fetch"] if r.web else []
        return tools

    def command(self):
        tools = self.tools()
        return [self.program, "--mode", "json", "-p", "--no-session", "--model", self.job.model,
                "--no-extensions", "--extension", str(jobs.CODE / "lib" / "pi-rules.ts"),
                "--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files", "--no-approve",
                *(["--tools", ",".join(tools)] if tools else ["--no-tools"])]

    def env(self):
        rules = {"commands": "any" if self.shell else self.commands(), "closed": str(self.folder())}
        return {"NOCHA_PI_RULES": json.dumps(rules), "PI_CODING_AGENT_DIR": str(self.folder()),
                "PI_OFFLINE": "1", "PI_TELEMETRY": "0", "NODE_USE_ENV_PROXY": "1"}

    def hosts(self):
        return HOSTS[self.job.model.partition("/")[0]]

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
