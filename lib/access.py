"""What each run and conversation may reach: my notes and the web. Decided here and nowhere else; the
runs' flags (claude_run.strict_args), the OS confinement (claude_run.run), bin/bot-reply, bin/job-session
and the Permissions page follow it.

The rule: nothing gets both the web and all my notes. A web page can hold text that tells an agent what to
do, and one with both could be told to send my notes out. The one exception is the default agent's
DM. An Access that breaks the rule can't be made (__post_init__), so nothing can run with one.

    run(job)          a job's run: its own rules
    thread(job)       an answer under a job's post
    dm(agent, own)    an answer in an agent's DM
    mention()         an agent named with @ in a thread

SITUATIONS says the same in words, for the page; tests/test_access.py holds both to each other. What isn't
notes or the web (a job's own files, commands) is as docs/what-a-job-can-do.md says.
"""
import dataclasses
import pathlib
import re

import jobs

RULE = "Nothing gets both the web and all your notes."
WHY = ("A web page can hold text that tells an agent what to do. An agent with both could be told to send your "
       "notes out, so each one gets the web, or all your notes, never both. Your private folders ("
       + (", ".join(f"{f}/" for f in jobs.PRIVATE) or "none set") + ") are never given to one with the web.")

# reads, web, writes, jobs: what the page's table says of each. id: the function here.
SITUATIONS = [
    {"id": "run", "title": "A job’s run", "what": "On its schedule, or when you press Run now.",
     "reads": "The folders the job names. Without the web, also what its script hands it", "web": "If the job allows it",
     "writes": "Only where the job says", "jobs": "Nothing"},
    {"id": "thread", "title": "A reply under a job’s post", "what": "The job that wrote the post answers.",
     "reads": "All of them, or only the job’s folders if it has the web", "web": "If the job allows it",
     "writes": "Where your notes’ rules allow, or only the job’s folders if it has the web",
     "jobs": "Its own prompt, instructions and times, when you ask"},
    {"id": "dm", "title": "A direct message", "what": "The agent answers in its DM.",
     "reads": "All of them, or only the folders in its limits if it has the web", "web": "If its limits allow it",
     "writes": "Where its limits allow, and its own DM folder", "jobs": "Its own jobs’, when you ask; Assistant, any job’s times too"},
    {"id": "mention", "title": "An @mention in a thread", "what": "The agent you name answers that one reply.",
     "reads": "All of them", "web": "Never", "writes": "Nothing", "jobs": "Nothing"},
]


# What the rule doesn't stop, for the page: said plainly, so it promises no more than it does.
GAPS = [
    "A job with the web can be given what a job without it wrote: Scout and Picks get their topics that way. "
    "The first job is told to leave private things out, but that's a request, not a lock.",
    "Notes written by jobs with the web may hold text from a page, and agents that see all your notes read them.",
    "Every run can read the sign-in to your AI, so one with the web could send it out.",
]


@dataclasses.dataclass
class Access:
    web: bool
    all_notes: bool                  # it reads the whole vault (else only `read`)
    read: list                       # places in the vault it may read
    write: list                      # places in the vault it may write
    keep: list                       # what stays read-only inside those (the vault's own rules)
    limits: jobs.Rules | None = None  # a DM's or mention's: which of the vault's commands it may run
    exception: bool = False          # the default agent's DM

    def __post_init__(self):
        vault = jobs.NOTES.resolve()
        whole = self.all_notes or any(pathlib.Path(p).resolve() == vault for p in (*self.read, *self.write))
        if self.web and whole and not self.exception:
            raise jobs.JobError("the web and all the notes together: refused (lib/access.py)")
        # Not the DMs' and jobs' folders: a DM has its own, and a job its notes, inside those.
        folders = [vault / f for f in jobs.PRIVATE if f not in (jobs.FOLDERS["dms"], jobs.FOLDERS["jobs"])]
        places = [pathlib.Path(p).resolve() for p in (*self.read, *self.write)]
        if self.web and not self.exception and any(p.is_relative_to(f) or f.is_relative_to(p) for p in places for f in folders):
            raise jobs.JobError("the web and a private folder together: refused (lib/access.py)")

    @property
    def hides(self):
        """Whether what quotes my notes must be kept from it: it has the web, and doesn't see them all."""
        return self.web and not self.all_notes


def vault_places(vault):
    """What a conversation may write in the vault, for claude_run.run: the vault, and the folders its own
    deny rules keep from edits (Edit(./Jobs/**) → Jobs/), which stay read-only. A glob rule
    (./**/.channel) has no folder: Claude's rules still refuse it."""
    vault = pathlib.Path(vault).resolve()
    keep = []
    for rule in jobs.folder_rules(vault)[1]:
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
    vault, own = pathlib.Path(jobs.NOTES).resolve(), jobs.notes_places(job)
    return own, [p for p in jobs.readable(job) if p.resolve().is_relative_to(vault) and p not in own]


def run(job):
    """A job's run: what its rules name. One without the web may name all the notes."""
    write, read = _named(job)
    places = write + read
    return Access(job.rules.web, any(p.resolve() == jobs.NOTES.resolve() for p in places), places, write, [])


def thread(job):
    """An answer in a job's thread: the whole vault by its own rules, but not for a job with the web, whose
    conversation holds what pages said. That one reads only the notes its job may, and writes only its
    job's places that the vault's rules don't keep from conversations."""
    if not job.rules.web:
        write, keep = vault_places(jobs.NOTES)
        return Access(False, True, [pathlib.Path(jobs.NOTES)], write, keep)
    jobs.make_home_notes(job)  # Landlock grants only what exists; refuses one that's a link
    own, read = _named(job)
    write, keep = _within(own)
    return Access(True, False, own + read, write, keep)


def dm_choice(agent, lim):
    """Whether an agent's limits leave a choice in its DM: they have the web and all the notes, and it
    isn't the default agent. agent.toml's `dm` says which it keeps; the notes when it doesn't."""
    return lim.web and jobs.web_and_vault(lim) and not agent.default


def dm(agent, own=()):
    """An answer in an agent's DM. Without the web it reads all the notes; with it, only the folders its
    limits name (never a private one) and `own`, its DM's folder. The default agent has both. It writes in its limits' notes
    places and `own` (`job` places are its jobs' own)."""
    lim = jobs.limits(agent)
    web = lim.web and not (dm_choice(agent, lim) and agent.dm != "web")
    everything = not web or agent.default

    def named(places):
        hidden = [] if everything else jobs.private(places)
        paths = [jobs.real_place(agent.dir, p) for p in places if p.partition(":")[0] == "notes" and p not in hidden]
        return paths if everything else [p for p in paths if p.resolve() != jobs.NOTES.resolve()]

    writes = [*named(lim.write), *own]
    write, keep = _within(writes)
    keep = [k for k in keep if not any(k == p.resolve() for p in write)]
    read = [pathlib.Path(jobs.NOTES)] if everything else list(dict.fromkeys(map(pathlib.Path, [*named(lim.read), *writes])))
    return Access(web, everything, read, write, keep, lim, agent.default)


def mention():
    """An agent named with @ in a thread, whatever its limits: it reads the notes, and answers."""
    return Access(False, True, [pathlib.Path(jobs.NOTES)], [], [], jobs.Rules())


def dm_words(agent):
    """An agent's DM for the pages: {web, all_notes, choice, reads, writes}; the last two in plain words."""
    may = dm(agent)
    vault = jobs.NOTES.resolve()

    def words(places):
        folders = [f"{p.resolve().relative_to(vault)}/" for p in places if p.resolve() != vault]
        return "all your notes" if len(folders) < len(places) else ", ".join(folders)

    return {"web": may.web, "all_notes": may.all_notes, "choice": dm_choice(agent, may.limits),
            "reads": words(may.read), "writes": words(may.write)}
