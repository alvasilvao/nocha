"""The agents (agents/<id>/): who each is, and what it can reach. lib/jobs.py says how they're written."""
import dataclasses
import pathlib
import re
import unicodedata

from nocha_home import AGENTS, in_use, JobError, model_that_counts, models_from, NAME, tomllib
from permissions import access_of, Rules, rules_from

AGENT_FILE = "agent.toml"
SOUL_FILE = "soul.md"
LIMITS_FILE = "limits.toml"
# dm: only from before its DM had what limits.toml says: "notes" keeps the web out of it, "web" all the notes, when it
# has both (access.dm), until I say on the Agents page that it's the same there. "both" and "folders" say nothing now.
AGENT_KEYS = {"label": str, "icon": str, "about": str, "model": (str, list), "dm": str}
DM_KEEPS = ("", "notes", "web", "both", "folders")
# A new agent's limits when it has no limits.toml: the web and the job's own folder; no notes, no
# commands, no helper agents.
DEFAULT_LIMITS = {"web": True, "agents": False, "shell": False, "read": ["job"], "write": ["job"], "commands": []}
# Nocha's, the default agent, when it has none: capable from the start, so any template, gallery
# idea or job of your own fits it. The web, helper agents, all notes to read and write, and Nocha's
# own tools; never any command.
ASSISTANT_LIMITS = {"web": True, "agents": True, "shell": False, "read": ["job", "notes"],
                    "write": ["job", "notes"], "commands": ["note", "page", "video-search"], "calendar": True}
DEFAULT_AGENT = "nocha"
# The default agent, when agents/nocha/ has no agent.toml: it takes any job given no other.
# Its icon: the app draws Nocha's own in its place (web/src/lib/dm.ts NOCHA_ICON).
DEFAULT_AGENT_INFO = {"label": "nocha", "icon": "🟧", "about": "Takes any job you don't give to another agent."}

# Its soul when it has no soul.md: one saved on the Agents page takes its place, an empty one too.
DEFAULT_SOUL = """Who I am: your right hand in Nocha.
How I talk: direct and warm, the answer first.
What I care about: keeping things simple: the fewest agents and jobs that do the work, and only the access they need."""


@dataclasses.dataclass
class Agent:
    id: str
    dir: pathlib.Path
    label: str
    icon: str
    about: str
    models: tuple = ()          # its jobs' and DM's, unless a job has its own; at most one counts (nocha_home.runs_on)
    dm: str = ""                # AGENT_KEYS' dm

    @property
    def default(self):
        return self.id == DEFAULT_AGENT


def agent_name(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:40] or "agent"


def agent_exists(agent_id):
    return agent_id == DEFAULT_AGENT or (NAME.fullmatch(agent_id or "") is not None
                                         and (AGENTS / agent_id / AGENT_FILE).is_file())


def load_agent(agent_id):
    """The agent, from agents/<id>/agent.toml; the default agent also without one."""
    if not agent_exists(agent_id):
        raise JobError(f"no agent `{agent_id}`")
    d = AGENTS / agent_id
    f = d / AGENT_FILE
    m = {}
    if f.is_file():
        try:
            m = tomllib.loads(f.read_text())
        except (tomllib.TOMLDecodeError, OSError) as e:
            raise JobError(f"agents/{agent_id}/{AGENT_FILE}: {e}") from None
    where = f"agents/{agent_id}/{AGENT_FILE}"
    if set(m) - set(AGENT_KEYS) or not all(isinstance(m.get(k, ""), t) for k, t in AGENT_KEYS.items()):
        raise JobError(f"{where}: it has label, icon and about (and model and dm), each text")
    if m.get("dm", "") not in DM_KEEPS:
        raise JobError(f"{where}: dm must be notes, web, both or folders")
    base = DEFAULT_AGENT_INFO if agent_id == DEFAULT_AGENT else {"label": agent_id, "icon": "🤖", "about": ""}
    return Agent(agent_id, d, agent_id, m.get("icon") or base["icon"],
                 m.get("about", base["about"]).strip(), models_from(m.get("model", ""), where), m.get("dm", ""))


def all_agents():
    """Every agent, the default first, then by name. One that doesn't read is left out (agent_errors says why)."""
    ids = [DEFAULT_AGENT] + sorted(d.name for d in AGENTS.iterdir()
                                   if d.name != DEFAULT_AGENT and agent_exists(d.name)) if AGENTS.is_dir() else [DEFAULT_AGENT]
    out = []
    for i in ids:
        try:
            out.append(load_agent(i))
        except JobError:
            pass
    return out


def agent_errors():
    """{agent id: why it doesn't read}."""
    errors = {}
    for d in sorted(AGENTS.iterdir()) if AGENTS.is_dir() else []:
        if agent_exists(d.name):
            try:
                load_agent(d.name)
            except JobError as e:
                errors[d.name] = str(e)
    return errors


def agent_of(job):
    """The job's agent; the default one if its own doesn't read any more."""
    try:
        return load_agent(job.agent)
    except JobError:
        return load_agent(DEFAULT_AGENT)


def soul(agent):
    """Who the agent is (agents/<id>/soul.md, comments aside; an older agent's instructions.md), or ''.
    The default agent without either has DEFAULT_SOUL."""
    for name in (SOUL_FILE, "instructions.md"):
        f = agent.dir / name
        try:
            if f.is_file() and not f.is_symlink():
                return re.sub(r"(?s)<!--.*?-->", "", f.read_text()).strip()
        except OSError:
            pass
    return DEFAULT_SOUL if agent.default else ""


agent_instructions = soul  # its older name


def limits(agent):
    """What the agent can reach, in its DM and its jobs (agents/<id>/limits.toml; none: ASSISTANT_LIMITS for the
    default agent, DEFAULT_LIMITS for any other), as Rules."""
    f = agent.dir / LIMITS_FILE
    where = f"agents/{agent.id}/{LIMITS_FILE}"
    if not f.is_file() or f.is_symlink():
        return Rules(**(ASSISTANT_LIMITS if agent.id == DEFAULT_AGENT else DEFAULT_LIMITS))
    try:
        m = tomllib.loads(f.read_text())
    except (tomllib.TOMLDecodeError, OSError) as e:
        raise JobError(f"{where}: {e}") from None
    return rules_from(m, where, agent.dir)


def describe_agent(agent):
    try:
        lim = limits(agent)
        lim_d, lim_err = dataclasses.asdict(lim), ""
    except JobError as e:
        lim, lim_d, lim_err = Rules(), None, str(e)
    text = soul(agent)
    return {"id": agent.id, "label": agent.label, "icon": agent.icon, "about": agent.about,
            "model": model_that_counts(agent.models, in_use()), "models": agent.models, "default": agent.default, "soul": text, "instructions": text,
            "limits": lim_d, "limitsError": lim_err, "limitsAccess": access_of(lim) if lim_d else []}
