# What a job can do, and what stops it

A job is Claude Code running on its own, on a schedule, with nobody watching. It reads web pages that
anyone could have written, so it has to be assumed that one day a page will tell it to do something
else. This page says what a job is allowed to do, what actually enforces each part, and what isn't
covered yet. A job's rules are only worth what enforces them.

A job can also run on pi, held to the same rules: what differs is in [Runs on pi](#runs-on-pi). The rest
of this page describes Claude Code. Nocha runs no other agents (Codex, OpenCode…).

## A job's rules

Every job has a `job.toml`, and its `[rules]` are the whole list of what it may do:

```toml
[rules]
web = true                 # web search and fetching pages
agents = false             # Claude starting sub-agents
shell = false              # any shell command (true), or only these:
commands = []              # e.g. ["bin/fetch-results"]
read = ["job", "notes:Study"]          # where it may read
write = ["job:data", "notes:Study"]    # where it may write
calendar = false                       # today's events (titles and times); with web = true, a risk (below)
```

- `job` is the job's own folder, `job:data` its results, `notes:<folder>` a folder of the vault,
  `notes` the whole vault.
- Anything not listed is refused. Claude runs with `--permission-mode dontAsk`, so a refusal is never
  turned into a question that nobody is there to answer.
- No MCP servers, plugins or tools from your own Claude setup reach a job (`--strict-mcp-config`, and
  the rules are passed with `--settings`, not read from a folder).

## Two locks, not one

Each rule is enforced twice where it can be:

1. **Tool permissions**. `lib/permissions.py` builds the job's tool rules. The runner combines them
   with the restrictions for this conversation in `run_rules`. Pi receives the resulting allow and
   deny lists directly. `lib/pi_run.py` resolves paths and commands for `lib/pi-rules.ts`, which
   checks tool calls. Helper agents inherit those restrictions.
2. **The operating system** confines each run, including shell commands and programs they start.
   Each run is confined with Landlock (`lib/landlock.py`, `landlocked` in `lib/runner.py`):
   - **Writes**: only the job's `write` places, Claude's folder, its own sessions' folder and a
     temporary folder of its own, removed after the run. Never, even inside a write place, what is run
     later without confinement: `.git`, `.obsidian` and `.claude` folders (git hooks and config,
     Obsidian plugins, Claude Code hooks), nor, when it may write its whole job folder, the job's
     `job.toml`, `prompt.md`, `instructions.md`, `prepare` and `after` (`PROTECTED` in
     `lib/runner.py`). The vault's `.claude` is made if it's missing, so a run can't make one.
     In a folder inside the vault Landlock can't refuse a new `.git`, `.obsidian` or `.claude`: one a run
     makes there is moved to the data folder's `state/set-aside/` when the run ends (`set_aside`), so it's
     there only while the run goes (or if the runner itself is killed).
     A place that is a link (`notes:Daily` pointing elsewhere) is refused, and links in a place
     aren't granted: Landlock holds where a path really is, so a link could widen it.
   - **Reads**: only the job's `read` and `write` places, its own folder, the system's folders
     (`/usr`, `/etc`, …: `SYSTEM_READ`), the code's `bin/`, `lib/` and `templates/`, `nocha.toml`, Claude's
     folder (not other projects' sessions) and where Claude, Node, Python, git and the job's `commands`
     are installed. Not your home folder, the data folder's `.env` or database, other jobs, or notes
     outside its places. A tool installed somewhere else: `NOCHA_RUN_READ` (folders, `:` between them).
   - **The network** (Linux 6.7 or later): it may connect only to its own proxy (`lib/netproxy.py`, one
     per run, in the process that starts it; the run finds it through `HTTPS_PROXY`, which Claude Code,
     curl, Python and most tools follow). With `web = true` the proxy lets it reach public addresses on
     ports 80 and 443 (`NOCHA_RUN_PORTS`); with `web = false` only Claude's own service (anthropic.com,
     claude.ai, claude.com). Never this machine, the local network or the tailnet, so never Nocha,
     whichever address it's reached at. What it refused is in the run's log (`"refused"`).
     Nor through Nocha: pictures from the web in what a job with `web = false` posts wait for your tap,
     and its links get no preview (`web/src/server/message-view.server.ts` `loadsWeb`).
   - **Secrets**: a run's environment has none: not the `.env`'s names (push keys, the voice key), nor
     anything named like a key, token or password, nor your ssh or gpg agent or the user bus.
   - **Signals** (Linux 6.12 or later): it can't signal processes outside its confinement (Nocha, the
     scheduler, other runs).
   - **Time and memory**: it's stopped, with everything it started, after its time or when all of it
     together uses more than 3 GB (`NOCHA_RUN_MEMORY`, in MB). When it ends, what it left running ends too.
     Everything is found by who started it, so a session of its own (`setsid`) escapes none of this
     (`Started` in `lib/runner.py`); only if Nocha's own runner is killed outright can something be left.
     The container's own limit (`mem_limit` in `compose.yml`, 6 GB) holds too, and when it's reached the kernel ends a run
     first, never Nocha (runs have the highest `oom_score_adj`).

| Rule | Claude's permissions | The operating system |
| --- | --- | --- |
| `write` | ✅ | ✅ (Landlock) |
| `read` | ✅ | ✅ (Landlock; plus the system's and the program folders) |
| `web` | ✅ (WebSearch, WebFetch) | ✅ on Linux 6.7 or later (Landlock and its proxy; UDP stays open) |
| `shell`, `commands` | ✅ | ❌ the operating system doesn't know what a command is |
| `agents` | ✅ | (no need: sub-agents are Claude too) |

So **a job without `shell`** is held by both locks for everything it does: Claude's tools are the only
way it acts. **A job with `shell = true` or `commands`** is held by the operating system's lock for
what it writes, reads and reaches on the network, but not for which commands it runs.

## Claude's own folder (`~/.claude`)

A run needs to write in Claude's folder: its session (so a thread reply can resume it), Claude's
working state, and the sign-in (a token refresh rewrites it). But the same folder holds Claude's
settings (hooks), `CLAUDE.md`, `rules/`, plugins, skills, agents and other projects' memory, which are read by
**every** Claude Code session, including your own interactive ones, unconfined. A run that could
write there could escape its confinement through your next session.

Landlock can't make part of a writable folder read-only, so file ownership does it: in
the image, `~/.claude` is like `/tmp` (anyone adds files, only an entry's owner may change or remove
it) and the config entries belong to root (`remote-settings.json` and `.config.json`, which Claude Code also
obeys when they're there, among them). A run can add a lock file; it can't change a setting.
Sessions and memory (`projects/`) are a link, root's, to a folder outside `~/.claude` (the data
folder's `state/claude-projects`), and Landlock goes by where a path really is: a run writes its
own project folder there and no other job's. `docker/start` refuses to start if any of this isn't
so.

## Your Claude and Nocha's Claude are separate

- Nocha signs in to Claude on its own: its sign-in lives in the container's own
  volume (`/home/node/.claude`, e.g. `nocha-claude`), never your computer's `~/.claude`. You can be
  signed in with one account on your computer and another in Nocha; signing in or out in one
  doesn't touch the other. Nocha's jobs never see your own settings, memory, plugins or other
  projects. Don't mount your own `~/.claude` into the container.

## Runs on pi

A job or conversation on pi ([Write a job](writing-a-job.md)) is confined the same way. pi's sign-in is
in its own volume (`/home/node/.pi/agent`), whose config is root's, and a pi run loads no extensions,
skills or context files but Nocha's. `lib/pi-rules.ts` holds the run's allow and deny lists and keeps
pi's file tools out of its folder. A run with `shell = true` can read pi's sign-in with a command, as
a Claude run with a shell can read Claude's. With `web = false`, a run reaches only its provider's own
addresses (`lib/pi_run.py`); on a server of your own, only its chat, through the proxy
(`lib/local_model.py`). Its conversations are kept in the data folder's `state/pi-sessions/`, and
a run sees only those of its own folder.

## Notes and the web

**Each job and agent can do only what you gave it.** You say what you want; Nocha drafts the access that needs,
and says it before giving an agent any it doesn't have. `lib/access.py` decides what each run and conversation reaches
from there; the runs' rules, the OS confinement and the page in Nocha (**Agents → What agents can reach**) follow it.

**The web together with private notes is a risk you choose.** A web page can hold text that tells an agent what to
do, and one with both could be told to send your notes out. It isn't refused. `risk` in `lib/permissions.py` says it in
red before the job is made and on its row in Agents, when a job with the web gets all your notes, your calendar or a
private folder: your daily notes, `People/`, `DMs/`, `Archive/`, `Jobs/`, or what `private` in `nocha.toml` lists.
What you didn't choose never has both. To avoid it, use two jobs ([writing a job](writing-a-job.md)).

| | Reads notes | Web | Writes notes |
|---|---|---|---|
| A job's run | the folders the job names; without the web, also what its `prepare` hands it | if the job allows it | where the job says |
| A reply under a job without the web | all | no | where the vault's rules allow |
| A reply under a job with the web | the job's folders | yes | the job's folders |
| A reply under a project agent's job without the web | the job's and the agent's folders | no | where the job or the agent may |
| A DM, agent without the web | all | no | where its limits allow, and its DM folder |
| A DM, agent with the web | the folders in its limits, and its DM folder | yes | the same |
| An `@mention` in a thread | as in the agent's DM | as in its DM | where its limits allow |
| Nocha's DM, or an agent's you gave both | all | yes | where the vault's rules allow |

- An agent whose limits have the web and all the notes keeps the notes in its DM, unless you choose the
  web (`dm = "web"` in its `agent.toml`) or both (`dm = "both"`): Edit on the Agents page.
- A DM with the web and not all your notes runs in a folder of its own (`state/dm/<agent>/`), not in the vault: the folder a run
  works in is always readable to it.
- What could quote your other notes is kept from it too: the text of its jobs' posts when the job has no
  web (`dm.server.ts`), and an answer of an agent you mentioned there (`seen_history`).

## Thread replies and conversations

- **A reply under a job's post** runs as that job, with its rules, except that it may not write the
  job's results (`data/`). It may change only `prompt.md`, `instructions.md`, `schedule` and, for a
  job with `shell = true`, helper scripts in `scripts/` (its runs use them inside their rules, so
  they add no power). Any other change is undone: to `job.toml`'s rules, so a reply can't widen
  them, and to `prepare` and `after`, which run outside the confinement. A run itself changes none
  of these, and its rules can't name one as a write place (`lib/jobs.py` refuses `job:prepare`). A
  scheduled run of that job waits until the reply has ended and been checked before it reads
  `job.toml` (`load_settled` in `bin/job-session`), so it never follows rules a reply widened.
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
- **Any other conversation with Claude about the notes** follows the vault's own rules
  (`<vault>/.claude/settings.json`), but **the web only as its job says**: under a job with `web = false` (a check-in, a daily review) the vault's `WebSearch` and
  `WebFetch` are dropped and there's no network (`run_rules` and `bin/bot-reply`). Claude in
  Nocha, on no job, has the vault's.
- **The default agent's DM can do what the Agents and New job pages do**: make, change, move, pause and delete
  any agent or job, its access too. It's told to say what it would make and wait for a yes before a new agent, several
  jobs or new access (a rule in its prompt, not a lock). It writes none of their files: it asks in its answer, and
  `bin/bot-reply` carries it out (`lib/dm_actions.py`) with the pages' checks. Everything done is committed and said
  under the answer, with the access given and the warning when that's the web with private notes. It's told to act
  only on my own messages, but it reads the web and all my notes, so a page could try to talk it into making a job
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
  the web can't open your notes, their history or their search index, but in the folders the job names
  (`lib/prepare.py`): what it prints goes to a run that has the web. It can still read Nocha's database and
  what other jobs wrote, which is how Picks gets its topics from a job without the web,
- Nocha itself, the scheduler and the housekeeping (`nocha-sync`, `notes-commit`, `nocha-backup`).

Only Claude runs are confined: what the model decides is what needs holding.
What a job's scripts read or change beyond its rules is said in its `scripts.txt`, which New job and
Agents show with the rules.

## Not covered yet

1. **Reads of the system's folders.** `/etc`, `/proc` and `/sys` are readable whole (nothing of yours
   in them; another process's `/proc` entries are kept from a run by Landlock's ptrace rule).
2. **The network, in part.** On Linux older than 6.7 nothing holds a program that ignores
   `HTTPS_PROXY`, and such a program could reach Nocha on 127.0.0.1, which lets this computer in as
   you: so there a job with `shell` or `commands` (other than the code's own `bin/` tools) isn't run
   at all (`outside_commands` in `lib/runner.py`). UDP isn't held at all, so a run with a shell can
   send data out over it (name lookups, or any UDP address). With `web = false` a run can still reach
   Claude's own service, which is how it thinks.
3. **Claude's folder is shared by every run.** A run can read the sign-in, and add new files there
   (only the config entries the image makes are root's); a run with `web = true` could send the
   sign-in out. What a session leaves there (copies of files before an edit, debug logs, to-do lists,
   shell snapshots) is removed when its run ends (`clean_leftovers` in `lib/runner.py`), so a run
   finds no other job's notes there, only what runs going at the same time have; transcripts stay
   (`projects/`, each run only its own). One folder per job would close the rest; Nocha keeps one.
4. **Docker Desktop is barely tested.** On a Mac, an up-to-date one has Landlock and an older one didn't.
   With its VirtioFS file sharing, Landlock refuses the Mac's folders, so runs don't start: use gRPC FUSE
   (`lib/landlock.py --check`, tried on Nocha's data and your notes at each start). Jobs have run there with it, on one
   Mac so far; Docker Desktop on Linux and Windows aren't tried. Without Landlock runs refuse to
   start; Settings → AI says so.

## An agent's limits

Every job belongs to an agent (`agents/<id>/` in the data folder), and the agent sets the most its
jobs may do: `agents/<id>/limits.toml`, the same keys as a job's `[rules]`. Without one, Nocha,
the default agent, gets `ASSISTANT_LIMITS` in `lib/agents.py`, so any template, gallery idea or job of
your own fits it: the web, helper agents, all notes to read and write, and Nocha's own tools (`note`,
`page`, `video-search`), never any command. Any other agent without one gets `DEFAULT_LIMITS`: the
web and the job's own folder, no notes, no commands, no helper agents. `jobs.load` refuses a job whose rules ask for more
(`check_limits`: a place outside the agent's, a command it doesn't list, the web, any command or helper
agents it doesn't allow), so the scheduler doesn't run it and posts why to ~alerts; moving a job to
an agent it doesn't fit is refused, and so are limits narrower than a job of the agent.

Only I widen limits: on the Agents page (Edit), when a new job needs more and I allow it, or by asking
Nocha in its DM, which does it and says so under its answer. The first two say
in plain words what they'd add and ask first (`bin/agent needs`, then `bin/agent widen` or `edit
--limits`), and the change is committed in the data folder. A thread, a draft or a run never changes
`limits.toml` (it's outside every job's folder, and bin/bot-reply writes only a job's own files).

An agent's soul (`agents/<id>/soul.md`) is read first in every run of its jobs: who it is, how it
talks. It's words, not permissions.

## Making a job

Ask Nocha in its DM (above): **Ask Nocha** on the Agents page, **New job** in an agent's ⋯ menu, or `/new`. Or make one yourself on
**New job** (`/new-job`, Ideas and templates): from an idea or a template, without the web if it needs none
(`bin/job-new --no-web`), or **Write it yourself**, which starts one empty. A job of its own is
`bin/job-new --blank --rules --prompt`: no `prepare` or `after` (those run unconfined), and it always reads its own folder
and writes its results.

The screen shows its access in plain words (`bin/job-info`, lib/permissions.py `access`), wider access in red.
If the job needs more than its agent allows, Create says what, in plain words, and widens the agent
only if I allow it. Only Create makes the job.

Templates come with their rules, already narrow (see `templates/`), and `bin/job-schedule --check`
and `jobs.load` refuse a `job.toml` with a place outside the vault or the job, or a rule they don't
know.

Still to come:

- **A test run, then tighten.** After the first run, show what it actually read, wrote and fetched, and
  offer to narrow the rules to that.
