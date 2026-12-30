# Install Nocha and its jobs

> **Nocha is in beta.** It's young and changes often, and its agents can edit your notes, so keep a copy of them
> on another disk ([how](#back-up)). It's free and comes as is, without warranty (see the [license](../LICENSE)).

## From zero to your first job

On the computer Nocha will run on: Linux on amd64, or a Mac with Docker Desktop (with its file sharing set to gRPC FUSE:
[Docker Desktop on a Mac](#docker-desktop-on-a-mac)).
You need curl, about 3 GB free, and a Claude subscription or
[another AI Nocha can use](writing-a-job.md#running-a-job-on-pi).

1. **Get it and set it up**, in a terminal:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/alvasilvao/nocha/release/install.sh | bash
   ```
   To read the script first, open that address in a browser. It says what's missing, if anything is, and offers to install or start Docker (on a Mac: opens its download page, or Docker Desktop). It asks which notes to use and
   whether to open Nocha in your browser when it's done, then downloads Nocha, which takes a few minutes, and ends with **Nocha is running**, its address and what's next.
2. **Open http://127.0.0.1:8787** in a browser on that computer. (Over SSH: `ssh -L 8787:127.0.0.1:8787 you@computer`
   from yours first.) **Finish setting up** is on the left, with the next step marked under **To get started**. **When you want** comes below it after step 5: things to try and to add; ✕ skips one, **Skip all** the lot.
3. **Your name and emoji** sign what you post. The install asked for your notes folder already;
   to use another, Settings → Notes.
4. **Sign in to your AI.** Choose whose, then follow the link there: it ends with a code or a key to paste. On pi, pick a model too.
5. **Superpower your notes.** One button makes the jobs Nocha comes with: an evening check-in, a review of each day's note, recaps, your
   morning, and picks from what you write. Add your city for a brief, and what you're learning for a tutor, if you like. Their posts appear
   on the left as they run; write under a post, and the job answers. Any other job is in **New job**.
6. **Write today's note.** A few rough lines are enough: it's what those jobs work from. Nothing comes to mind? A button there adds a first line.

That's all Nocha needs. **When you want** has the rest: a channel to try, a DM to an agent, your calendar,
[your phone](#reach-it-from-your-phone) and dictation.

Something didn't work? [When something's wrong](#when-somethings-wrong). The rest of this page is the
reference: what each part does, and how to change, update, back up and move it.

## What runs, and where things are

Nocha runs in Docker, one way on every computer: `bin/nocha`, which sets it up, updates it and starts
it from [compose.yml](../compose.yml). One container has it all: Nocha (the web page), its scheduler
(jobs at their times, the housekeeping), the jobs' runner (Claude Code or pi, confined with Landlock) and
thread replies.

Three folders, kept apart:

| | What | Where | Git |
|---|---|---|---|
| **Nocha's install** | the launcher (`bin/nocha`), `compose.yml`, the Dockerfile that adds Claude Code, your settings (`.env`). No code: that's in the image | `~/.local/share/nocha` (`NOCHA_APP`) | none; `nocha update` replaces its files |
| **Your notes** | a folder of markdown notes in Obsidian's format: an existing vault, or a new empty folder | anywhere (`NOCHA_NOTES`) | yours; Nocha keeps a history in it only if you choose so (Settings → Notes) |
| **Nocha's data** | your jobs (`jobs/`), Nocha's database and outbox (`state/`), transcripts (`logs/`), settings (`nocha.toml`), secrets (`.env`) | `~/nocha` by default (`NOCHA_DATA`) | its own repo, private: never push it anywhere public |

Commands below are written `bin/nocha …`, run from the install folder; `nocha …` is the same from anywhere,
when `~/.local/bin` is on your PATH. (To work on Nocha's code, clone the repo instead: [Contributing](../CONTRIBUTING.md).)

Your notes and the data folder are **mounted, never copied**: Nocha works on them where they are, so
Obsidian, sync and backups go on as before. Inside the container they're `/notes` and `/data`.

## Requirements

- **Docker** with Compose (`docker compose version`). On Linux, Docker Engine 28 or later: before 28,
  other computers on your network could reach a port published on 127.0.0.1, and Nocha lets in whoever
  reaches it there without signing in (`bin/nocha setup` warns). Rootful Docker only: rootless Docker and Podman map users
  differently, and Nocha's files in your folders wouldn't be yours. Docker Desktop on a
  Mac: an up-to-date one (an older one has no Landlock, below; the install says so), with
  [gRPC FUSE](#docker-desktop-on-a-mac). On Linux, Docker Engine rather than Docker Desktop, whose file sharing
  is likely to stop jobs as it does on a Mac. On Windows it isn't tried yet.
- **Linux 5.13 or later with Landlock** (current Ubuntu, Debian, Fedora) where the container runs:
  every run is confined with it and refuses to start without it. Linux 6.7 or later also holds a run's
  network: it connects only to its own proxy, which lets it reach public addresses on ports 80 and 443
  (`NOCHA_RUN_PORTS`), never this computer, the local network or the tailnet, so never Nocha; with
  `web = false`, only Claude's own service ([what a job can do](what-a-job-can-do.md)).
- **curl**, to install it, and **git** if you want the name on Nocha's commits taken from your git config. An amd64 computer with Linux, or a Mac (jobs run
  there, though it's less tried). On Linux on arm64, such as a Raspberry Pi, it's
  the same: it installs and starts, and jobs aren't tested yet.
- An **AI of your own to sign in to**: a Claude Pro, Max or Ultra subscription, or another one through pi
  ([which ones](writing-a-job.md#running-a-job-on-pi)). With Claude, jobs and replies run the official Claude Code,
  unchanged, on it, so they count towards its usage like your own sessions do (an API key isn't used:
  runs never get one). Subscription limits assume ordinary personal use: a few jobs a day is that,
  many jobs running all day may not be. Nocha signs in on its own, with Claude Code's own sign-in, in a
  terminal on the computer Nocha runs on: `bin/nocha exec claude auth login`. Settings → AI offers the same from the page (a link to open, a code to paste back). Its sign-in
  is the Docker volume `nocha-claude`, never your `~/.claude`, so jobs
  don't see your own settings, memory or other projects. Your Claude Code agents and skills don't show
  up in Nocha for that reason. Without a sign-in Nocha works, but nothing posts or answers.
- Optional: **Tailscale**, to reach Nocha from your phone.

## What setup does

`bin/nocha setup` is the whole install:
1. **It checks this computer** and lists everything that's missing at once: Docker and Compose, that you
   can use Docker without sudo, Landlock in the kernel, the port (8787),
   and 3 GB free for the image. If only Docker is in the way, on Linux it offers to fix it, asking
   each time: install it with Docker's own script (get.docker.com), start it, or add you to the `docker`
   group (as good as root on this computer). It carries on without logging out and in; plain `docker`
   commands of yours need that once. On a Mac it offers to open Docker Desktop and waits for it, or opens its
   download page.
2. **It asks which notes to use**, the first time: a new folder, `~/nocha-notes`, or one you have (an
   Obsidian vault, say), chosen in a window, or typed where there's no window (over SSH, say). `--notes DIR`
   answers it beforehand, and with no terminal it takes the new folder. Change it later with
   `bin/nocha notes`. `--data DIR` puts Nocha's data somewhere other than `~/nocha`. Both stay outside
   the install folder.
3. **It downloads Nocha and starts it** (`bin/nocha update`; a few minutes). With `--no-start` it stops
   before this.

The settings are in `.env` next to `compose.yml` (git-ignored). To change something, run `setup` again,
and Nocha starts again with it:
- `NOCHA_NOTES`, `NOCHA_DATA`: the two folders, as full paths. It makes the data folder if it isn't there.
- `NOCHA_UID`, `NOCHA_GID`: you. Nocha runs as you, so what it writes in your folders is yours.
- `TZ`: this computer's time zone. Jobs run at its times (07:00 is yours, not UTC's).
- Optional, by hand: `NOCHA_NAME`, what Nocha calls you until you choose a name in Settings → Profile.
- `NOCHA_GIT_NAME`, `NOCHA_GIT_EMAIL`: from your git config. Nocha's commits in your vault are in your name.
- Optional, by hand: `NOCHA_PORT` (8787), `NOCHA_CONTAINER` (`nocha`). A second Nocha on the same computer
  needs both changed, plus `NOCHA_CLAUDE_VOLUME`, in its own `.env` (`NOCHA_ENV_FILE=path bin/nocha …`).

Then open http://127.0.0.1:8787 on that computer (over SSH: `ssh -L 8787:127.0.0.1:8787 you@computer`
from yours, then the same address there). **Finish setting up**, on the left,
has the rest ([above](#from-zero-to-your-first-job)). On the first
start Nocha makes its data folder (`bin/nocha-init`): `jobs/`, `state/`, `logs/`, `nocha.toml`, a
`.gitignore`, push keys in `.env`, and its own git repo with a first commit.

An existing vault works as it is. A new empty folder fills in as you write (a daily note a day in
`Journal/`, from `Templates/Daily.md` if you write one).

**A history of your notes.** Jobs and Claude write in your notes, so Nocha can keep a history of
them: every 15 minutes it commits what changed (`bin/notes-commit`), in a git repo inside the folder,
on this computer only, and any change can be undone. It starts with your first job; until then all Nocha
adds by itself is the **Getting started** folder of a new install, which you can delete. Settings → Notes turns it on or off. If your notes are a git repo with a remote, it stays off unless you turn it
on there: whatever pushes (you, or a plugin like Obsidian Git) would push Nocha's commits too. The choice
is kept in the data folder's `state/notes-history` (`on` or `off`). Settings → Notes also lists links in your
notes that point outside the folder: Nocha sees only the folder, so it can't follow them.

## Run it

```sh
bin/nocha status                 # running? which version
bin/nocha logs                   # Nocha's and the scheduler's log
bin/nocha stop | start | restart # stop waits for a run that's going
bin/nocha exec bin/nocha-runs list # a command in Nocha: here, what's scheduled
```

It starts again by itself after a reboot (Docker's restart policy), as long as Docker itself starts
then (`sudo systemctl enable docker`; Docker Desktop: "Start when you sign in"). Run logs are in the
data folder's `state/runs/`; a run that fails, or is stopped after its time, is posted to `~alerts`.
`bin/nocha status` shows Nocha's own check (`/api/health`: the database answers, the scheduler still
looks every minute); `docker ps` shows it as healthy or unhealthy.

## Update

**Settings → About** says when there's a new version: press **Update**. When there's one, the home list has
**Update available** on top and `~nocha-updates` a post, which reaches your phone like any other. Nocha asks GitHub
for the newest release every 6 hours (untick **Look for new versions** to stop that).

Or on the computer Nocha runs on:

```sh
nocha update
```

Running the install line again does it too: it says which version you have and offers to update it, to
[start fresh](#start-fresh) or to leave it. With no terminal it updates; with options (`--notes`, `--data`) it changes only those settings.

The **updater** runs alongside Nocha. It starts Tailscale, switches vaults and installs the latest published
release. A development clone uses the first two features and keeps its existing manual deployment process.
The updater and its temporary maintenance workers have Docker control, which can grant full host access.
The app sends specific requests through a Docker volume. It has no Docker socket. Status and logs stay in
`state/update/` in the data folder.

**Settings → Notes** starts a temporary reader for each folder listing and when verifying a selection.
Only this reader mounts the home folder read-only. It runs offline without the Docker socket and exits
after the request, with a ten-second runtime limit. The picker shows folder names, note counts and
Obsidian vault markers. Hidden folders and Nocha's own folders are excluded. Nocha restarts with the
selected folder and switches back if startup fails. A release trial temporarily mounts the active vault
read-only to copy it for testing.

**Remote admin access** is off by default, including for previously paired devices. On the host, open
[Nocha locally](http://127.0.0.1:8787/settings/phone) (use your configured port) and go to
**Settings → Phone & devices → Remote admin access**. Enable only passkeys you trust to choose a new vault,
manage updates, change Tailscale settings and add or remove devices. The grant applies to every device
using that passkey. Only the host can grant or revoke it. Switching it off leaves ordinary notes access
intact. This controls the web interface. The application and Docker manager remain trusted software.

`update` puts a new version live only once it has shown it works, so a failed update leaves Nocha
as it was:
1. It downloads the newest release's image (`ghcr.io/alvasilvao/nocha`), takes the install folder's files from it,
   and adds Claude Code to it, from npm. If the download fails, it stops there: it never builds from code.
2. It tries it on a copy of your data (the database, the notes without their history, the
   jobs), without the scheduler: every page, live updates, the
   request checks, Landlock, a clean stop. The copy is thrown away after.
3. It waits for a run that's going (up to 25 minutes), and backs up the database
   (`state/nocha.db.updating`; once the new version is live, `state/nocha.db.before-update`).
4. It switches. If the new version doesn't answer, it goes back to the one before by itself.

`bin/nocha rollback` goes back to the version before the last update. It puts back the database from
before that update only if the update changed the database's tables; the newer one is then kept as
`state/nocha.db.after-<when>` (delete it when you no longer need it). Two versions are kept: the live
one and the one before.

If `update` is stopped while it switches (Ctrl-C), it starts the version before again rather than
leave none running.

Claude Code isn't in the published image: it's Anthropic's, so your computer gets it from npm. Its version is
pinned (`CLAUDE_CODE_VERSION` in `docker/Dockerfile`): a new one comes with an update of Nocha, and never by
itself.

**Installed with `git clone -b release`** (how it was done before)? `git pull && bin/nocha update` there, once:
it moves Nocha to `~/.local/share/nocha` with its settings; notes, data and sign-ins stay where they are. The
clone can be deleted afterwards.

## How the folders connect

- The data folder's **`nocha.toml`** says where in `/notes` the notes are and more. Its paths are the
  container's (`/notes`, `/data`), not this computer's:
  ```toml
  notes = "/notes"                        # the vault (a folder inside /notes works too)
  hosts = ["me.tailnet-name.ts.net"]      # names of your own for Nocha, for your own proxy (optional)
  reply = "bin/nocha-reply"                 # what answers replies in threads (optional; the default)
  private = ["{daily}", "People", "{dms}", "Archive", "{jobs}"]  # folders to warn about when a job
                                          # with the web gets one (optional; the defaults)

  [folders]                               # folders in the vault with a meaning (optional; the defaults)
  daily = "Journal"                       # a note a day, shown as the Journal (see below)
  daily_template = "Templates/Daily"      # a new daily note starts from this note, if it's there
  jobs = "Jobs"                           # a job's channel gets its folder here: Jobs/<label>
  dms = "DMs"                             # your DMs with your agents, a folder each (DMs/Nocha)
  attachments = "Attachments"             # pictures and files you paste or drop in Nocha
  reading = "Reading"                     # the articles saved to Read later; jobs' file tools can't read it,
                                          # nor a folder it was before
  ```
  `reply` is a command with three subcommands: `start <unit> <max-seconds> <spec-file>`, `stop <unit>`
  and `running <unit>` (prints its state, exits 0 while it runs). The default, `bin/nocha-reply`, runs
  Claude on the reply (`bin/bot-reply`) as a process of its own, confined, with memory and time limits.
  A path that isn't absolute is in Nocha's code, in the image. `reply = ""` makes Nocha a plain inbox: posts
  still take your own replies, but nothing answers them, and DM agents and Agents aren't there.

  Without `daily`, the daily notes go in the folder set in Obsidian's Daily notes plugin, else in a
  `Daily/` that already holds them, else in `Journal/`. Their files are named `YYYY-MM-DD`.

  Set `[folders]` before those folders hold notes (or move a folder when you change its name), and
  `bin/nocha restart` after a change. If the vault's rules (`.claude/settings.json`, below) name these
  folders, change them there too. `bin/nocha exec bin/nocha-config` prints what Nocha uses.
- The vault's own rules for Claude (what a conversation may write, what's off limits) are in the vault,
  in `.claude/settings.json`. Claude Code reads them there in any conversation in the vault, and
  Nocha applies them to replies in job threads. A folder without any gets default ones at the first
  reply (all the notes may be read and written, except `Jobs/`, threads and config folders; the web as
  the agent or job allows): change them as you like. How the notes are laid out and what an answer may change
  is in Settings → Instructions: change it there and your text is kept in the vault as `.claude/AGENTS.md`,
  in place of Nocha's default.
- Each job is a folder in the data folder's `jobs/<name>/` with a `job.toml` ([Write a job](writing-a-job.md)).
  A job made from a template has its own copy of the prompt and scripts: an update never changes
  your jobs, only what new ones start with.

## Your first job

Tell Nocha in its DM what you want done, or pick a ready idea or a template on **New job**. From the terminal:

```sh
bin/nocha exec bin/job-new --list                       # the templates: brief, check-in, daily-review, morning, study, watch, …
bin/nocha exec bin/job-new daily-review daily-review    # a job from a template (it runs at its job.toml's times)
bin/nocha exec bin/job-new --blank football --label Football --icon ⚽ --at 07:30   # your own
```

A job of your own needs its prompt written: `prompt.md` in its folder in the data folder
(`~/nocha/jobs/football/prompt.md`).

A job's channel appears in Nocha with its first post. To run one now: **Run now** on its page,
`/run <name>` in Nocha, or `bin/nocha exec bin/nocha-runs start <name>`. How to write one:
[Write a job](writing-a-job.md).

## Reach it from your phone

One rule: **this computer always gets in, and every other device is added once.** Nothing to install on
any of them. In **Settings → Phone & devices**:

1. **Give Nocha an address**, once. You need a [Tailscale](https://tailscale.com) account, free for personal use: sign in, or make one,
   from the link there. Nocha comes with its own Tailscale, a second container next to it
   (`compose.yml`), which starts with it and does nothing until then. If it isn't running, the page has a button
   that starts it (in a clone, the command: `bin/nocha tailscale`), and says why when it can't. The address is `https://nocha.<tailnet>.ts.net`.
   Tailscale may ask you to allow HTTPS and Funnel for your network, once each: the page has the link.
2. **Add a device**: a QR code with a link that works once, for 10 minutes. The device makes a passkey
   (Face ID, a fingerprint or its code), and is in the list from then on. Remove it there, and it's signed
   out at once.
3. **On the device**, turn on notifications in **Settings → Notifications**, so a check-in reaches you. On a phone, add
   Nocha to the home screen (it installs as an app). On an iPhone notifications need that app, which keeps its own
   sign-in, apart from Safari's: sign in there once with the same passkey.

**Share to Nocha (iPhone).** **Settings → Phone & devices → From an iPhone** has the steps for a
Shortcut that's in the share sheet. It opens what you share in Safari, where a tap saves it: a link
to Read later and today's note, text to today's note, or either as a to-do. Safari signs in with your passkey, apart from the home screen app.

**Save from a computer.** The same page has a bookmarklet that opens Nocha in a new tab.
Click to save the page you were reading or the passage you highlighted.

**Share to Nocha (Android).** Installed from Chrome, Nocha is in the share sheet: a link or text from any
app opens in Nocha, where a tap saves it the same way. It needs Nocha reachable at that moment.

Apple and Google share passkeys between your devices. One that already has yours isn't given another: the
same link signs it in with the one it has.

A device that can't keep a passkey can use your phone's: on Nocha's sign-in page, choose to use a phone and scan
the code with it (Bluetooth on, on both). Its browser has to know passkeys, though: without that, only this
computer gets in.

Each sign-in is posted to `~alerts`, so your other devices tell you. Removing a device, or signing out on it,
stops its notifications too. **Lost one?** Choose **Remove its passkey too**, or whoever can unlock it could
sign in again; the devices sharing that passkey are signed out with it.

From a terminal: `bin/nocha phone` does both steps, `bin/nocha pair` gives a link for one more device. Lost
every passkey? `bin/nocha pair` on this computer.

**Who can open the address.** By default anyone can load it, from anywhere (Tailscale's Funnel: free, in
beta, limited in bandwidth), but without a passkey only the sign-in and pairing pages answer. Tailscale's relays
pass the encrypted connection on without reading it (unlike Cloudflare Tunnel, which decrypts on its
servers). **Only on my Tailscale network** (or `bin/nocha phone --private`; `--public` undoes it) takes it off
the internet: a device then also needs the Tailscale app, signed in to your network. You add devices
the same way, and being on the network isn't enough to get in.

**Keep the address.** Passkeys, notifications and the home screen app belong to it. It's kept in the data
folder's `state/tailscale/` (not in git), so it stays the same across updates, if this computer is renamed, and
on a new computer the folder moves to. Signing it out, removing that folder or moving to another tailnet
gives a new address, and every device is added again.

Nocha never gets the Tailscale container's socket: a run with a shell could reach that. They share files
in `state/tailscale/`, which runs can neither read nor write.

**A proxy of your own** (this computer's `tailscale serve`, say): it must send `X-Forwarded-For`, and its
name goes in `hosts` in `nocha.toml`. Devices are added the same way. A proxy that doesn't send it makes
everyone look like this computer, so they'd all get in.

## Settings and secrets

There are two `.env` files:
- **Next to `compose.yml`**, in the install folder: where things are and who Nocha runs as
  (`NOCHA_NOTES`, `NOCHA_DATA`, `NOCHA_UID`, `TZ`, `NOCHA_PORT`, …). `bin/nocha setup` writes it; `bin/nocha update`
  adds the versions (`NOCHA_IMAGE`, `NOCHA_PREVIOUS`).
- **In the data folder**: secrets and limits, read when the container starts (mode 600, never
  committed; `bin/nocha restart` after a change). All optional:
  - **Push notifications**: the keys (`VAPID_*`) are made on the first start. Keep a copy: new keys
    mean turning notifications on again on every phone. `VAPID_SUBJECT=mailto:you@example.com` is
    optional (push services may write to it).
  - **Limits**: `NOCHA_MEMORY_MB` (Nocha's own, 2048), `NOCHA_RUN_MEMORY` (a run's, in MB, 3072),
    `NOCHA_RUN_PORTS` (what a run with `web = true` may reach, 80 and 443), `NOCHA_RUN_READ` (more folders
    runs may read: a tool installed elsewhere).
  - **Voice**: set in Settings → Voice, which writes it here. `VOICE_PROVIDER` (`muse`, `openai`,
    `groq`, `elevenlabs`, `mistral`, `deepgram`, `custom` or `device`) and that provider's key: `MODEL_API_KEY` (Meta's Muse),
    `OPENAI_VOICE_KEY`, `GROQ_VOICE_KEY`, `ELEVENLABS_VOICE_KEY`, `MISTRAL_VOICE_KEY`,
    `DEEPGRAM_VOICE_KEY`, or `CUSTOM_VOICE_URL`, `CUSTOM_VOICE_MODEL` and
    `CUSTOM_VOICE_KEY` (a server of your own with OpenAI's transcription API). With none, or `device`,
    Nocha shows no mic. Your recordings go to the provider to be written out.
  Voice's settings are in `nocha.toml`, all optional:
  ```toml
  [voice]
  task_words = ["task"]        # a capture starting with one is a to-do ("Task: call the bank")
  price_per_hour = 0.18        # what transcription costs you (USD an hour), for the usage on /settings
  keywords = "Voice/Keywords"  # a note whose lines help spell names right ("" for none)
  languages = ["English"]      # the languages you speak in, e.g. ["English", "Spanish"]
  ```

## Your own calendar

**Settings → Calendar** shows Google Calendar, or any calendar with an iCal address (Outlook, iCloud),
on Nocha's Calendar page. It's read-only: you change events where they are now.

For Google, on a computer (the phone app doesn't show the address): point at the calendar in the list on the
left, then **⋮ → Settings and sharing → Integrate calendar**, copy the **Secret address in iCal format**
and paste it in Nocha. Add as many calendars as you like. Some work and school accounts don't offer the
address.

Anyone with that address can read the calendar, so treat it like a password; Google can reset it on the same
page. Nocha keeps it in the data folder's `.env`, reads the calendar again about every 15 minutes while you
look at it, and keeps the last copy in `state/calendars/` (neither is in the backups' git history). A job sees
your events only if it has `calendar = true` (the Morning job does): today's titles and times, nothing
else. Nocha warns you before a job gets both that and the web. A new event shows once Google has put it in the feed.

## Back up

`bin/nocha-backup` runs every night at 03:30 (the scheduler's `nocha-backup`; a failure goes to `~alerts`) and keeps a
history **on this computer only**. It never pushes anywhere: your notes and Nocha's database (your
posts, threads and conversations) stay private.
1. It dumps Nocha's database as SQL text into the data folder's `backup/nocha.sql`. That's a
   consistent snapshot while Nocha writes, and it keeps the schema version.
2. It commits the data folder (jobs, `nocha.toml`, that dump; never `state/`, `logs/` or `.env`).
3. It commits the vault (`bin/notes-commit`, which also runs every 15 minutes), if you chose a history
   of your notes.

Each time it commits the vault, `bin/notes-commit` also copies that history into the data folder's
`history/notes.git`. If the notes folder or its `.git` is deleted, get the notes back into a new folder:

```sh
git clone ~/nocha/history/notes.git ~/notes-restored
```

If the history there was ever replaced (a new `.git` in the notes), the earlier one is a `before-…`
branch of that clone.

This protects against mistakes, not a dead disk. For that, copy both folders to a disk you own now and
then (e.g. `rsync -a ~/nocha ~/notes /media/<disk>/backup/`). Don't give either repo a remote on a
hosting service unless you mean your notes and conversations to live there.

**Restore** the database from the last dump:

```sh
bin/nocha restore                 # or: bin/nocha restore path/to/nocha.sql
```

It waits for a run that's going, stops Nocha, builds a new database from the dump (with the image's
sqlite3: nothing to install), checks it, puts it in place and starts Nocha. The database it replaced
is kept as `state/nocha.db.replaced-<when>`. What changed since the dump (messages, reads) is lost.

The data folder's `.env` isn't in the dump or its git history (it holds secrets): copy it with the
folders when you back up to a disk.

## Move it

To move the data folder or the notes: `bin/nocha stop`, move the folder, `bin/nocha setup --data DIR`
(or `--notes DIR`), which starts it again. Inside the container the paths don't change, so jobs, Claude's
sessions and threads go on. To move the install folder: move it, then `bin/nocha start` from the new place
(`.env` moves with it).

## Move to a new computer

Your jobs, threads and Claude's sessions are all in the data folder: copy it and the notes, and Nocha goes on
there. Never run both: each would run every job.

1. **On the old one**, stop Nocha (it waits for a run that's going) and copy both folders straight across.
   `NEW` is the new computer, reached over SSH; the folders are the ones in `.env`:
   ```sh
   bin/nocha stop
   rsync -a ~/notes ~/nocha NEW:       # the data folder's hidden .env (its secrets) goes too
   ```
2. **On the new one**, install as above, with those folders:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/alvasilvao/nocha/release/install.sh | bash -s -- --notes ~/notes --data ~/nocha
   ```
   Use the same version or a newer one than the old computer ran (Settings → About): an older one doesn't
   know a newer database.
3. **Sign Claude in** (Settings → AI): its sign-in is in a Docker volume, not in the folders. Jobs due
   before that wait for it.
4. **Your devices** go on as before: Nocha's address moves with the data folder. (If the old one was served by
   the computer's own Tailscale, that address had its name: add each device again.)

Leave the old one stopped (it stays so after a reboot) until the new one has run a job, then
[remove it](#remove). Until then going back is `bin/nocha start` there, without what changed on the new one.

## Start fresh

For a new, empty Nocha on the same computer, run the install line again and choose **Start fresh**. It asks once more first,
and deletes nothing:
- **Your notes** aren't touched. You choose again which folder to use.
  In the same one, the new Nocha uses the **Getting started** folder the one before made. What you wrote there stays.
- **Nocha's data** is moved to `~/nocha-before-<date>`, and the settings to `.env.before-<date>` in the install folder.
  A data folder that's a disk of its own can't be moved like that: Nocha says so, and changes nothing.
- **If the new one can't be set up** (no room, no network, no notes folder chosen, Ctrl-C), the one from before is put
  back and started. What the new one had made is moved to `~/nocha-unfinished-<date>`.
- **The sign-ins** to your AI stay in their Docker volumes; the new Nocha gets its own, so you sign in again. Your phone
  and other devices are added again too.

To go back, with the date in those names (and your data folder, if it isn't `~/nocha`):

```sh
nocha stop
mv ~/nocha ~/nocha-fresh
mv ~/nocha-before-<date> ~/nocha
cp ~/.local/share/nocha/.env.before-<date> ~/.local/share/nocha/.env
docker rm -f nocha nocha-tailscale nocha-updater     # the containers only
nocha update
```

## Remove

```sh
bin/nocha stop
docker compose -p nocha down                  # the container and its network
docker volume rm nocha-management             # pending management requests
docker volume rm nocha-claude                 # Claude's sign-in, if you want it gone too
docker volume rm nocha-pi                     # pi's, if you signed it in
docker rmi $(docker images -q nocha)          # Nocha's images (about 1 GB each)
rm -rf ~/.local/share/nocha ~/.local/bin/nocha  # its install folder
tailscale serve --https=443 off             # if this computer's own Tailscale served it
```

Your data folder and your notes stay where they are.

## Docker Desktop on a Mac

Every job runs behind a lock (Landlock) that opens only the folders it was given. Docker Desktop's usual way of
sharing your Mac's folders, VirtioFS, breaks that lock
([a bug of Docker's](https://github.com/docker/desktop-feedback/issues/784)), so jobs don't start. In Docker Desktop ›
Settings › General:
1. **Virtual Machine Manager**: Apple Virtualization framework (Docker VMM has only VirtioFS).
2. **File sharing implementation**: gRPC FUSE.
3. **Apply & restart**.

It's for everything you run in Docker, which restarts, and it can be slower with many files. The install checks
the lock on your notes and on Nocha's data; when it doesn't work, it offers to open Docker Desktop, waits for the change and
checks again. Changed later, `bin/nocha start` checks it.

## What leaves this computer

Nocha keeps your notes, posts and conversations here, and its backups too. What goes out:
- **To Anthropic**, by Claude Code: what a job or a reply works on (its prompt, the notes and pages
  it reads), as with any Claude Code session.
- **To the provider you sign pi in with** (OpenAI, GitHub, Moonshot AI for Kimi, xAI, OpenCode, Z.AI or
  OpenRouter, which passes it on to the model's maker): the same, for what you set to run on pi. With a local
  model, it goes to the server you gave instead.
- **Web pages**: a job with `web = true` searches and reads the web. Nocha itself fetches the
  pages you link in posts and notes, for their titles and previews (and YouTube's oEmbed for videos), and
  the articles you save to Read later.
- **Web searches on pi**: with a model that has no web search of its own, what a run searches for goes to
  [Exa](https://exa.ai) ([which models](writing-a-job.md#running-a-job-on-pi)).
- **Calendars**, if you add one: Nocha fetches its iCal address (from Google, say).
- **Voice**, only once it's set up: your recordings, to the provider you chose in Settings → Voice, to be written out.
- **Push notifications**: through your phone's push service (Apple's, Google's or Mozilla's),
  encrypted so they can't read them.
- **To GitHub**, every 6 hours: the question which release of Nocha is the newest, with nothing about you or your
  notes (GitHub sees your address, as any site does). Settings → About turns it off. An update downloads Nocha
  from GitHub and Claude Code from npm.
- **Tailscale**, if you use it: its coordination server knows your devices; the traffic between them
  is encrypted end to end.

Nothing else: no analytics, no accounts, no hosted service.

### OpenRouter with zero data retention

With zero data retention (ZDR), OpenRouter sends what you write only to providers whose policy is not to keep it.
You set it in your OpenRouter account, and it holds for everything Nocha sends there:
1. In OpenRouter's [privacy settings](https://openrouter.ai/settings/privacy), turn on ZDR for every group of models.
2. There too, choose **ZDR only** over Safety Retention. Otherwise some providers may keep prompts to look for abuse.
   Most of Google's models are then unavailable.
3. In Nocha, sign in to OpenRouter in Settings → AI, and pick a model that
   [has ZDR](https://openrouter.ai/api/v1/endpoints/zdr). With one that hasn't, runs fail.
4. Check that every job and agent uses it: one set to another provider's model, or to Claude, still sends its text there.

It's a policy, not a lock: your text still goes through OpenRouter and the provider. It doesn't cover the web (searches,
and the pages a job opens), and OpenRouter makes an exception for text flagged as child sexual abuse material. The details:
[OpenRouter's ZDR page](https://openrouter.ai/docs/guides/features/zdr).

## When something's wrong

`bin/nocha status` and `bin/nocha logs` first. What Nocha says, and what to do:
- **"you can't use Docker without sudo"**: `bin/nocha setup` offers to fix it. By hand: add yourself to the `docker` group (`sudo usermod -aG docker
  $USER`, then log out and in). Being in that group is as good as root on this computer.
- **"Unable to read current working directory: Operation not permitted"** (a Mac): the terminal may not read the
  folder it's in, one in Documents, Desktop, Downloads or iCloud. Start from your home folder (`cd ~`), or allow it in
  System Settings › Privacy & Security › Files and Folders.
- **"there's a Nocha on this computer already"**: it was set up from another copy of the code. Run `bin/nocha` in
  that folder, or do what the message says to replace it or have a second one.
- **"port 8787 is taken"**: another program uses it; `NOCHA_PORT=…` in the install folder's
  `.env`.
- **An update from the page didn't go in**: Settings → About says why, and `state/update/update.log` in the data folder
  has all of it. `nocha update` does the same from a terminal.
- **"Landlock off" / "older than 5.13"**: runs can't be confined, so they don't run. A newer kernel,
  or Landlock turned on (`lsm=landlock,…` on the kernel command line). **"no Landlock in the container"** on a
  Mac: update Docker Desktop.
- **"a confined run can't open files in Nocha's folders"**, or runs that fail with `EACCES` on their own job's
  files: the lock on each job doesn't work on your notes or Nocha's data. On a Mac, change
  [Docker Desktop's file sharing](#docker-desktop-on-a-mac). On Linux, use Docker Engine instead of Docker Desktop, and
  keep both folders on this computer's own disk.
- **"belongs to uid …, and Nocha runs as uid …"**: a folder Docker made itself (the path in `.env`
  didn't exist). `sudo chown -R $(id -u) <the folder>`, or `bin/nocha setup` with the right one.
- **"Claude's folder isn't as the image made it"**: the `nocha-claude` volume is from an older image
  (`bin/nocha start` or `update` brings it up to date; if it still says so:)
  `docker volume rm nocha-management             # pending management requests
docker volume rm nocha-claude`, `bin/nocha start`, and sign Claude in again.
- **Jobs held, "Claude isn't signed in"** (in `~alerts`): Settings → AI. Jobs due meanwhile run
  once it's signed in again, within a week.
- **"Claude's usage limit is reached"** (in `~alerts`): nothing to do. The run it refused and the jobs due
  meanwhile wait, and run when the limit resets. A reply refused at the limit says when to ask again.
- **A job failed**: its post in `~alerts` says why; the whole run is in the data folder's
  `state/runs/<job>/`. `bin/nocha exec bin/nocha-runs start <job>` tries it again.
- **unhealthy** in `docker ps`: `bin/nocha logs`, then `bin/nocha restart`.

## What's still specific to one person

Nocha is single-user: whoever gets in sees everything. This computer gets in without signing in, any other
device with a passkey ([above](#reach-it-from-your-phone)). The vault's folders are settings
(`[folders]` above); the Journal and the DM with Nocha (`dm-assistant`) are built in and keep those names.
