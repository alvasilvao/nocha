# How Nocha works

What's in this repo and how the parts fit: the jobs, Nocha's web app (`web/`) and its features, with
the code behind each. To install it: [Install](install.md). To write a job: [Write a job](writing-a-job.md).

Conventions:
- Secrets go in Docker volumes, never in the space or in this repo.
- **Code here, data apart.** This repo is the code: `bin/`, `lib/`, `templates/`, Nocha (`web/`),
  the image (`docker/`). The installation's `NOCHA_SPACE` points to a folder containing the notes
  and a private `.nocha/` directory. Docker mounts the folder at `/notes` and the private directory
  at `/data` (`NOCHA_HOME`). A read-only mask covers `/notes/.nocha`. The internal Git repository holds the following.
  - `agents/<id>/` and `jobs/<name>/`: their agents and jobs (below). A change from a thread is committed there.
  - `state/`: Nocha's database (`nocha.db`), the notes as you last saw them (`notes-seen.db`), the search index, its outbox and replies, and
    Pi's conversations (`pi-sessions/`). Gitignored, as most of it can be made again. What can't, the nightly backup adds: a dump of the database, the conversations
    and the choices kept there (`keep_state` in `bin/nocha-backup`).
  - `logs/`: transcripts and run logs (gitignored).
  - `nocha.toml`: this install's settings: `notes`, the notes vault (`/notes` in the container), `hosts`, the
    names of your own Nocha answers to, `timezone`, the time zone jobs run in and the calendar is in (Settings → Profile
    writes it, and it's used at once; without it, the install's `TZ`), `reply`, what answers replies in threads (default
    `bin/nocha-reply`; `""` for a plain inbox), and `[folders]`, the vault's folders with a meaning
    (daily notes, their template, jobs' channels, your DM with Nocha; [install](install.md#how-the-folders-connect)). What threads and DMs may
    change in the notes is in `[conversations]`.
  - `instructions.md`: your own instructions for answers about the notes, once you change Nocha's (Settings → Instructions).
- **Outside the space:** the AI sign-ins (the volume `nocha-pi`, shared by every space of the install), Nocha's other keys (`nocha-secrets`: push, voice,
  web search, a model server of your own, calendar addresses), its Tailscale sign-in (`nocha-tailscale`, which Nocha itself never gets), a mirror of the notes'
  and the data folder's histories (`nocha_recovery`), the install's own `.env` and what browsers keep. The whole list, with what losing each
  means: [what isn't in your space](install.md#what-isnt-in-your-space).

## Jobs
The scheduler (`bin/nocha-scheduler --run`, in the container) starts each job at its `job.toml`'s times
with `bin/job-run <name>`, in the background: Pi runs headless with the job's prompt, saves a
markdown result in `data/`, and `bin/job-session` posts it to the job's Nocha channel. The whole run goes
through `bin/run-record`: its progress lines, with their times, go to the data folder's
`state/runs/<name>/`, and `state/runs/<name>.jsonl` gets a line per run (start, end, exit, result),
which is what Nocha's Agents page and About panel show (`bin/nocha-runs`). A run is stopped after
its job's `max_minutes` (and 15 minutes for its scripts). A run with no result exits with an error,
unless it saved `data/skipped.txt` (one line: why) to say there's nothing worth posting today: then
nothing is posted. Full transcripts of each run, for 30 days: `logs/<job>-<time>.jsonl` (in the data folder).

What each AI call used (a run, a reply, a DM, a draft) is a line in the data folder's `usage.jsonl`: whose it was, the
models, tokens and the cost at API prices, as Pi reports it (`lib/usage.py`; no text). Settings → Stats adds it
up per agent and per job. Expand a job to compare costs by model and open its run history for the selected period.
Each run counts once under its main model, including the cost of supporting models and of its helper agents. Pi does not report web searches: only runs
from before, on Claude Code, have those counts. On startup, Nocha adds roles and search counts from remaining transcripts.
When the main model is unknown, Stats groups the models used together and leaves their roles unknown. The History tab on the job shows all recorded runs.
Expand a run to see its engine, steps, token counts and cost per model. The nightly backup keeps these figures even
after the transcripts expire at 30 days. The record starts with
what the transcripts still there say (`bin/usage-import`). Helper agents a run starts aren't in it.

Result format (all jobs): `# title`, `## section`, `### n · item` with one or two short lines,
links as `[▶ Watch — channel, 2:15](url)`, `[Backup — …](url)` or `[Details — …](url)`.

A job is a folder, `jobs/<name>/` in the data folder, in one standard shape (`lib/jobs.py` reads it, `bin/job-config <name>`
shows it):
- `job.toml`: what it is, when it runs and what it may do:
  ```toml
  label = "Football"
  icon = "⚽"
  schedule = ["07:30"]          # "07:30", "Mon,Thu 07:30", "Mon..Fri 07:00", "1st 08:00"; [] = off; at most 24 a day, an hour apart
  post = "channel"              # "none", or { thread = "daily", under = "{daily}/{date}" }: its last words go in that note's thread

  [rules]                       # what a run may do: places job, job:<folder>, notes, notes:<folder>
  web = true
  agents = false                # helper agents
  shell = false                 # any command, or only `commands` (a bin/ tool or a program)
  read = ["job", "notes"]
  write = ["job:data"]
  commands = ["video-search"]
  ```
  Every run follows its rules (nothing else, and nothing is asked) and **writes only to its
  `write` places**: the operating system holds it there with Landlock, whatever it runs
  (`lib/runner.py`, `landlocked`; [what a job can do](what-a-job-can-do.md)).
  `bin/job-schedule <name>` checks `schedule` and gives the next run; the scheduler reads `job.toml`
  every minute. Its threads can change `schedule`, never the rest.
- `prompt.md`: the prompt (`{{DATE}}`, `{{WEEKDAY}}`, `{{TIME}}`, `{{WEEK_START}}`, `{{WEEK_END}}`, `{{TOMORROW}}`, `{{TOMORROW_WEEKDAY}}`, `{{YESTERDAY}}`, `{{YESTERDAY_WEEKDAY}}` are filled in; `{{FORMAT}}` and `{{CONTEXT}}` on a line of their own)
- `data/`: job output and state (committed by the nightly backup)
- Optional: `prepare` (executable; its output fills `{{CONTEXT}}`; exit 10 skips the run; try it with
  `bin/job-prepare <job>`), `after` (executable; runs with the result file, outside the run's
  confinement); both run in the job's folder with `JOB_DIR`, `JOB_NAME`, `NOCHA_HOME` and `NOTES_DIR` set.
  `instructions.md`: your standing instructions, added at `{{INSTRUCTIONS}}` (else at the end). `{{BIN}}`
  in a prompt is this repo's `bin/`. With `post = "none"`, a `.json` result counts too.
- **Templates** (`templates/<name>/`, see its README): a kind of job shipped with Nocha. A job made
  from one gets a copy of everything, its own from then on: a change to the template reaches only jobs
  made after it. `template = "<name>"` in `job.toml` says which it was.
  `bin/job-new --list` shows them; `bin/job-new <template> <job>` makes one (`--blank` for an empty job).
  The templates: brief, check-in, city, daily-review, lesson, monthly-recap, morning, picks (with picks-topics), study, watch
  and weekly-recap.

A folder in `jobs/` without a `job.toml` isn't a job. How to write one: [docs/writing-a-job.md](writing-a-job.md).

Run one now: **Run now** on its page, `/run <name>` in Nocha, or `bin/nocha exec bin/nocha-runs start <name>`.
After changing `hosts` in `nocha.toml`: `bin/nocha restart`. A new job runs at its `job.toml`'s times (the scheduler).

The jobs of one install are listed in its own data folder, not here.

### Failures → ~alerts
Every run the scheduler or Run now starts (jobs, and the housekeeping: `nocha-sync`, `notes-commit`,
`nocha-backup`) goes through `bin/run-record`: when one fails or is stopped after its time,
`bin/job-alert` posts the end of its log to Nocha's **~alerts** channel, at most once a day per job.

## Nocha (`web/`)
An inbox for job results: a channel per job, unread counts, newest unread first.
TanStack Start + SQLite (the data folder's `state/nocha.db`), served on 127.0.0.1:8787 by the container `nocha` (`bin/nocha`, `compose.yml`).

**Where to open it:** http://127.0.0.1:8787 on the computer; on any other device, at
`https://nocha.<tailnet>.ts.net` through the Tailscale shipped with Nocha (the `tailscale` service in
`compose.yml`, signed in from Settings → Phone & devices or `bin/nocha phone`), from anywhere with Funnel (on by
default), or the tailnet only with it off ([install](install.md#reach-it-from-your-phone)). Nocha itself
listens only on 127.0.0.1 and on its compose network, where only that Tailscale reaches it.

**Who can reach it:** anything on this computer that reaches 127.0.0.1:8787 is let in (every user and
program here). Every other device, on the tailnet or not, is added once and
signs in with a passkey (`web/src/server/auth.server.ts`;
the gate is `web/src/start.ts`); until then only the sign-in pages answer. Whoever gets in can read
messages and notes, post (`/api/post`), start jobs and use voice, which costs money (`/api/voice/*`).

- Nocha doesn't depend on how jobs store their data: it takes one message format
  (documented in `web/README.md`), and posters produce it. Jobs do so in `lib/nocha_client.py`.
- Anything can post with `bin/post <channel> [file]` (markdown from the file or stdin; see `bin/post -h`).
  Unknown channels are created. If Nocha is down, posts wait in the data folder's `state/outbox/`.
- Job results (`jobs/<job>/data/**/*.md`) go through `bin/post-results`: the channel is the job,
  shown with `job.toml`'s `icon` and `label`; a rewritten file becomes a new, unread message.
  Jobs post their result when they finish (`bin/job-session`), and the scheduler's `nocha-sync`
  runs `bin/post-results --all` every 2 min to pick up anything else (e.g. results edited by hand); only new or changed files are sent.
- A channel reads as a feed: each post led by its heading, then who wrote it and when. Posts you've read fold
  when long (Read more), except the latest. Oldest first; a channel opens with the first new post, else the latest,
  at the top of the screen. DMs and threads are chats, a DM starting with who the agent is, its jobs and a link to it on Agents; the Journal is your daily notes, on top of the side panel. Under it: Notes, your own sections (`web/src/server/sections.server.ts`: channels, folders and notes under a name you give; a channel is in one at most, and shows only there; a DM, folder or note can be in several, and DM agents always lists every DM), Starred, Channels and DM agents. With a mouse, drag a row to its place in its list, into a section or back onto Channels, and a section by its name (`web/src/components/panel-drag.tsx`); on a phone, **Edit order**.
- A new install gets one channel, **Getting started** (`web/src/server/getting-started.md`, a post per heading), at its
  first start if the install asked for the notes folder (`bin/nocha setup` leaves `state/new-install`), else when it's settled how its notes are kept, never before. With it, Finish setting up asks for a first line in today's note (the Journal has one to add with a button) and, under **When you want** (there once Superpower your notes is done), to try a channel, All notes,
  the shortcuts (on a computer) and a section, among the optional ones; each step ends with the way to the next, in the list's order: each part ticks where it's done (`web/src/server/look-around.server.ts`), and each step under When you want can be skipped, the optional ones too.
- Each kind of thing has a sign, in lists, titles and links: `:` a note (`::` All notes), `/` a folder, `/:` a project, `~` a channel, `≈` a thread, `@` an agent,
  `_` the Journal and its days (`web/src/components/NoteMark.tsx`, `AllNotesMark.tsx`, `FolderMark.tsx`, `ChannelIcon.tsx`, `ThreadMark.tsx`, `JournalMark.tsx`;
  `NoteSign.tsx` picks a note's). A page that lists one kind has its sign. What's done to a thing (New note, Reply in thread) has an icon instead.
  The logo is three of them, `: ~ @`: on a tile only where it's an icon (`web/scripts/make-icons.mjs`), with none beside the name (`logo-name` in `web/src/styles.css`).
- Pages update live (server-sent events). ~ Catch up shows each channel with new posts in turn. : New in notes has
  the notes someone else (a job, an agent's answer, an edit outside Nocha) changed since you last
  saw them, a card a run, with the lines that are new, gone or reworded. After the last card, each has a list of the last 30 days. A note’s page shows its changes too.
  Undo goes back a card and puts back what marking it changed (`web/src/server/undo-reads.server.ts`).
- New versions (Settings → About): Nocha asks GitHub for the newest release every 6 hours
  (`web/src/server/update.server.ts`) and compares it with the newest `v1.2.3` tag in the live version, which
  `bin/nocha` stamps in the image. Nothing in the container can update it: the Update button
  leaves a request in the private `nocha-management` Docker volume, and the updater, a container of its own with Docker's socket, does it
  (`bin/nocha-updater`; `tests/rehearse_update.sh` tries it end to end).
- Installed (`install.sh`), a computer has no code: `bin/nocha` takes itself, `compose.yml` and the Dockerfile
  from the release's image (`ghcr.io/…:latest`), which says its release in `/app/RELEASE`.
- Updating: `bin/nocha update` (the release's image, or in a clone one built from it; tries it on a copy of the data,
  waits for a run that's going, switches); Settings → About says which version is live.
  `bin/nocha rollback` goes back one version.
- Agents (`@` in the rail and the tab bar, `/agents`): the agents, a row each with DM, and Ask
  Nocha (a new thread with it beside them, `/agents/new`, then `/agents/<id>`: it makes agents and jobs); clicked (or Show all jobs), an agent's jobs, each with its next and last run, its last result, log and
  prompt, Pause, Change times, move to another agent and Run now (`web/src/server/agents.server.ts`, through `bin/agent` and
  `bin/nocha-runs`). The housekeeping is in Settings → Housekeeping. `/schedule` redirects here.
- **Agents** (`agents/<id>/` in the data folder: `agent.toml` with `label`, `icon` and `about`, and
  optionally `soul.md`, who it is, and `limits.toml`, the most its jobs may do): every job belongs to one (`agent = "<id>"` in its `job.toml`; none:
  `nocha`, the default agent, which needs no folder, and has a soul of its own in `lib/agents.py` until you write one).
  Superpower your notes makes two more, Journal and Tutor (`web/src/server/starter.server.ts`). A job's posts and answers are shown as its
  agent (the post's `channelInfo.bot`, and the channel remembers it); the agent's soul goes into
  every run of its jobs, before the job's own. A thread never changes these files: they're outside the job's
  folder, so a reply can't write them. `bin/agent` changes agents and moves, pauses and reschedules jobs,
  each change checked by `lib/jobs.py` and committed in the data folder.
- Search is in the side panel: typing there shows matching messages and notes in place of the channel list.
- Dev server with hot reload: `cd web && npm run dev` (port 3000)
- Tests: `cd web && npm test` (Vitest, `web/tests/`): notes (paths, [[link]] resolution, rename and
  link rewriting, safe saves, trash, search), daily notes and to-dos. They run against a temporary
  notes folder and database, never your vault or the data folder's `state/nocha.db`.
- The job runner's tests: `python3 -m unittest discover -s tests` from this folder (`tests/`, no
  packages needed): reading `job.toml`, rules into permissions, the OS confinement (a real confined
  run, with Landlock), what a thread reply may change, `bin/note`, writer sessions. A throwaway home,
  data folder and vault, never yours.
- All of the above, as before a version goes live: `bin/nocha check`.
- Running your own Nocha from the clone you work in: `bin/nocha deploy` puts the last commit live
  (a clean copy of it, checked, then `update`), never uncommitted changes.

### Push notifications
New posts and ~alerts come to the phone (and any browser that turned them on) with Nocha closed, also
off the tailnet: Nocha sends each one through the device's push service (Apple's for the iPhone), end-to-end
encrypted; tapping it opens the message (that part needs Nocha's address). **Turn on per device in `/settings`
› Notifications** (on the iPhone only from the Home Screen app: re-add it once if it was added before the
manifest existed). Per channel: its menu › Turn off notifications; muted channels and your own posts never
notify. Posts in one channel within 5 s make one notification ("3 new"); the app icon
shows the unread count; opening a channel clears its notifications. Keys: `VAPID_*` in Nocha's keys file
(without them nothing is sent). Code: `web/src/server/push.server.ts`, `web/src/lib/push.ts`,
`web/public/sw.js` (no caching, no fetch handler), `web/src/routes/manifest[.]webmanifest.ts`,
`web/src/components/PushSettings.tsx`.

### About a channel
The name in a channel's header, or the ⓘ beside it (with "next 21:00" when a job of it has a schedule), opens what's behind
it (in a DM, first the agent's card, as at the top of the DM): the jobs that post there (`jobs/<channel id>/` with `post = "channel"`, or any job whose
`post = { thread = … }` names it), when they run and how the last run went (`job.toml`'s `schedule`
and its run history), what a scheduled run may do (`job.toml`'s `[rules]` in plain words), what a reply
may change, and the vault's rules every conversation follows. Nothing to keep in step:
it's all read from those files. Code: `web/src/server/channel-about.server.ts`, `components/ChannelAbout.tsx`.

A channel's menu on Home (long-press, or right-click) ends with the same jobs and the agents they belong to (in a DM, its
agent): each opens at its place on the Agents page. Code: `channelWorkers` there, `web/src/hooks/use-channel-workers.ts`.
Every other row and heading of the side panel, and every place in the rail, has a menu the same way (`web/src/components/RowMenu.tsx`).

### Threads: talking to the jobs
Posts from a job's run (`meta.claudeSession`, the name it has kept from before Pi) take replies, and so does a post of yours a job replied under (a job with `post = { thread = "<channel>", under = "<note>" }` posts its run's last words in that note's thread: daily-review under your daily note): **💬 Reply** under the post, or 💬 at the end of
an item (quotes it). The thread opens as its own screen on the phone, as a pane right of the channel on a
wide screen, with the post folded on top. Your reply starts the reply command (`nocha.toml`'s `reply`, default `bin/nocha-reply`), which runs
`bin/bot-reply` as a process of its own (3 GB / 20 min limits, confined with Landlock; with
`reply = ""` nothing answers): it continues the run's conversation in `jobs/<job>/`
with **only the rules from its `job.toml`** (no connectors; `lib/reply-prompt.md`)
**minus its write rules**, and posts the answer in the thread.

**A thread can change its job's setup, when you ask** ("from now on…", "run at 23:00"): its
`prompt.md`, `instructions.md` (its standing instructions)
and the `schedule` line of `job.toml`. Nothing else can be written, and the scheduled runs themselves never get
this (they read the web: a page mustn't rewrite its job). After the answer, `bot-reply` undoes any
change to another file of the job, puts back a schedule `bin/job-schedule` refuses and applies a good
one, commits just the changed files (`<job>: prompt.md changed from a Nocha thread (#<id>)`; other
uncommitted work stays out), and adds the diff or the old → new schedule under the answer. Undo:
`git revert <commit>` (then `bin/job-schedule <job>` for a schedule). In a DM, an agent changes its own
jobs this way; the default agent (Nocha) also makes, changes, moves, pauses and deletes any agent or job, and
changes when any job runs: it asks in its answer, and `bot-reply` has `bin/agent` and `bin/job-new` check and commit it
(`lib/dm_actions.py`). One answer at a time per job and per thread, **at most 3 runs at once** (lock files in the data folder's
`state/claude-slots/`). Live progress and Stop in the thread; "✗ Couldn't answer" or "Not answered" get
Try again. A conversation that's no longer kept (30 days) starts fresh with the post and thread as
context. Answers count as unread (per-thread read marker) on the **Threads & DMs** page and its sidebar
row, not in their channel or Catch up (those are for posts); they add to the app badge and notify.
The conversation is also kept as a note next to the post, `<channel folder>/Threads/<post>.md` (`Jobs/Football/Threads/…`), which
Nocha only appends to (search finds it and opens the thread). Transcripts: `logs/<job>-reply-<time>.jsonl` (in the data folder);
its log: the data folder's `state/replies/<unit>.log`.
Code: `web/src/server/threads.server.ts` (and `thread-notes`, `answers`), `web/src/functions/threads.ts`, `web/src/components/Thread.tsx` (and `threads/`),
`web/src/routes/api/thread-status.ts`, `bin/bot-reply`, `lib/runner.py` (shared with `bin/job-session`).


### Projects
A project is a folder with an overview note (its README), an agent of its own and, if it's on, a memory note the agent keeps.
It has a page with its conversations, jobs and to-dos, and a section in the side panel. Written `/:name` in a note or a message.
**New project** asks Nocha, which proposes one to accept; **Set up by hand** is a form. Table `projects`. How to use them: [Help](../lib/help.md).
Code: `web/src/server/projects.server.ts` (and `project-home`, `project-place`, `project-proposal`), `web/src/routes/projects.tsx`,
`web/src/components/ProjectHome.tsx`.

### Activity
`/activity/<day>`, from the menu under your emoji: a year of squares and one day's facts (`web/src/server/activity.server.ts`).
Words in notes are counted as you write them, where your words come in: the editor's saves, quick capture and dictation, to-dos
(`web/src/server/written.server.ts`), into the table `written`, a row a day and note, kept for good. Not from `note_changes`, which has every
autosave and is dropped after a year. Words in messages are worked out from the messages. The page tells the server how many words were
pasted, never what (`web/src/lib/pasted.ts`). Changes made outside Nocha, by jobs or by agents don't count.

### Notes
Under a note, "Mentioned without a link" (`web/src/server/unlinked.server.ts`) lists the lines of other notes that say its name or an alias as
whole words, looked for when it's opened; not in code, links, addresses or tags, nor names with fewer than three letters (a day's).

`/template` in a note lists the notes in Obsidian's Templates folder (`.obsidian/templates.json`, read each time, with its date and
time formats), else in the daily template's folder, else `Templates/` (`web/src/server/templates-folder.server.ts`); their to-dos aren't on To-do.

How a note is written (links, tags, to-dos, checklists) is in [How notes work](../lib/how-notes-work.md). Every answer and every
run gets that page: change it when the format changes.
Markdown files in your notes folder (`NOCHA_SPACE`, `/notes` in the container), laid out as an Obsidian vault: the files are the truth,
Nocha keeps only an in-memory index (links, backlinks, search). `/notes/today` opens today's note
in the Journal (a new one starts from `Templates/Daily.md`, if it's there). Their folder, their names' format and their template are nocha.toml's `[folders]` `daily`, `daily_format` and `daily_template`, else those set in Obsidian (the Periodic Notes plugin's if its daily notes are on, else Daily notes'), else what the notes themselves say (the folder with the most named by a day, at least three), else `Journal/`, `YYYY-MM-DD`; read when Nocha starts (`lib/nocha_home.py` `daily_setup`), and shown in Settings → Notes, which can change them. A format has the day, the month and the year; a `/` in it sorts them in folders (`YYYY/MM/YYYY-MM-DD`), and an empty folder is the vault's top. The Journal is the notes named by a day in that folder, however deep (at the top, only as the format has them), and the other notes right in it, pinned, but for a week's, month's or year's (`2026-W53`), which are plain notes; its threads are all in `<folder>/Threads/`. With a format Nocha can't use, it says so in Settings and names its own `YYYY-MM-DD`. At the vault's top, a job that may write `notes:{daily}` gets today's note only. One place turns a day into a name and back: `web/src/lib/daily-name.ts`, and `lib/daily.py` for the scripts. Under Notes in the
side panel: Starred (`/starred`, the notes and folders starred; channels starred are in the panel itself) and All notes. They are one page with different rows (`web/src/components/NotesPage.tsx`, `note-rows.tsx`): a box that finds by name (`?q=`), the order beside it, and rows under small headings. On a computer a note picked in any of these lists opens beside it (`?side=`, `web/src/components/NoteListLink.tsx`); in full, its ‹ goes back to the list. All notes, by folder, is the explorer, `/folders` (`web/src/routes/folders.$.tsx`): a folder at a time, with new note and
new folder, and a box that finds names anywhere inside. A note's menu (on its page, or its row there)
stars it or sets "Remind me": a push, a notification and a calendar entry, done once the note is opened (a note
that is a post shares the post's reminder). The side panel's search covers notes too: the note with that name first, then by how well names fit, those opened lately before the others; channels and folders by name; the closest names when nothing is found (`web/src/lib/find-names.ts`); and a button that asks the default agent instead. A note with three headings or more has an outline (`web/src/lib/outline.ts`). `/folders/<path>` is a folder's page (its folders, then its notes, by last change or `?sort=name`), linked from the path above each note's title. `?show=opened` or `?show=updated`, Opened by you and Updated automatically beside Folders under the box there and on All notes (`web/src/components/RecentRows.tsx`), lists by day only the notes you opened, or someone else changed (`web/src/server/recent-notes.server.ts`), in that folder and the ones inside it. `/notes/<path>` (lower case, dashes for spaces: `/notes/lists/shopping-list`) is the note itself, always editable (CodeMirror on the markdown) and saved by itself
a moment after typing stops. Ask Nocha there opens a new thread about it with an agent, beside it (`?side=thread:new`, then `?side=thread:<id>`: `web/src/components/ThreadSidePane.tsx`, `web/src/lib/ask-note.ts`): a DM like any other, whose question starts with `About [[the note]]`. The title renames it, and renaming updates `[[links]]` to it (its old address leads to the new one).
`[[links]]` follow Obsidian's rules and typing `[[` suggests notes, by name or by an alias (`aliases:` in the frontmatter, `aliasesOf` in `web/src/lib/properties.ts`), which is written `[[Note|Alias]]`: as in Obsidian, `[[Alias]]` alone doesn't find it. Tags follow Obsidian's too
(`web/src/lib/tags.ts`): `#idea` or `#sport/cycling` in the text, or `tags:` in the frontmatter; not in
code or inside links, never all digits, case ignored. They show as pills in notes and posts, and typing `#`
and a letter suggests the tags in use. `/tags` lists every tag, and `/tags/<tag>` one's page, like a folder's: the tags inside it, then its notes, each with up to three
lines that carry it, by last change or `?sort=name` (a parent tag holds its nested tags' notes). On a computer, a #tag clicked in a text opens its notes beside the page (`?side=tag:<tag>`). A note's "Linked from" shows, under each note linking to it, the lines that do. Notes in `Archive/` (daily-review's originals) count for neither tags nor backlinks.
Quotes, as in Obsidian (`web/src/lib/blocks.ts`): a note's menu has "Copy quote of this line", which
ends the cursor's line with a block id (` ^k3f9a`, hidden off the cursor's line) and copies
`![[Note#^k3f9a]]`. Alone on a line, that shows the quoted line (with the items under it) as it is now,
in a card linking to it, in the editor and in posts; `![[Note#Heading]]` quotes a section and `![[Note]]`
the note. "Copy link to this line" copies `[[Note#^k3f9a]]`.
Selected text in any post or note shows a Quote button by it (`web/src/components/QuoteSelection.tsx`;
right-click a selection too): it copies the words as a `> …` quote whose last line links back to their
note (or message, whose thread opens beside the page on a computer). A click anywhere on a quote, of either kind, goes
where it's from; in the editor (`web/src/components/link-press.ts`) not while the cursor is in it. On a phone a job's post is selected through its long-press menu's "Select text". Deleting moves a note to
the vault's `.trash/`. With a history of your notes (on from your first job; Settings → Notes), the vault is a git repo
committed every 15 min by the scheduler's `notes-commit` (`bin/notes-commit`), on this computer only.
Code: `web/src/server/notes.server.ts` (and `notes-index`, `notes-find`, `notes-text`), `periodic.server.ts`, `web/src/functions/notes.ts`,
`web/src/components/PanelNotes.tsx`, `NoteEditor.tsx`, `web/src/routes/notes*.tsx`.

A bare link pasted in a note, a to-do or a reply box, or captured or shared to today's note, becomes `[title](url)`: the page's own title,
or the words of its address when the site turns Nocha away. Links that sign in, reset or invite are never fetched
(`web/src/lib/link-title.ts`, `web/src/lib/paste-link.ts`, `titleLinks` in `web/src/server/link-titles.server.ts`).

### To-do
A note's checklist is `- ( ) milk` (ticked `- (x)`): square boxes that tick in the note and are not to-dos.
Typing `/` in a note lists what can be added (to-do, checklist, list, heading, link, date, table); a phone has
the same as buttons above the keyboard (`web/src/components/editor-actions.ts`).

To-dos are checkboxes in the notes: any `- [ ]` line in your notes is an open to-do, `- [x]` a done one.
`/todo` lists the open ones: by deadline, Overdue and Today first. One without a `📅` day is for the day
of the daily note it's in; in any other note it has no date, and those are one list (No date) after Today, then Tomorrow, This week, Next week, Later; ticking one writes `[x]` into
the note. The daily-review job gathers yesterday's to-dos, including ones only said in passing, under `## To do` at the note's bottom, over the ticked ones in `## Done`.
Settings → Notes → **Keep to-dos at the bottom of daily notes** (on by default) does the moving during the day too: 3 minutes
after a daily note was last changed, or read in Nocha, its `- [ ]` and `- [x]` lines go to those two sections (open ones with a `📅` first, soonest on top),
and the rest stays as written (`web/src/server/tidy-todos.server.ts`, `web/src/lib/tidy-todos.ts`). The arrow beside either heading folds
its to-dos away in the editor, in every note on that device; Done starts folded (`web/src/components/section-folds.ts`; the file isn't changed). "Add to To-do" in a
message's menu adds one at the end of today's note, as do the To-do page's box, the calendar and voice (the pressed `### item`, or the whole message; the line links back with `/messages/<id>`, which still
finds the message after a job replaces it with a new version), or typed/dictated anywhere as `- [ ]`.
From a shell: `bin/note --today --section "To do" "- [ ] call the bank"` (`bin/note -h`).
Code: `web/src/server/todos.server.ts`, `web/src/functions/todos.ts`, `web/src/routes/todo.tsx`, `messages.$id.tsx`.

### The message menu, reactions and reminders
Long-press a message on the phone (right-click with a mouse) for its menu: a row of emoji reactions,
then Reply in thread, To-do (the `### item` pressed in, if any), Save link to Read later (the link
pressed), Remind me…, Copy text or link, Open as note, Mark unread, Hide. Your own posts that are notes
(the Journal) are editors, so on the phone they keep a ⋯ for it. On a wide screen a toolbar shows on hover
too (react, reply, To-do, copy, ⋯).
- **Replies**: any post takes replies; on a post from a job's run its agent answers, on
  others (a day of the Journal, an alert) the agent whose name is on the post does, else Nocha
  (`defaultAgent` in `web/src/server/mentions.server.ts`). Name another with `@` and it answers that reply
  instead (`lib/mention-prompt.md`). The rule for what an answer may write is the same for
  every job: in the job, only its setup files (prompt, topic, schedule) when you ask; in the notes
  (for a job with the web, only the job's own: [what a job can do](what-a-job-can-do.md#thread-replies-and-conversations)),
  what `nocha.toml`'s `[conversations]` allows (and your instructions say; a DM with an
  agent also stays within that agent's limits: it writes only where they let its jobs write, and in its
  own DM folder), so a correction in a Journal thread fixes the note. A scheduled run follows only its
  job's rules. `bin/note` refuses what `[conversations]` refuses.
- **Reactions** are chips under the message (tap one to take it away); only a mark for now (maybe tags
  later). Table `reactions`.
- **The agent's mark** on a message of yours it answers, a grey chip before your reactions, one at a
  time: ⏳ waiting for a free slot, 👀 seen and working on it, ✅ done with nothing to say (no message, no
  push), ✋ its answer waits for you (until you write in the thread again), ⚠️ it couldn't answer (tap to
  try again). Answered: no mark. Worked out from the run and the thread (`agentMarks` in
  `answers.server.ts`); only ✅ is stored (`meta.ack` of your message). The agent asks for ✅ and ✋ in its
  answer (`signal_of` in `bin/bot-reply`; `lib/reply-prompt.md`, `lib/dm-prompt.md`).
- **Remind me** (in 1 or 3 hours, this evening, tomorrow 08:00, next week, or a time): at that time a
  push "⏰ Reminder", and the post counts as unread in its channel and Catch up until its channel is
  opened (or marked read). Table `reminders`, checked every 30 s.
Both move to a new version of the post. Code: `web/src/components/MessageMenu.tsx`, `MessageItem.tsx`, `messages/`,
`web/src/server/reactions.server.ts`, `reminders.server.ts`.

Saving a link, from a post, shared from another app or typed on the Read later page, also adds `- HH:MM [title](url) #later` under the daily note's
Log (`server/later.server.ts`). The other way round, a link on a Journal line tagged `#later` goes on the list
(`server/later-tags.server.ts`), when you wrote it, in Nocha or another app: not a job or an agent, since Nocha fetches the page. The list itself stays in the database.
The article's text is kept too, as `Reading/<title>.md` (`server/article.server.ts`; `[folders] reading` in
`nocha.toml`). It is a stranger's text, so markdown in it is escaped and Pi's file tools are denied
that folder in every run. That is a permission rule, not a sandbox: a job with a full shell can still read it.
It is marked read from the list or from the article itself (`ArticleReader.tsx`), which finds its link by the note, else by the address.

### Voice
The round + (bottom right on a phone, in the rail on a computer) opens a box to type or speak in
(`CaptureButton.tsx`), and on a phone a note being edited has a round 🎤 there instead. What you say
streams to Muse and shows in grey as you speak (other providers: the text comes when you stop); Insert puts the final text at the cursor of the note
or box being edited (~0.3 s), autosaved like typing (in today's note as Today writes it: `- HH:MM text`, or a to-do). If streaming fails, the recording is sent as a file instead (slower).
Today adds it to today's note (`- HH:MM text`, under `## Log` if there is one, else above the to-dos at the bottom; Undo in the toast), Task as a to-do
there, and DM lists the agents: a tap on one sends it there. Captures wait in the browser until saved, so they survive no connection.
Speech → text is done by the provider chosen in Settings → Voice: Meta's Muse, OpenAI, Groq, ElevenLabs, Mistral,
Deepgram or your own
OpenAI-compatible server, called by Nocha's server with that provider's key from Nocha's keys file
(in the volume `nocha-secrets`, mode 600, loaded by `docker/start`). Your recordings go there to be written out. With none there's no mic
(the + still opens the box to type). Usage this month is on `/settings`. `nocha.toml`'s `[voice]`: the
to-do words (`task_words`, default `["task"]`; add your own language's too), the price (`price_per_hour`) and
the note whose lines help spell names (`keywords`, default `Voice/Keywords`).
Code: `web/src/server/voice.server.ts`, `voice-providers.server.ts`, `voice-live.server.ts`, `web/src/routes/api/voice/`, `web/src/lib/recorder.ts`, `live.ts`,
`web/src/components/CaptureButton.tsx`, `CaptureSheet.tsx`, `FloatingMic.tsx`, `capture/`.
