"""What each run and conversation may reach: my notes and the web. Decided here and nowhere else; the
runs' flags (runner.run_rules), the OS confinement (runner.run), bin/bot-reply, bin/job-session
and the Permissions page follow it.

Each gets what I gave it, and nothing more: a job what its rules name, an agent's DM what its limits do. A
web page can hold text that tells an agent what to do, so the web together with my private notes could send
them out. That isn't refused, it's mine to choose: I'm told before the job is made (permissions.risk), and what I
haven't chosen never has both. An Access with the web and all my notes can't be made unless it's `chosen`
(__post_init__).

    run(job)          a job's run: its own rules
    thread(job)       an answer under a job's post
    dm(agent, own)    an answer in an agent's DM
    mention(agent)    an agent named with @ in a thread: its own limits, as in its DM

SITUATIONS says the same in words, for the page; tests/test_access.py holds both to each other. What isn't
notes or the web (a job's own files, commands) is as docs/what-a-job-can-do.md says.
"""
import dataclasses
import pathlib
import re

import jobs
import agents
import permissions

RULE = "Each job and agent can do only what you gave it."
WHY = ("You say what you want, and Nocha gives the job the access that needs. You see it before the job is made, "
       "and only you can add to it. Take care with one thing: a web page can hold text that tells an agent what to "
       "do, so one with both the web and private notes could be tricked into sending them out. Nocha warns you "
       "when a job has both; it doesn't stop you.")

# reads, web, writes, jobs: what the page's table says of each. id: the function here.
SITUATIONS = [
    {"id": "run", "title": "A job’s run", "what": "On its schedule, or when you press Run now.",
     "reads": "The folders the job names. Without the web, also what its script hands it", "web": "If the job allows it",
     "writes": "Only where the job says", "jobs": "Nothing"},
    {"id": "thread", "title": "A reply under a job’s post", "what": "The job that wrote the post answers.",
     "reads": "All of them, or only the job’s folders if it has the web. For a project agent’s job, its and the agent’s folders", "web": "If the job allows it",
     "writes": "Where your notes’ rules allow, or only the job’s folders if it has the web. For a project agent’s job, only where either may",
     "jobs": "Its own prompt, instructions and times, when you ask. A script for it, once you approve it"},
    {"id": "dm", "title": "A direct message", "what": "The agent answers in its DM.",
     "reads": "A project agent starts with its folders. Otherwise all notes, or only named folders if it has the web, unless you gave it both", "web": "If its limits allow it",
     "writes": "Where its limits allow, and its own DM folder", "jobs": "Its own jobs’, when you ask; Nocha, any job’s times too"},
    {"id": "mention", "title": "An @mention in a thread", "what": "The agent you name answers that one reply.",
     "reads": "The same as in its direct messages, without its DM folder", "web": "If its limits allow it",
     "writes": "Where its limits allow", "jobs": "Nothing"},
]


# What the rule doesn't stop, for the page: said plainly, so it promises no more than it does.
GAPS = [
    "A job with the web can be given what a job without it wrote: Picks gets its topics that way. "
    "The first is told to leave private things out, but that's a request, not a lock.",
    "Notes written by jobs with the web may hold text from a page, and agents that see all your notes read them.",
    "Every run uses the sign-in to your AI. Its tools and commands can't open it, but a flaw in Pi itself could let it out.",
]


@dataclasses.dataclass
class Access:
    web: bool
    all_notes: bool                  # it reads the whole vault (else only `read`)
    read: list                       # places in the vault it may read
    write: list                      # places in the vault it may write
    keep: list                       # what stays read-only inside those (the vault's own rules)
    limits: permissions.Rules | None = None  # a DM's or mention's: which of the vault's commands it may run
    chosen: bool = False             # I gave it both the web and all the notes
    connectors: bool = False         # it has a connector, which is as open as the web (permissions.Rules.outside)
    by_vault: bool = False           # a job's thread that follows the vault's own rules, not only these places

    def __post_init__(self):
        vault = jobs.NOTES.resolve()
        whole = self.all_notes or any(pathlib.Path(p).resolve() == vault for p in (*self.read, *self.write))
        if self.outside and whole and not self.chosen:
            raise jobs.JobError("the web (or a connector) and all the notes together, which nobody chose (lib/access.py)")

    @property
    def outside(self):
        return self.web or self.connectors

    @property
    def hides(self):
        """Whether what quotes my notes must be kept from it: it has the web or a connector, and doesn't see them all."""
        return self.outside and not self.all_notes


def vault_places(vault):
    """What a conversation may write in the vault, for runner.run: the vault, and the folders its own
    deny rules keep from edits (Edit(./Jobs/**) → Jobs/), which stay read-only. A glob rule
    (./**/.channel) has no folder: the run's rules still refuse it."""
    vault = pathlib.Path(vault).resolve()
    keep = []
    for rule in jobs.conversation_rules()[1]:
        m = re.fullmatch(r"(?:Edit|Write)\(\./([^*]+?)/?\*\*\)", rule.strip())
        if m:
            keep.append(vault / m.group(1))
    return [vault], keep


def _within(places):
    """(the places a conversation may write, what's read-only inside them): none inside a folder the vault
    keeps from edits (Study/ in mine)."""
    keep = [k.resolve() for k in vault_places(jobs.NOTES)[1]]
    write = []
    for p in map(pathlib.Path, places):
        if not any(p.resolve().is_relative_to(k) for k in keep) and p not in write:
            write.append(p)
    return write, [k for k in keep if any(k.is_relative_to(p.resolve()) for p in write)]


def _named(job):
    """The places in the vault a job's rules name: (what it writes, what else it reads)."""
    vault, own = pathlib.Path(jobs.NOTES).resolve(), permissions.notes_places(job)
    return own, [p for p in permissions.readable(job) if p.resolve().is_relative_to(vault) and p not in own]


def run(job):
    """A job's run: what its rules name."""
    write, read = _named(job)
    places = write + read
    whole = any(p.resolve() == jobs.NOTES.resolve() for p in places)
    return Access(job.rules.web, whole, places, write, [], chosen=whole, connectors=bool(job.rules.connectors))


def thread(job):
    """An answer in a job's thread: the whole vault by its own rules, but not for a job with the web or a connector, whose
    conversation holds what pages (or a server) said. That one reads only the notes its job may, and writes only its
    job's places that the vault's rules don't keep from conversations. Nor for a project agent's (dm =
    "folders"): without the web it has its job's places and those of its agent's DM."""
    try:
        agent = agents.load_agent(job.agent)
    except jobs.JobError:
        agent = None  # it may be a project's: only the job's own places
    if not job.rules.outside and agent and agent.dm != "folders":
        write, keep = vault_places(jobs.NOTES)
        return Access(False, True, [pathlib.Path(jobs.NOTES)], write, keep, by_vault=True)
    permissions.make_home_notes(job)  # Landlock grants only what exists; refuses one that's a link
    own, read = _named(job)
    if not job.rules.outside and agent:
        its = dm(agent)
        own = list(dict.fromkeys([*own, *its.write]))
        read = [p for p in dict.fromkeys([*read, *its.read]) if p not in own]
    write, keep = _within(own)
    whole = any(p.resolve() == jobs.NOTES.resolve() for p in own + read)
    return Access(job.rules.web, whole, own + read, write, keep, chosen=whole, connectors=bool(job.rules.connectors))


def dm_choice(agent, lim):
    """Whether an agent's limits leave a choice in its DM: they have the web and all the notes, and it
    isn't the default agent. agent.toml's `dm` says which it keeps, or both; the notes when it doesn't."""
    return lim.web and permissions.web_and_vault(lim) and not agent.default


def dm(agent, own=()):
    """An answer in an agent's DM. In folders mode it reads only named places and its DM folder.
    Otherwise without the web it reads all the notes; with it, only the folders its limits name and `own`, its DM's folder, unless I chose both for it. The default agent has both. It writes in its limits' notes
    places and `own` (`job` places are its jobs' own)."""
    lim = agents.limits(agent)
    choice = dm_choice(agent, lim)
    web = lim.web and not (choice and agent.dm not in ("web", "both"))
    both = web and (agent.default or (choice and agent.dm == "both"))
    everything = (not web and agent.dm != "folders") or both

    def named(places):
        paths = [permissions.real_place(agent.dir, p) for p in places if p.partition(":")[0] == "notes"]
        return paths if everything else [p for p in paths if p.resolve() != jobs.NOTES.resolve()]

    writes = [*named(lim.write), *own]
    write, keep = _within(writes)
    keep = [k for k in keep if not any(k == p.resolve() for p in write)]
    read = [pathlib.Path(jobs.NOTES)] if everything else list(dict.fromkeys(map(pathlib.Path, [*named(lim.read), *writes])))
    return Access(web, everything, read, write, keep, lim, both)


def mention(agent):
    """An agent named with @ in a thread: its own limits, as in its DM (without the DM's folder)."""
    return dm(agent)


def dm_words(agent):
    """An agent's DM for the pages: {web, all_notes, choice, reads, writes}; the last two in plain words."""
    may = dm(agent)
    vault = jobs.NOTES.resolve()

    def words(places):
        folders = [f"{p.resolve().relative_to(vault)}/" for p in places if p.resolve() != vault]
        return "all your notes" if len(folders) < len(places) else ", ".join(folders)

    return {"web": may.web, "all_notes": may.all_notes, "choice": dm_choice(agent, may.limits),
            "reads": words(may.read), "writes": words(may.write)}
