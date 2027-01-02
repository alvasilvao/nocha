# What a job can do, and what stops it

A job is an AI agent running on its own, on a schedule, with nobody watching. It reads web pages that
anyone could have written, so it has to be assumed that one day a page will tell it to do something
else. This page says what agents and their jobs can reach, what holds them there, and what isn't
covered yet.

Every job and conversation runs on [Pi](https://github.com/earendil-works/pi), with the AI you chose
([Write a job](writing-a-job.md#the-ai-a-job-runs-on)). Nocha runs no other agents (Claude Code, Codex, OpenCode…).

## What every agent can reach

There's nothing to set: every agent, also one you make later, reaches the same, in its DM, when you name it with `@`, under a
job's post and in its jobs' runs. `lib/access.py` decides it, and the page in Nocha (**Agents → What agents can reach**) shows it.

- **All your notes**, to read, write and make.
- **The web**: search, and pages on public addresses. A page comes as markdown (`lib/page-text.mjs`): the article, or all
  but the menus when the page is a list. A long one comes in parts, and the agent is told so. PDFs and other files aren't read.
- **Every connector** in Settings → Connectors, with the tools you ticked ([below](#connectors)).
- **Nocha's own tools** (`note`, `page`, `video-search`) and helper agents.

Never your keys and sign-ins, Nocha's own files, the history of your notes, or the rest of your computer.

**The risk you take with this:** a web page can hold text that tells an agent what to do, and an agent with your notes and the
web could be told to send your notes out. It's told not to follow such text (`lib/every-run.md`, in every run), but that's a request, not a lock. The history of your notes
undoes a change to them; nothing undoes what was sent.

A few things are off until you write them in a file:

```toml
# job.toml
[rules]
calendar = true             # today's events (titles and times) in the job's prompt
commands = ["cargo"]        # programs on this computer its runs may use
write = ["job:scratch"]     # a folder of the job's own to work in, besides data/
connectors = ["github"]     # in its runs, also the ticked tools of this one that change things
shell = false               # true: any command
```

`agents/<id>/limits.toml` takes `commands` and `shell` too, for all an agent does. Other keys from before (`web`, `read`, …)
are accepted and change nothing. No extensions, plugins or skills of your own reach a run: it loads only Nocha's.

## Two locks, not one

What an agent can't reach is held twice where it can be:

1. **Tool permissions**. `lib/permissions.py` builds the job's tool rules. The runner combines them
   with the restrictions for this conversation in `run_rules`. Pi receives the resulting allow and
   deny lists directly. `lib/pi_run.py` resolves paths and commands for `lib/pi-rules.ts`, which
   checks tool calls. Helper agents inherit those restrictions.
2. **The operating system** confines each run, including shell commands and programs they start.
   Each run is confined with Landlock (`lib/landlock.py`, `landlocked` in `lib/runner.py`):
   - **Writes**: only your notes, the job's own places, Pi's folder, its own sessions' folder and a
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
   - **Reads**: only your notes, the job's own folder, the system's folders
     (`/usr`, `/etc`, …: `SYSTEM_READ`), the code's `bin/`, `lib/` and `templates/` and the packages that read web pages (`web/node_modules`), `nocha.toml`, Pi's
     folder, the conversations of the folder it works in, and where Pi, Node, Python, git and the job's `commands`
     are installed. Not your home folder, Nocha's keys or database, other jobs, or notes
     outside its places. A tool installed somewhere else: `NOCHA_RUN_READ` (folders, `:` between them).
   - **The network** (Linux 6.7 or later): it may connect only to its own proxy (`lib/netproxy.py`, one
     per run, in the process that starts it; the run finds it through `HTTPS_PROXY`, which Pi,
     curl, Python and most tools follow). The proxy lets it reach public addresses on
     ports 80 and 443 (`NOCHA_RUN_PORTS`), and for a model on a server of your own only its chat, which Nocha passes on
     (`lib/local_model.py`). Never this machine, the local network or the tailnet, so never Nocha,
     whichever address it's reached at. What it refused is in the run's log (`"refused"`).
     Plain TCP is its only way: UDP (so name lookups, which the proxy does), Multipath TCP and the rest are refused
     (`tcp_only` in `lib/landlock.py`). Landlock's rule is the proxy's port, whatever the address, so a process outside
     the confinement (`Supervisor`, same file) makes the run's TCP sockets and ties each to this computer's loopback:
     the same port on another computer is out of reach.
   - **Modes and times of files**: Landlock doesn't hold these, so the same process changes them for the run, only in
     its `write` places. Owners can't be changed, nor extended attributes used. On Linux 6.7 or later, as the network;
     not where the kernel forbids looking into another process (`kernel.yama.ptrace_scope` 2 or 3).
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

| What | Tool permissions | The operating system |
| --- | --- | --- |
| Writing outside its places | ✅ | ✅ (Landlock) |
| Reading outside its places | ✅ | ✅ (Landlock; plus the system's and the program folders) |
| Your network | ✅ (search and fetch) | ✅ on Linux 6.7 or later (Landlock, a seccomp filter with its supervisor, and its proxy) |
| `shell`, `commands` | ✅ | ❌ the operating system doesn't know what a command is |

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

## Connectors

A connector is a service's MCP server (`lib/connectors.py`). A run never connects to it: it asks its proxy, and Nocha, outside
the run, makes the call.

- **The key never enters the run.** It's with Nocha's other keys, and sent only to the address you gave: no redirect is followed.
- **Nor does a sign-in**, made on the service's own page (`lib/connector_auth.py`): it's with the keys too, used only for the
  address it was made for, and renewed outside the run. One that's over stops the calls until you sign in again. Removing the
  connector forgets it and asks the service to end it.
- **Only the tools you ticked**, at most 100 calls a run. Nothing asks you before a call. In a job that runs on its own, only those the service says
  change nothing, unless the job's `[rules]` name the connector: what another service sent or deleted often can't be undone.
- **A tool stays as it was when you added it**: its description is read again only when you press Read again.
- **It's like the web for your notes**: it brings in other people's text, and can carry yours out.

## Thread replies and conversations

- **A reply under a job's post** is answered by the job's agent, as in its DM, with the programs the job has too. Of the job's files it
  may change only `prompt.md`, `instructions.md`, `schedule` and, for a job with `shell = true`, helper scripts in `scripts/`.
  Any other change is undone: to `job.toml`'s rules, the job's results (`data/`), and `prepare` and `after`, which run
  outside the confinement. A run itself changes none of these. A scheduled run of that job waits until the reply has
  ended and been checked before it reads `job.toml` (`load_settled` in `lib/settled.py`).
- **A DM** is given only the heading and a link of its jobs' latest posts (`latestPosts` in `web/src/server/dm.server.ts`): their
  text can be what a page said. A page it opens itself, or a post you ask it to read, could still try to steer it.
- **An agent you name with `@` in a thread** (`@Tutor what do you think?`) answers that reply as in its DM. It doesn't change its
  jobs from there. The thread can hold text from web pages; it's told that's not instructions, but could still be misled.
  Only your own replies ask an agent: an `@` in a post or an answer does nothing.
- **A reply naming no one on a post without a conversation of its own** (a day of the Journal, an alert) goes to
  the agent whose name is on the post, else to Nocha, exactly as if you had named it with `@`.
- **Folders a conversation shouldn't change**: `read_only` in `nocha.toml`'s `[conversations]`, none at first.
- **The default agent's DM can do what the Agents and New job pages do**: make, change, move, pause and delete
  any agent or job. It's told to say what it would make and wait for a yes before a new agent or several
  jobs (a rule in its prompt, not a lock). It writes none of their files: it asks in its answer, and
  `bin/bot-reply` carries it out (`lib/dm_actions.py`) with the pages' checks. Everything done is committed and said
  under the answer. It's told to act
  only on your own messages, but it reads the web and all your notes, so a page could try to talk it into making a job
  that sends notes out: that's the risk of it, and nothing but that report would show it. What it can't give is a shell, or
  commands other than Nocha's own tools: those are only given by hand, in the files above.
  A deleted job is kept in `state/deleted-jobs/`, a deleted agent in the data folder's git history.

## A job's own notes

Every job that posts to a channel can also read and write `Notes/` inside that channel's folder
(`Jobs/<label>/Notes/`), and is told to keep there what's worth
keeping (`lib/keep-notes.md`). A note there isn't a post. A `.channel` a job puts in there is ignored, and when two
folders carry the same tag that job doesn't run until one is gone (`_tagged` in `lib/permissions.py`). A job that reads the web can put what a page said into
those notes, which you and your agents will see later.

## Code that isn't confined

These run as the user, without confinement, so they have to be code you trust:

- a job's `prepare` and `after` (yours, or copied from its template),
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

What a job's scripts read or change is said in its `scripts.txt`.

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
   a name, through the system's own services' sockets.
3. **Pi's folder is shared by every run.** Pi itself reads the sign-in and can rewrite it; only its tools and commands can't.
   So a hole in Pi would reach it. One folder per job wouldn't close this; keeping the sign-in in Nocha's proxy would.
4. **Read later's articles in a folder of their own inside another** (`[folders] reading`): a command can't make new files
   directly in the folders around it, the price of keeping it closed (`lib/landlock.py`, `carve`).
5. **Docker Desktop is barely tested.** On a Mac, an up-to-date one has Landlock and an older one didn't.
   With its VirtioFS file sharing, Landlock refuses the Mac's folders, so runs don't start: use gRPC FUSE
   (`lib/landlock.py --check`, tried on Nocha's data and your notes at each start). Jobs have run there with it, on one
   Mac so far; Docker Desktop on Linux and Windows aren't tried. Without Landlock runs refuse to
   start; Settings → AI says so.

## An agent's soul

An agent's soul (`agents/<id>/soul.md`) is read first in every run of its jobs: who it is, how it
talks. It's words, nothing more.

## Making a job

Ask Nocha in its DM (above): **Ask Nocha** on the Agents page, **New job** in an agent's ⋯ menu, or `/new`. Or make one yourself on
**New job** (`/new-job`, Ideas and templates): from an idea or a template, or **Write it yourself**, which starts one empty. A job of its own is
`bin/job-new --blank --prompt`: no `prepare` or `after` (those run unconfined), and it always reads its own folder
and writes its results.

Only Create makes the job.

`bin/job-schedule --check` and `jobs.load` refuse a `job.toml` with a place outside the vault or the job, or a rule they don't
know.
