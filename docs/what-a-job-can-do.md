# What a job can do, and what stops it

A job is Claude Code running on its own, on a schedule, with nobody watching. It reads web pages that
anyone could have written, so it has to be assumed that one day a page will tell it to do something
else. This page says what a job is allowed to do, what actually enforces each part, and what isn't
covered yet. A job's rules are only worth what enforces them.

Nocha supports **Claude Code only**, for now. Other agents (Codex, OpenCode…)
may come later, each with its own rules; nothing below is promised for them.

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
```

- `job` is the job's own folder, `job:data` its results, `notes:<folder>` a folder of the vault,
  `notes` the whole vault.
- Anything not listed is refused. Claude runs with `--permission-mode dontAsk`, so a refusal is never
  turned into a question that nobody is there to answer.
- No MCP servers, plugins or tools from your own Claude setup reach a job (`--strict-mcp-config`, and
  the rules are passed with `--settings`, not read from a folder).

## Two locks, not one

Each rule is enforced twice where it can be:

1. **Claude Code's permissions** (`lib/jobs.py` `permissions`, `lib/claude_run.py` `strict_args`). This
   covers Claude's own tools: Read, Edit, Write, WebFetch, Bash and the rest. It's precise (one folder,
   one command), but it's Claude Code checking itself.
2. **The operating system**, which holds whatever Claude runs, including shell commands and programs
   they start:
   Each run is confined with Landlock (`lib/landlock.py`, `landlocked` in `lib/claude_run.py`):
   - **Writes**: only the job's `write` places, Claude's folder, its own sessions' folder and a
     temporary folder of its own, removed after the run. Never, even inside a write place, what is run
     later without confinement: `.git`, `.obsidian` and `.claude` folders (git hooks and config,
     Obsidian plugins, Claude Code hooks), nor, when it may write its whole job folder, the job's
     `job.toml`, `prompt.md`, `instructions.md`, `prepare` and `after` (`PROTECTED` in
     `lib/claude_run.py`). The vault's `.claude` is made if it's missing, so a run can't make one.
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
   - **Secrets**: a run's environment has none: not the `.env`'s names (push keys, the voice key), nor
     anything named like a key, token or password, nor your ssh or gpg agent or the user bus.
   - **Signals** (Linux 6.12 or later): it can't signal processes outside its confinement (Nocha, the
     scheduler, other runs).
   - **Time and memory**: it's stopped, with everything it started, after its time or when all of it
     together uses more than 3 GB (`NOCHA_RUN_MEMORY`, in MB): everything in its session, so a process
     that starts a session of its own (`setsid`) escapes both. The container's own limit
     (`mem_limit` in `compose.yml`, 6 GB) holds that too, and when it's reached the kernel ends a run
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
settings (hooks), `CLAUDE.md`, plugins, skills, agents and other projects' memory, which are read by
**every** Claude Code session, including your own interactive ones, unconfined. A run that could
write there could escape its confinement through your next session.

- **Docker:** Landlock can't make part of a writable folder read-only, so file ownership does it: in
  the image, `~/.claude` is like `/tmp` (anyone adds files, only an entry's owner may change or remove
  it) and the config entries belong to root. A run can add a lock file; it can't change a setting.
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

## Thread replies and conversations

- **A reply under a job's post** runs as that job, with its rules, except that it may not write the
  job's results (`data/`). It may change only `prompt.md`, `instructions.md`, `schedule` and, for a
  job with `shell = true`, helper scripts in `scripts/` (its runs use them inside their rules, so
  they add no power). Any other change is undone: to `job.toml`'s rules, so a reply can't widen
  them, and to `prepare` and `after`, which run outside the confinement. A run itself changes none
  of these, and its rules can't name one as a write place (`lib/jobs.py` refuses `job:prepare`). A
  scheduled run of that job waits until the reply has ended and been checked before it reads
  `job.toml` (`load_settled` in `bin/job-session`), so it never follows rules a reply widened.
- **A conversation with Claude about the notes** follows the vault's own rules
  (`<vault>/.claude/settings.json`), whichever job it started on, but **the web only as its job
  says**: under a job with `web = false` (a check-in, a daily review) the vault's `WebSearch` and
  `WebFetch` are dropped and there's no network (`strict_args` and `bin/bot-reply`). Claude in the
  Nocha, on no job, has the vault's.

## Code that isn't confined

These run as the user, without confinement, so they have to be code you trust:

- a job's `prepare` and `after` (its own scripts, or its template's),
- Nocha itself, the scheduler and the housekeeping (`nocha-sync`, `notes-commit`, `nocha-backup`).

Only Claude runs are confined: what the model decides is what needs holding.

## Not covered yet

1. **Reads of the system's folders.** `/etc`, `/proc` and `/sys` are readable whole (nothing of yours
   in them; another process's `/proc` entries are kept from a run by Landlock's ptrace rule).
2. **The network, in part.** On Linux older than 6.7 nothing holds a program that ignores
   `HTTPS_PROXY`, and such a program could reach Nocha on 127.0.0.1, which lets this computer in as
   you: so there a job with `shell` or `commands` (other than the code's own `bin/` tools) isn't run
   at all (`outside_commands` in `lib/claude_run.py`). UDP isn't held at all, so a run with a shell can
   send data out over it (name lookups, or any UDP address). With `web = false` a run can still reach
   Claude's own service, which is how it thinks.
3. **Claude's folder is shared by every run.** A run can read what other sessions left in it (the
   copies of notes Claude keeps before an edit, its debug logs and to-do lists) and the sign-in itself,
   and add new files there (only the config entries the image makes are root's). A run with `web =
   true` could send them out. Each job with a Claude folder of its own, sharing only the sign-in, is
   the fix.
4. **Landlock on Docker Desktop (Mac, Windows) isn't known yet.** Without Landlock runs refuse to
   start; Welcome says so.

## Making a job

Nocha's **New job** (`/new-job`, Schedule's New job, `/new`).
`bin/job-draft` asks Claude, with **no tools** (`--tools ""`), to pick a template and fill in its
name, times and instructions: a draft can only be one of the templates, so it can't give a job rules
of its own. It may narrow them: it says whether each run needs the web, and a job that works from the
notes alone is made without it (`bin/job-new --no-web`); it can't give the web to a template without
it. The screen shows the template's access in plain words (`bin/job-info`, lib/jobs.py
`access`), wider access in red, and only Create makes the job (`bin/job-new --when`). Not yet: jobs
that fit no template, editing a job's rules from the screen, the narrowing after the first run.

Still to come. The rules are only as good as what people put in them, so making a job has to make the narrow choice
the easy one:

- **Say what it should do, in words.** Claude drafts `job.toml` and the prompt, starting from the
  narrowest rules that would work: no shell, its own folder, the web only if it needs it.
- **See its access in plain words before anything is saved**: "Can read: its own folder, your notes
  in Study/. Can write: its results, your notes in Study/. Web: yes. Commands: none." Folders are
  picked from the vault's tree, never typed. Wider access (`shell`, the whole vault) is shown in red
  with what it means.
- **A draft can't approve itself.** Nothing is saved until you press Save on what you saw.
- **A test run, then tighten.** After the first run, show what it actually read, wrote and fetched, and
  offer to narrow the rules to that.
- **Templates come with their rules**, already narrow (see `templates/`).
- `bin/job-schedule --check` and `jobs.load` refuse a `job.toml` with a place outside the vault or the
  job, or a rule they don't know.
