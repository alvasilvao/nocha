"""What each run and conversation may reach: everything, for every agent. All my notes, the web, every connector and
Nocha's own tools, the same in a DM, an @mention, a reply under a job's post and a job's run. Decided here and in
lib/permissions.py (full, of_job); the runs' flags (runner.run_rules), the OS confinement (runner.run),
bin/bot-reply, bin/job-session and the page about it in Nocha follow.

    run(job)          a job's run
    thread(job)       an answer under a job's post, by its agent
    dm(agent)         an answer in an agent's DM
    mention(agent)    an agent named with @ in a thread

What no agent can reach is the same for all too: Nocha's keys and sign-ins, its data folder but for the job's own, and
what keeps the notes' history (runner.PROTECTED).
"""
import dataclasses
import pathlib
import re

import agents
import jobs
import permissions

RULE = "Every agent can reach everything in your space."
WHY = ("It’s the same when you talk to one and when its jobs run. Agents differ by who they are and what you ask of them, not by what they may do.")
CAN = [
    {"id": "notes", "title": "Your notes", "text": "All of them: to read, write and make new ones, in any folder."},
    {"id": "web", "title": "The web", "text": "Search it and open public pages. Not other computers on your network."},
    {"id": "connectors", "title": "Your connectors", "text": "Every service in Settings → Connectors, with the tools you ticked there. In a job that runs on its own, "
     "only the tools the service says change nothing."},
    {"id": "tools", "title": "Nocha’s tools", "text": "Changing its own jobs when you ask, and helper agents. Only Nocha makes, moves and deletes agents and jobs."},
]
CANT = [
    "Your keys and sign-ins. An agent uses a connector without seeing its key.",
    "Nocha’s own files: its database, settings and the other jobs’ files.",
    "Changing the history of your notes, so what an agent changed can be brought back.",
    "Anything on this computer outside your space, or any command on it, unless you allowed a program by hand.",
]
GAPS = [
    "A web page can hold text that tells an agent what to do. As an agent has your notes and the web, a page could trick it into sending notes out. It’s told not to, but that’s a request, not a lock.",
    "History can bring back a note that was changed or deleted. It can’t take back what was sent out, or what was done in another service.",
]


@dataclasses.dataclass
class Access:
    read: list                       # places in the vault it may read
    write: list                      # places in the vault it may write
    keep: list                       # what stays read-only inside those (the vault's own rules)
    limits: permissions.Rules        # its programs and connectors
    web: bool = True


def vault_places(vault):
    """What a conversation may write in the vault, for runner.run: the vault, and the folders its own
    deny rules keep from edits (Edit(./Archive/**) → Archive/), which stay read-only. A glob rule
    (./**/.channel) has no folder: the run's rules still refuse it."""
    vault = pathlib.Path(vault).resolve()
    keep = []
    for rule in jobs.conversation_rules()[1]:
        m = re.fullmatch(r"(?:Edit|Write)\(\./([^*]+?)/?\*\*\)", rule.strip())
        if m:
            keep.append(vault / m.group(1))
    return [vault], keep


def run(job):
    """A job's run."""
    notes = [pathlib.Path(jobs.NOTES)]
    return Access(notes, notes, [], job.rules)


def _talk(rules):
    write, keep = vault_places(jobs.NOTES)
    return Access([pathlib.Path(jobs.NOTES)], write, keep, rules)


def thread(job):
    """An answer under a job's post: what its agent has, and the job's own programs."""
    lim = agents.limits(agents.agent_of(job))
    more = [c for c in job.rules.commands if c not in lim.commands]
    return _talk(dataclasses.replace(lim, shell=lim.shell or job.rules.shell, commands=lim.commands + more))


def dm(agent):
    """An answer in an agent's DM."""
    return _talk(agents.limits(agent))


def mention(agent):
    """An agent named with @ in a thread."""
    return dm(agent)
