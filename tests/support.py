"""Shared by the tests of the job runner (bin/, lib/): a throwaway install, made before anything of
ours is imported (lib/jobs.py reads where things are when it loads).

    HOME        a fake home: ~/.claude (confined runs' env files) and nothing else of the real one
    NOCHA_HOME    its data folder: jobs/, state/, logs/, nocha.toml (notes = the vault below), a git repo
    the vault   its notes; what conversations may not change in them: vault_rules()

Run them all with `python3 -m unittest discover -s tests` from the code folder: no packages needed.
"""
import atexit
import importlib.machinery
import importlib.util
import json
import os
import pathlib
import re
import shutil
import site
import subprocess
import sys
import tempfile
import unittest

TMP = pathlib.Path(tempfile.mkdtemp(prefix="nocha-tests-")).resolve()
atexit.register(shutil.rmtree, TMP, True)
HOME = TMP / "home"
NOCHA = HOME / "nocha"
NOTES = HOME / "vault"  # not ~/notes: the setting in nocha.toml must be what finds it
for d in (HOME / ".claude", NOCHA / "jobs", NOCHA / "state", NOCHA / "logs", NOTES):
    d.mkdir(parents=True)
(NOCHA / "nocha.toml").write_text(f'notes = "{NOTES}"\n[folders]\ndaily = "Daily"\n')

# Scripts run as subprocesses still find packages installed for the user (tomli, on Python 3.10).
os.environ.setdefault("PYTHONUSERBASE", site.getuserbase())
os.environ.update(HOME=str(HOME), NOCHA_HOME=str(NOCHA), NOCHA_URL="http://127.0.0.1:9", RUN_ALERT="0")  # no Nocha, no alerts (test_builtin.py turns them on)
os.environ.pop("NOTES_DIR", None)
for k in ("GIT_DIR", "GIT_WORK_TREE"):
    os.environ.pop(k, None)

CODE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(CODE / "lib"))
import runner  # noqa: E402,F401
import nocha_client  # noqa: E402,F401
import jobs  # noqa: E402
import agents  # noqa: E402
import permissions  # noqa: E402

assert jobs.ROOT == NOCHA and jobs.NOTES == NOTES, "the tests must never see the real install"


def git(*args, cwd=NOCHA):
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, check=True).stdout


git("init", "-q")
git("config", "user.name", "Tests")
git("config", "user.email", "tests@localhost")


def _restoring_limits(run):
    """Each test leaves the default agent's limits as it found them (fit_agent widens them, some narrow them): every job
    without an agent of its own, and its threads, go by them, also in the next test file."""
    def wrapped(self, result=None):
        f = NOCHA / "agents" / "nocha" / "limits.toml"
        before = f.read_bytes() if f.is_file() else None
        try:
            return run(self, result)
        finally:
            if before is None:
                f.unlink(missing_ok=True)
            else:
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(before)
    return wrapped


unittest.TestCase.run = _restoring_limits(unittest.TestCase.run)


def script(name):
    """A script in bin/ (no .py) as a module, e.g. script("bot-reply")."""
    path = CODE / "bin" / name
    loader = importlib.machinery.SourceFileLoader(name.replace("-", "_"), str(path))
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
    loader.exec_module(module)
    return module


def make_job(name, toml, files=None, load=True, fit=True):
    """jobs/<name>/ with this job.toml and these files ({"prompt.md": "…"}); the job, read (load=False:
    just the folder, for a job.toml that's meant to be refused). fit: its agent's limits (limits.toml)
    are widened to hold its rules, so a test about something else needn't set them (fit=False: as they are)."""
    d = NOCHA / "jobs" / name
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    (d / "job.toml").write_text(toml)
    for rel, text in (files or {}).items():
        (d / rel).parent.mkdir(parents=True, exist_ok=True)
        (d / rel).write_text(text)
    if fit:
        fit_agent(d)
    return jobs.load(name) if load else d


def fit_agent(d):
    """Widens the job's agent's limits to hold its rules (nothing if its job.toml doesn't read)."""
    try:
        j = jobs.from_manifest(d, (d / "job.toml").read_text())
        a = agents.load_agent(j.agent)
        lim = agents.limits(a)
    except jobs.JobError:
        return
    if permissions.beyond(j.rules, lim):
        a.dir.mkdir(parents=True, exist_ok=True)
        (a.dir / agents.LIMITS_FILE).write_text(permissions.limits_toml(permissions.widened(lim, j.rules)))


def vault_rules(*read_only):
    """nocha.toml's [conversations]: the folders a conversation may not change (none given: Nocha's default)."""
    f = NOCHA / "nocha.toml"
    text = re.sub(r"(?m)^\[conversations\]\n.*\n", "", f.read_text() if f.exists() else "")
    f.write_text(text + (f"[conversations]\nread_only = {json.dumps(list(read_only))}\n" if read_only else ""))
