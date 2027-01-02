# What a job can do, and what stops it

A job is an AI agent running on its own, on a schedule, with nobody watching. It reads web pages that
anyone could have written, so it has to be assumed that one day a page will tell it to do something
else. This page says what a job is allowed to do, what actually enforces each part, and what isn't
covered yet. A job's rules are only worth what enforces them.

Every job and conversation runs on [Pi](https://github.com/earendil-works/pi), with the AI you chose
([Write a job](writing-a-job.md#the-ai-a-job-runs-on)). Nocha runs no other agents (Claude Code, Codex, OpenCode…).

## A job's rules

Every job has a `job.toml`, and its `[rules]` are the whole list of what it may do:

```toml
[rules]
web = true                 # web search and fetching pages
agents = false             # starting helper agents
shell = false              # any shell command (true), or only these:
commands = []              # e.g. ["bin/fetch-results"]
read = ["job", "notes:Study"]          # where it may read
write = ["job:data", "notes:Study"]    # where it may write
calendar = false                       # today's events (titles and times); with web = true, a risk (below)
```

- `job` is the job's own folder, `job:data` its results, `notes:<folder>` a folder of the vault,
  `notes` the whole vault.
- Anything not listed is refused. A refusal is never turned into a question that nobody is there to answer.
- A page it fetches comes as markdown (`lib/page-text.mjs`): the article, or all but the menus when the page is a list.
  A long one comes in parts, and the agent is told so. PDFs and other files aren't read.
- `connectors = ["github"]` gives it the tools you ticked of a service in Settings → Connectors ([below](#connectors)).
- No extensions, plugins, skills or other tools of your own reach a job: a run loads only Nocha's, and gets its rules from
  Nocha, not from a folder.

## Two locks, not one

Each rule is enforced twice where it can be:

1. **Tool permissions**. `lib/permissions.py` builds the job's tool rules. The runner combines them
   with the restrictions for this conversation in `run_rules`. Pi receives the resulting allow and
   deny lists directly. `lib/pi_run.py` resolves paths and commands for `lib/pi-rules.ts`, which
   checks tool calls. Helper agents inherit those restrictions.
2. **The operating system** confines each run, including shell commands and programs they start.
   Each run is confined with Landlock (`lib/landlock.py`, `landlocked` in `lib/runner.py`):
   - **Writes**: only the job's `write` places, Pi's folder, its own sessions' folder and a
     temporary folder of its own, removed after the run. Never, even inside a write place, what is run
     later without confinement: `.nocha`, `.git`, `.obsidian`, `.claude` and `.pi` folders (git hooks and config,
     Obsidian plugins, the hooks of your own Claude Code or Pi) and `AGENTS.md`, `CLAUDE.md`, `.gitignore` and `.gitattributes` (which could keep notes out of their history), nor, when it may write its whole job folder, the job's
     `job.toml`, `prompt.md`, `instructions.md`, `prepare` and `after` (`PROTECTED` in
     `lib/runner.py`). In a vault with none of these a `.claude` is made, so a run can't make one.
     In a folder inside the vault Landlock can't refuse a new one of these: one a run
     makes there is moved to the data folder's `state/set-aside/` when the run ends (`set_aside`), so it's
     there only while the run goes (or if the runner itself is killed).
     A place that is a link (`notes:Daily` pointing elsewhere) is refused, and links in a place
     aren't granted: Landlock holds where a path really is, so a link could widen it.
   - **Reads**: only the job's `read` and `write` places, its own folder, the system's folders
     (`/usr`, `/etc`, …: `SYSTEM_READ`), the code's `bin/`, `lib/` and `templates/` and the packages that read web pages (`web/node_modules`), `nocha.toml`, Pi's
     folder, the conversations of the folder it works in, and where Pi, Node, Python, git and the job's `commands`
     are installed. Not your home folder, Nocha's keys or database, other jobs, or notes
     outside its places. A tool installed somewhere else: `NOCHA_RUN_READ` (folders, `:` between them).
   - **The network** (Linux 6.7 or later): it may connect only to its own proxy (`lib/netproxy.py`, one
     per run, in the process that starts it; the run finds it through `HTTPS_PROXY`, which Pi,
     curl, Python and most tools follow). With `web = true` the proxy lets it reach public addresses on
     ports 80 and 443 (`NOCHA_RUN_PORTS`); with `web = false` only the addresses of the run's own AI provider
     (`HOSTS` in `lib/pi_run.py`), and for a model on a server of your own only its chat, which Nocha passes on
     (`lib/local_model.py`). Never this machine, the local network or the tailnet, so never Nocha,
     whichever address it's reached at. What it refused is in the run's log (`"refused"`).
     Plain TCP is its only way: UDP (so name lookups, which the proxy does), Multipath TCP and the rest are refused
     (`tcp_only` in `lib/landlock.py`). Landlock's rule is the proxy's port, whatever the address, so a process outside
     the confinement (`Supervisor`, same file) makes the run's TCP sockets and ties each to this computer's loopback:
     the same port on another computer is out of reach.
   - **Modes and times of files**: Landlock doesn't hold these, so the same process changes them for the run, only in
     its `write` places. Owners can't be changed, nor extended attributes used. On Linux 6.7 or later, as the network;
     not where the kernel forbids looking into another process (`kernel.yama.ptrace_scope` 2 or 3).
     Nor through Nocha: pictures from the web in what a job with `web = false` posts wait for your tap,
     and its links get no preview (`web/src/server/message-view.server.ts` `loadsWeb`).
   - **Secrets**: a run's environment has none: not the names in Nocha's keys file (push, voice), nor
     anything named like a key, token or password, nor your ssh or gpg agent or the user bus.
   - **Signals** (Linux 6.12 or later): it can't signal processes outside its confinement (Nocha, the
     scheduler, other runs).
   - **Time and memory**: it's stopped, with everything it started, after its time or when all of it
     together uses more than 3 GB (`NOCHA_RUN_MEMORY`, in MB). When it ends, what it left running ends too.
     Everything is found by who started it, so a session of its own (`setsid`) escapes none of this
     (`Started` in `lib/runner.py`); only if Nocha's own runner is killed outright can something be left.
     The container's own limit (`mem_limit` in `compose.yml`, 6 GB) holds too, and when it's reached the kernel ends a run
     first, never Nocha (runs have the highest `oom_score_adj`).

| Rule | Tool permissions | The operating system |
| --- | --- | --- |
| `write` | ✅ | ✅ (Landlock) |
| `read` | ✅ | ✅ (Landlock; plus the system's and the program folders) |
| `web` | ✅ (search and fetch) | ✅ on Linux 6.7 or later (Landlock, a seccomp filter with its supervisor, and its proxy) |
| `shell`, `commands` | ✅ | ❌ the operating system doesn't know what a command is |
| `agents` | ✅ | (no need: a helper agent is in the same run, with the same rules) |

So **a job without `shell`** is held by both locks for everything it does: its tools are the only
way it acts. **A job with `shell = true` or `commands`** is held by the operating system's lock for
what it writes, reads and reaches on the network, but not for which commands it runs.

## Pi's own folder

A run needs Pi's folder (`/home/node/.pi/agent`, in the container): the AI sign-in is there, and a token refresh
rewrites it. But Pi's settings, extensions, skills and prompts would be there too, and every later run would load
them, so a run that could change those could change what the next one does.

- **File ownership** holds them. In the image the folder is like `/tmp` (anyone adds files, only an entry's owner may
  change or remove it) and the config entries belong to root. A run can refresh the sign-in; it can't change a setting.
  `docker/start` refuses to start if that isn't so.
- **Nothing in it is loaded** anyway: a run starts with no extensions, skills, prompts or context files but Nocha's
  (`base` in `lib/pi_run.py`).
- **Pi's file tools are kept out of it** (`lib/pi-rules.ts`), so they can't read the sign-in. The path that's checked
  is the one pi then opens.
- **Commands are kept out of it by the operating system**: each runs in a second, tighter confinement inside the run's
  (`command_box` in `lib/runner.py`), with the run's places but without Pi's folder, its conversation, its temp folder or
  its process.
- **What a run writes there isn't trusted**: pi runs a stored key that starts with `!` as a command. Outside a run,
  `bin/pi-login` can't start a process, and the question about models (`lib/ask.py`) is confined like a run.

Conversations aren't there: they're in the data folder's `state/pi-sessions/`, and a run sees only those of the folder
it works in.

The folder is a Docker volume of Nocha's (`nocha-pi`), [not in your space](install.md#what-isnt-in-your-space) and never
your computer's own `~/.pi`. Jobs never see your settings, plugins or other projects, and signing in or out in one doesn't
touch the other. Don't mount your own into the container.

## Notes and the web

**Each agent can reach only what you gave it, and its jobs no more.** You say what you want; Nocha drafts the access that needs,
and says it before giving an agent any it doesn't have. `lib/access.py` decides what each run and conversation reaches
from there; the runs' rules, the OS confinement and the page in Nocha (**Agents → What agents can reach**) follow it.

**The web together with private notes is a risk you choose.** A web page can hold text that tells an agent what to
do, and one with both could be told to send your notes out. It isn't refused, and
Nocha doesn't warn you each time: a job's access is always listed in plain words, before it's made and on its row in Agents.
What you didn't choose never has both. To avoid it, use two jobs ([writing a job](writing-a-job.md)).

| | Reads notes | Web | Writes notes |
|---|---|---|---|
| A job's run | what its agent can, or less if the job has `[rules]`; without the web, also what its `prepare` hands it | the same | the same |
| A reply under a job without the web | what the agent and the job can | no | the same; for an agent with all your notes, where the vault's rules allow |
| A reply under a job with the web | the job's folders | yes | the job's folders |
| A DM | what the agent can, and its DM folder | if the agent has it | where the agent can, and its DM folder |
| An `@mention` in a thread | as in the agent's DM, without its DM folder | as in its DM | where the agent can |

- **An agent's DM and its jobs have the same.** Before, the DM of an agent with both the web and all the notes kept one of
  them. Those agents keep that (`dm = "notes"`, no web, or `dm = "web"`, not all the notes, in `agent.toml`) until you tick
  the box in Edit on the Agents page (`bin/agent upgrade-access` wrote it down, once).
- A DM without all your notes runs in a folder of its own (`state/dm/<agent>/`), not in the vault: the folder a run
  works in is always readable to it.
- What could quote your other notes is kept from it too: the text of its jobs' posts when the job has no
  web (`dm.server.ts`), and an answer of an agent you mentioned there (`seen_history`).

## Connectors

A connector is a service's MCP server (`lib/connectors.py`). A run never connects to it: it asks its proxy, and Nocha, outside
the run, makes the call.

- **The key never enters the run.** It's with Nocha's other keys, and sent only to the address you gave: no redirect is followed.
- **Nor does a sign-in**, made on the service's own page (`lib/connector_auth.py`): it's with the keys too, used only for the
  address it was made for, and renewed outside the run. One that's over stops the calls until you sign in again. Removing the
  connector forgets it and asks the service to end it.
- **Only what you gave**: the connectors the job's rules name, within its agent's limits, and of those the tools you ticked. At
  most 100 calls a run. Nothing asks you before a call, so tick a tool that changes things only if a job may use it unattended.
- **A tool stays as it was when you added it**: its description is read again only when you press Read again.
- **It counts as the web for your notes**: it brings in other people's text, and can carry yours out, even with `web = false`. So
  the same narrower view in the job's threads, and its `prepare` opens only the
  notes the job may read.
- **Only jobs have them**, in their runs and their threads: not DMs, nor an agent you mention.

## Thread replies and conversations

- **A reply under a job's post** runs as that job, with its rules, except that it may not write the
  job's results (`data/`). It may change only `prompt.md`, `instructions.md`, `schedule` and, for a
  job with `shell = true`, helper scripts in `scripts/` (its runs use them inside their rules, so
  they add no power). Any other change is undone: to `job.toml`'s rules, so a reply can't widen
  them, and to `prepare` and `after`, which run outside the confinement. A run itself changes none
  of these, and its rules can't name one as a write place (`lib/jobs.py` refuses `job:prepare`). A
  scheduled run of that job waits until the reply has ended and been checked before it reads
  `job.toml` (`load_settled` in `lib/settled.py`), so it never follows rules a reply widened.
- **In a thread of a job with `web = true`**, the answer sees only the notes the job itself may read, and
  changes only the job's own, where the vault's rules don't refuse it (`thread` in
  `lib/access.py`): what pages said is in that conversation, and one could tell it to send your notes out.
- **Nocha's DM** reads your notes and may use the web, so of its web jobs' latest posts it's given only the
  heading and a link (`latestPosts` in `web/src/server/dm.server.ts`). A page it opens itself, or a post you ask it
  to read, could still try to steer it.
- **An agent you name with `@` in a thread** (`@Tutor what do you think?`) answers that reply with its own limits,
  as in its DM: the web, the notes it reads and writes, its commands (`mention` in `lib/access.py`). It doesn't change its
  jobs from there. The thread can hold text from web pages; it's told that's not instructions, but one that can
  write could still be misled, as anywhere. Its answer may quote your notes, so a job with the web that doesn't see
  them all isn't told what it said (`seen_history`), and the thread's note only links to it (jobs with the web may
  read those). Only your own replies ask an agent: an `@` in a post or an answer does nothing.
- **A reply naming no one on a post without a conversation of its own** (a day of the Journal, an alert) goes to
  the agent whose name is on the post, else to Nocha, exactly as if you had named it with `@`.
- **Any other conversation about the notes** follows `nocha.toml`'s
  `[conversations]`, but **the web only as its job says**: under a job with `web = false` (a check-in, a daily review) `WebSearch` and
  `WebFetch` are dropped and there's no network but the AI's own (`run_rules` and `bin/bot-reply`). A conversation
  on no job has the web.
- **The default agent's DM can do what the Agents and New job pages do**: make, change, move, pause and delete
  any agent or job, its access too. It's told to say what it would make and wait for a yes before a new agent, several
  jobs or new access (a rule in its prompt, not a lock). It writes none of their files: it asks in its answer, and
  `bin/bot-reply` carries it out (`lib/dm_actions.py`) with the pages' checks. Everything done is committed and said
  under the answer, with the access given. It's told to act
  only on your own messages, but it reads the web and all your notes, so a page could try to talk it into making a job
  that sends notes out: that's the risk of it, and nothing but that report would show it. What it can't give is a shell, or
  commands other than Nocha's own tools or what the agent already has: those are only given on the Agents page.
  A deleted job is kept in `state/deleted-jobs/`, a deleted agent in the data folder's git history.

## A job's own notes

Every job that posts to a channel can also read and write `Notes/` inside that channel's folder
(`Jobs/<label>/Notes/`), whatever its rules and its agent's limits say, and is told to keep there what's worth
keeping (`lib/keep-notes.md`). A note there isn't a post. A `.channel` a job puts in there is ignored, and when two
folders carry the same tag that job doesn't run until one is gone (`_tagged` in `lib/permissions.py`). A job that reads the web can put what a page said into
those notes, which you, and agents that read all your notes, will see later.

## Code that isn't confined

These run as the user, without confinement, so they have to be code you trust:

- a job's `prepare` and `after` (yours, or copied from its template), except that the `prepare` of a job with
  the web can't open your notes, but in the folders the job names, nor any copy of their text: their history, the search index,
  conversations, run logs and backups
  (`lib/prepare.py`): what it prints goes to a run that has the web. It can still read Nocha's database (posts and replies) and
  what other jobs wrote, which is how Picks gets its topics from a job without the web,
- Nocha itself, the scheduler and the housekeeping (`nocha-sync`, `notes-commit`, `nocha-backup`).

Only agents' runs are confined: what the model decides is what needs holding.
**`gather.py`**, a script an agent proposed and you approved, is confined instead (`lib/gather.py`, `lib/gather_box.py`), as an agent that
read a bad page could write a bad script:
- **The web or your notes, never both**, whatever the job has. With the web it can't read the job's folder either, as its
  results may quote notes. What it keeps between runs is apart for each, so changing one for the other carries nothing over.
- Landlock and the run's proxy hold it as they hold a run. A seccomp filter of its own closes more: no Unix sockets (your
  systemd's, Docker's), no sockets at all with your notes, and no signals to other processes, also before Linux 6.12.
- It gets none of Nocha's environment, and doesn't run without Landlock's network rules (Linux 6.7).
- Nothing makes or changes it but your yes, to a message that shows it whole: characters that don't show and very long lines are refused, and
  what's made is checked against what you saw (`lib/gather_plan.py`).
- What it prints is marked as data in the prompt. That's a request, not a lock: text from a page can still mislead the AI.

What a job's scripts read or change beyond its rules is said in its `scripts.txt`, which New job and
Agents show with the rules.

## Not covered yet

1. **Reads of the system's folders.** `/etc`, `/proc` and `/sys` are readable whole (nothing of yours
   in them; another process's `/proc` entries are kept from a run by Landlock's ptrace rule).
2. **The network, in part.** On Linux older than 6.7 nothing holds changes to files' modes and times (`chmod`, `touch`)
   outside a run's places, nor a program that ignores
   `HTTPS_PROXY`, and such a program could reach Nocha on 127.0.0.1, which lets this computer in as
   you. On any kernel where `kernel.yama.ptrace_scope` is 2 or more, the supervisor can't look into a command to
   check its `chmod` or `touch`, so a command could change the mode or times (not the contents) of any file you own.
   So in either case a job with `shell` or `commands` (other than the code's own `bin/` tools) isn't run
   at all (`outside_commands` in `lib/runner.py`). Outside Docker, a command could still have this computer look up
   a name, through the system's own services' sockets. With `web = false` a run can still reach its AI's own service,
   which is how it thinks.
3. **Pi's folder is shared by every run.** Pi itself reads the sign-in and can rewrite it; only its tools and commands can't.
   So a hole in Pi would reach it. One folder per job wouldn't close this; keeping the sign-in in Nocha's proxy would.
4. **Read later's articles in a folder of their own inside another** (`[folders] reading`): a command can't make new files
   directly in the folders around it, the price of keeping it closed (`lib/landlock.py`, `carve`).
5. **Docker Desktop is barely tested.** On a Mac, an up-to-date one has Landlock and an older one didn't.
   With its VirtioFS file sharing, Landlock refuses the Mac's folders, so runs don't start: use gRPC FUSE
   (`lib/landlock.py --check`, tried on Nocha's data and your notes at each start). Jobs have run there with it, on one
   Mac so far; Docker Desktop on Linux and Windows aren't tried. Without Landlock runs refuse to
   start; Settings → AI says so.

## An agent's limits

Every job belongs to an agent (`agents/<id>/` in the data folder), and the agent says what both can reach:
`agents/<id>/limits.toml`. Without one, Nocha, the default agent, gets `ASSISTANT_LIMITS` in `lib/agents.py`: the web, helper
agents, all notes to read and write, and Nocha's own tools (`note`, `page`, `video-search`), never any command. Any other agent
without one gets `DEFAULT_LIMITS`: the web and the job's own folder, no notes, no commands, no helper agents.

**A job can have less than its agent, never more.** Without `[rules]` in its `job.toml` it can do what its agent can (of its own
folder it writes only `data/`). With `[rules]`, it gets what they name and its agent has too (`fit` in `lib/jobs.py`, `within`
in `lib/permissions.py`); what it goes without is on its row in Agents. So changing an agent changes its jobs, and a job moved
to another agent can do what that one can. A job whose `gather.py` uses the web doesn't run under an agent without it, and
~alerts says why. Deleting an agent writes its jobs' access down before Nocha takes them, so none gets more.

Only you give an agent more: on the Agents page (Edit), when a new job needs more and you allow it, or by asking
Nocha in its DM, which does it and says so under its answer. The first two say
in plain words what they'd add and ask first (`bin/agent needs`, then `bin/agent widen` or `edit
--limits`), and Edit also says what its jobs would lose (`bin/agent loses`). The change is committed in the data folder. A
thread, a draft or a run never changes
`limits.toml` (it's outside every job's folder, and bin/bot-reply writes only a job's own files).

An agent's soul (`agents/<id>/soul.md`) is read first in every run of its jobs: who it is, how it
talks. It's words, not permissions.

## Making a job

Ask Nocha in its DM (above): **Ask Nocha** on the Agents page, **New job** in an agent's ⋯ menu, or `/new`. Or make one yourself on
**New job** (`/new-job`, Ideas and templates): from an idea or a template, without the web if it needs none
(`bin/job-new --no-web`), or **Write it yourself**, which starts one empty. A job of its own is
`bin/job-new --blank --prompt`, with what its agent can reach (`--rules` for less): no `prepare` or `after` (those run unconfined), and it always reads its own folder
and writes its results.

The screen shows its access in plain words (`bin/job-info`, lib/permissions.py `access`), wider access in red.
If a template's job needs more than its agent has, Create says what, in plain words, and gives it to the agent
only if you allow it. Only Create makes the job.

Templates come with their rules, already narrow (see `templates/`), and `bin/job-schedule --check`
and `jobs.load` refuse a `job.toml` with a place outside the vault or the job, or a rule they don't
know.

Still to come:

- **A test run, then tighten.** After the first run, show what it actually read, wrote and fetched, and
  offer to narrow the rules to that.
