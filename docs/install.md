# Install Nocha and its jobs

> **Nocha is in beta.** It's young and changes often, and its agents can edit your notes, so keep a copy of them
> on another disk ([how](#back-up)). It's free and comes as is, without warranty (see the [license](../LICENSE)).

## From zero to your first job

On the computer Nocha will run on: Linux on amd64, or a Mac with Docker Desktop (with its file sharing set to gRPC FUSE:
[Docker Desktop on a Mac](#docker-desktop-on-a-mac)).
You need curl, about 3 GB free, and [an AI Nocha can use](writing-a-job.md#the-ai-a-job-runs-on): a subscription such as
ChatGPT or GitHub Copilot, an API key, or a model on your own computer.

1. **Get it and set it up**, in a terminal:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/alvasilvao/nocha/release/install.sh | bash
   ```
   To read the script first, open that address in a browser. It says what's missing, if anything is, and offers to install or start Docker (on a Mac: opens its download page, or Docker Desktop). It asks for your **space**, the folder that holds your notes and Nocha's own data, and
   whether to open Nocha in your browser when it's done, then downloads Nocha, which takes a few minutes, and ends with **Nocha is running**, its address and what's next.
2. **Open http://127.0.0.1:8787** in a browser on that computer. (Over SSH: `ssh -L 8787:127.0.0.1:8787 you@computer`
   from yours first.) **Finish setting up** is on the left, with the next step marked under **To get started**. **When you want** comes below it after step 5: things to try and to add; ✕ skips one, **Skip all** the lot.
3. **Your name and emoji** sign what you post. The install asked for your space already;
   to use another, Settings → Notes.
4. **Sign in to your AI.** Choose whose, then follow the link there: it ends with a code to type there or a key to paste. Nocha
   picks a model to start with; change it there. For a model of your own, give its server's address instead.
5. **Superpower your notes.** One button makes the jobs Nocha comes with: an evening check-in, a review of each day's note, recaps, your
   morning, and picks from what you write. Add your city for its news and the weather, and what you're learning for a tutor, if you like. Their posts appear
   on the left as they run; write under a post, and the job answers. Any other job is in **New job**.
6. **Write today's note.** A few rough lines are enough: it's what those jobs work from. Nothing comes to mind? A button there adds a first line.

That's all Nocha needs. **When you want** has the rest: a channel to try, a DM to an agent, your calendar,
[your phone](#reach-it-from-your-phone) and dictation.

Something didn't work? [When something's wrong](#when-somethings-wrong). The rest of this page is the
reference: what each part does, and how to change, update, back up and move it.

## What runs, and where things are

Nocha runs in Docker, one way on every computer: `bin/nocha`, which sets it up, updates it and starts
it from [compose.yml](../compose.yml). One container has it all: Nocha (the web page), its scheduler
(jobs at their times, the housekeeping), the jobs' runner ([Pi](https://github.com/earendil-works/pi), confined with Landlock) and
thread replies.

The installation manages one active space.

| | What | Where | Git |
|---|---|---|---|
| **Nocha's install** | the launcher (`bin/nocha`), `compose.yml`, the Dockerfile, this computer's settings (`.env`). No code: that's in the image | `~/.local/share/nocha` (`NOCHA_APP`) | none; `nocha update` replaces its files |
| **Your notes** | a folder of markdown notes in Obsidian's format: an existing vault, or a new empty folder | `~/Nocha` by default (`NOCHA_SPACE`) | yours; Nocha keeps a history in it only if you choose so (Settings → Notes) |
| **Nocha's data** | your agents (`agents/`) and jobs (`jobs/`), Nocha's database, conversations and outbox (`state/`), transcripts (`logs/`), what the AI used (`usage.jsonl`), the nightly dump (`backup/`), settings (`nocha.toml`), your instructions for your notes (`instructions.md`) | `.nocha/` inside the space | its own repo, private: never push it anywhere public |

Commands below are written `bin/nocha …`, run from the install folder; `nocha …` is the same from anywhere,
when `~/.local/bin` is on your PATH. (To work on Nocha's code, clone the repo instead: [Contributing](../CONTRIBUTING.md).)

Docker mounts your space at `/notes` and its private directory at `/data`. An empty read-only
mount hides `/notes/.nocha` from tools with access to notes. Keep `.nocha/` out of file sync,
shared folders and public repositories. It contains executable jobs, a live database and device sessions.
In these pages, **the data folder** is this `.nocha/`.

### What isn't in your space

Nearly everything is in the space, so copying that folder, hidden files included, copies your Nocha. These stay outside it:

| What | Where | If it's lost, or you move |
|---|---|---|
| **Your AI sign-ins**: subscriptions and the OpenAI, Claude, OpenRouter, OpenCode Go and Z.AI keys. Every space of the installation uses them | the Docker volume `nocha-pi` | sign in again (Settings → AI) |
| **Nocha's other keys**: voice, web search, a model server of your own, calendar addresses, notifications | the Docker volume `nocha-secrets`, a folder per space | add them again in Settings, and turn notifications on again on each device |
| **Nocha's Tailscale sign-in** and its certificates | the Docker volume `nocha-tailscale`, a folder per space | sign in again (Settings → Phone & devices); [the address may change](#reach-it-from-your-phone) |
| **A second copy** of Nocha's data's history, and of your notes' when you keep one | the Docker volume `nocha_recovery`, a folder per space | it's made again from the ones in your space, if they're still there |
| **This computer's settings**: which space is open, its ID, your user ID, time zone, port and versions | `.env` in the install folder | setup writes them again; a port or name you set by hand, you set again |
| **Nocha's program**: the launcher and the Docker images | the install folder, `~/.local/bin/nocha`, Docker | the install downloads them |
| **What a browser keeps**: text and recordings not sent yet, copies of pages for offline, how lists look there | each browser or phone | what wasn't sent yet is lost; the rest comes back |
| **Passkeys** | each device, or its Apple or Google account | add the device again |

Some of it is only passing through: requests to the updater (the Docker volume `nocha-management`), Docker's own short log
of the containers, and the copy of your notes and jobs an update is tried on, deleted after. [Start fresh](#start-fresh)
puts the data from before beside the space, not in it.

So no key of Nocha's is in the space. An older version kept some there (`.nocha/.env` and `.nocha/state/tailscale/node/`): the
first start of this one moves them to Docker, and going back with `nocha rollback` puts `.nocha/.env` back. Copies and
backups of the space from before still have them. A key you wrote in a note or a job is wherever you put it. What Nocha writes for you to read is among your notes, not in `.nocha/`: posts, threads and DMs, saved articles.

## Existing installations

Run `bin/nocha space` to check the active folder. If your installation already uses a space,
keep its hidden `.nocha/` folder with your notes.

If you still keep Nocha data and notes in separate folders, stay on your current version
until you have converted the installation. Back up both folders before making changes.
This version requires a space and does not include a conversion command.

If a space switch is interrupted and leaves `.env.before-space` in the installation,
run `bin/nocha recover-space` to restore the previous settings.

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
  `web = false`, only the service of the AI you chose ([what a job can do](what-a-job-can-do.md)).
- **curl**, to install it, and **git** if you want the name on Nocha's commits taken from your git config. An amd64 computer with Linux, or a Mac (jobs run
  there, though it's less tried). On Linux on arm64, such as a Raspberry Pi, it's
  the same: it installs and starts, and jobs aren't tested yet.
- An **AI of your own**: a subscription (ChatGPT, GitHub Copilot, Kimi Code, Grok, OpenCode Go or Z.AI), an OpenAI, Claude or
  OpenRouter API key, or a model on a server of yours ([the list](writing-a-job.md#the-ai-a-job-runs-on)). Jobs and replies count towards its usage
  or its bill. Subscription limits assume ordinary personal use: a few jobs a day is that, many jobs running all
  day may not be. Sign in from Settings → AI, or in a terminal on the computer Nocha runs on: `bin/nocha exec pi`, then
  `/login`. The sign-in is in the Docker volume `nocha-pi`, apart from any Pi of your own, so jobs don't see your
  settings or other projects. Without one Nocha works, but nothing posts or answers.
  A Claude subscription can't be used: Nocha no longer runs Claude Code
  ([coming from a version that did](#coming-from-a-version-with-claude-code)). Claude's models are there with a
  Claude API key, GitHub Copilot, OpenCode Go or OpenRouter.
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
2. **Choose your space.** Use the default `~/Nocha`, an existing folder or an Obsidian vault.
   Pass `--space DIR` to choose in advance. The launcher asks for trust before opening an existing
   space because its scripts and configuration can run on your computer. Only accept spaces you trust.
3. **It downloads Nocha and starts it** (`bin/nocha update`; a few minutes). With `--no-start` it stops
   before this.

The settings are in `.env` next to `compose.yml` (git-ignored). To change something, run `setup` again,
and Nocha starts again with it:
- `NOCHA_SPACE` is the full path. The launcher records `NOCHA_SPACE_ID` to detect missing or replaced folders.
- `NOCHA_UID`, `NOCHA_GID`: you. Nocha runs as you, so what it writes in your folders is yours.
- `TZ`: this computer's time zone. Jobs run at its times (07:00 is yours, not UTC's).
- Optional, by hand: `NOCHA_NAME`, what Nocha calls you until you choose a name in Settings → Profile.
- `NOCHA_GIT_NAME`, `NOCHA_GIT_EMAIL`: from your git config. Nocha's commits in your vault are in your name.
- Optional, by hand: `NOCHA_PORT` (8787), `NOCHA_CONTAINER` (`nocha`). A second Nocha on the same computer
  needs both changed, in its own `.env` (`NOCHA_ENV_FILE=path bin/nocha …`).

Then open http://127.0.0.1:8787 on that computer (over SSH: `ssh -L 8787:127.0.0.1:8787 you@computer`
from yours, then the same address there). **Finish setting up**, on the left,
has the rest ([above](#from-zero-to-your-first-job)). On the first
start Nocha makes its data folder (`bin/nocha-init`): `jobs/`, `state/`, `logs/`, `nocha.toml`, a
`.gitignore`, and its own git repo with a first commit.

An existing vault works as it is. A new empty folder fills in as you write (a daily note a day in
`Journal/`, from `Templates/Daily.md` if you write one).

**A history of your notes.** Jobs and agents write in your notes, so Nocha can keep a history of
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
[start fresh](#start-fresh) or to leave it. With no terminal it updates; use `nocha space DIR` to change spaces.

The **updater** runs alongside Nocha. It starts Tailscale, changes the active space and installs the latest published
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

**Pair only devices you trust.** Every signed-in device can choose a vault, manage updates on release
installations, change Tailscale settings and add or remove devices. Pairing is enough. You can sign a
device out or remove its passkey in **Settings → Phone & devices**.

`update` puts a new version live only once it has shown it works, so a failed update leaves Nocha
as it was:
1. It downloads the newest release's image (`ghcr.io/alvasilvao/nocha`) and takes the install folder's files from it.
   If the download fails, it stops there: it never builds from code.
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

Pi comes in the image. Its version is pinned (`PI_VERSION` in `docker/Dockerfile`): a new one comes with an update of
Nocha, and never by itself.

### Coming from a version with Claude Code

Nocha now runs everything on Pi. After the update your notes, posts, jobs and settings are as they were, and:
1. **Choose an AI** in Settings → AI, if Claude was the one in use. Until then jobs wait and nothing answers.
2. **Give a model to the jobs and agents that were set to Claude.** The same page lists them. Each waits until you do:
   Nocha never sends its work to another company by itself.
3. Threads from before carry on, with a new conversation that starts from the post and the thread.

Nocha no longer reads the `.claude/` folder in your notes. If you changed its rules, name the folders that threads and
DMs may not change in `nocha.toml` ([`[conversations]`](#how-the-folders-connect)), and copy instructions of your own
(`.claude/AGENTS.md`) to Settings → Instructions. Nocha leaves the folder as it is. The old sign-in stays in the Docker volume `nocha-claude`, which Nocha no
longer uses; keep it while you may still want to `rollback`.

**Installed with `git clone -b release`** (how it was done before)? `git pull && bin/nocha update` there, once:
it moves Nocha to `~/.local/share/nocha` with its settings; notes, data and sign-ins stay where they are. The
clone can be deleted afterwards.

## How the folders connect

- The data folder's **`nocha.toml`** says where in `/notes` the notes are and more. Its paths are the
  container's (`/notes`, `/data`), not this computer's:
  ```toml
  notes = "/notes"                        # the root of the space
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

  [conversations]                         # threads and DMs (optional; the default)
  read_only = ["{jobs}"]                  # folders they may read but not change, e.g. ["{jobs}", "Archive", "Study"]
  ```
  `reply` is a command with three subcommands: `start <unit> <max-seconds> <spec-file>`, `stop <unit>`
  and `running <unit>` (prints its state, exits 0 while it runs). The default, `bin/nocha-reply`, answers
  the reply (`bin/bot-reply`) as a process of its own, confined, with memory and time limits.
  A path that isn't absolute is in Nocha's code, in the image. `reply = ""` makes Nocha a plain inbox: posts
  still take your own replies, but nothing answers them, and DM agents and Agents aren't there.

  Without `daily`, the daily notes' folder, name format and template are the ones set in Obsidian (Periodic Notes or
  Daily notes), else what the notes you have show, else `Journal/` and `YYYY-MM-DD`. `daily_format` sets the format
  (`YYYY/MM/YYYY-MM-DD`, say). Settings → Notes shows them and can change them.

  Set `[folders]` before those folders hold notes (or move a folder when you change its name), and
  `bin/nocha restart` after a change. If `[conversations]` names one of these
  folders by its own name rather than as `{jobs}`, change it there too. `bin/nocha exec bin/nocha-config` prints what Nocha uses.
- **What a conversation may do in your notes** (a thread, a DM) is in `nocha.toml`'s `[conversations]`: it may read and change
  them all, except the folders in `read_only`. Threads' notes, `.channel` tags and the `.claude/`, `.git/` and
  `.obsidian/` folders are never its to change. The web is as the agent or job allows.
  How the notes are laid out and what an answer may change is in Settings → Instructions: change it there and your text
  is kept as `instructions.md` in the data folder, in place of Nocha's default. An `AGENTS.md` at the top of your notes is followed too.
- Each job is a folder in the data folder's `jobs/<name>/` with a `job.toml` ([Write a job](writing-a-job.md)).
  A job made from a template has its own copy of the prompt and scripts: an update never changes
  your jobs, only what new ones start with.

## Your first job

Tell Nocha in its DM what you want done, or pick a ready idea or a template on **New job**. From the terminal:

```sh
bin/nocha exec bin/job-new --list                       # the templates: brief, check-in, city, daily-review, morning, study, watch, …
bin/nocha exec bin/job-new daily-review daily-review    # a job from a template (it runs at its job.toml's times)
bin/nocha exec bin/job-new --blank football --label Football --icon ⚽ --at 07:30   # your own
```

A job of your own needs its prompt written: `prompt.md` in its folder in the data folder
(`~/Nocha/.nocha/jobs/football/prompt.md`).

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

**Keep the address.** Passkeys, notifications and the home screen app belong to it. Its sign-in is kept in the
Docker volume `nocha-tailscale`, so it stays the same across updates and if this computer is renamed. On a new computer you sign
in again: remove the old Nocha from your tailnet first (Tailscale's Machines page) so the new one can have its name. Another
name or another tailnet is a new address, and every device is added again.

Nocha never gets the Tailscale container's socket: a run with a shell could reach that. They share files
in `state/tailscale/`, which runs can neither read nor write.

**A proxy of your own** (this computer's `tailscale serve`, say): it must send `X-Forwarded-For`, and its
name goes in `hosts` in `nocha.toml`. Devices are added the same way. A proxy that doesn't send it makes
everyone look like this computer, so they'd all get in.

## Settings and secrets

**This computer's settings** are in `.env`, next to `compose.yml` in the install folder: where things are and who Nocha runs as
(`NOCHA_SPACE`, `NOCHA_UID`, `TZ`, `NOCHA_PORT`, …). `bin/nocha setup` writes it; `bin/nocha update`
adds the versions (`NOCHA_IMAGE`, `NOCHA_PREVIOUS`).

**Nocha's keys** are in `keys.env` in the Docker volume `nocha-secrets`, not in your space. Settings writes them. To set one by
hand, write it in a file `.nocha/.env` in your space and run `bin/nocha start`: it's moved to the volume, over the one
there was, and the file is removed. `bin/nocha exec sh -c 'cat "$NOCHA_SECRETS/keys.env"'` shows them all, to keep a copy
somewhere safe or to take them to a new computer the same way. All optional:
  - **Push notifications**: the keys (`VAPID_*`) are made on the first start. Keep a copy: new keys
    mean turning notifications on again on every phone. `VAPID_SUBJECT=mailto:you@example.com` is
    optional (push services may write to it).
  - **Limits**: `NOCHA_MEMORY_MB` (Nocha's own, 2048), `NOCHA_RUN_MEMORY` (a run's, in MB, 3072),
    `NOCHA_RUN_PORTS` (what a run with `web = true` may reach, 80 and 443), `NOCHA_RUN_READ` (more folders
    runs may read: a tool installed elsewhere).
  - **Voice**: set in Settings → Voice, which writes the provider's key here: `MODEL_API_KEY` (Meta's Muse),
    `OPENAI_VOICE_KEY`, `GROQ_VOICE_KEY`, `ELEVENLABS_VOICE_KEY`, `MISTRAL_VOICE_KEY`,
    `DEEPGRAM_VOICE_KEY`, or `CUSTOM_VOICE_URL`, `CUSTOM_VOICE_MODEL` and
    `CUSTOM_VOICE_KEY` (a server of your own with OpenAI's transcription API). With none,
    Nocha shows no mic. Your recordings go to the provider to be written out.

Voice's settings are in `nocha.toml`, all optional:
  ```toml
  [voice]
  task_words = ["task"]        # a capture starting with one is a to-do ("Task: call the bank")
  price_per_hour = 0.18        # what transcription costs you (USD an hour), for the usage on /settings
  keywords = "Voice/Keywords"  # a note whose lines help spell names right ("" for none)
  languages = ["English"]      # the languages you speak in, e.g. ["English", "Spanish"]
  provider = "openai"          # muse, openai, groq, elevenlabs, mistral, deepgram, custom or device (no mic): Settings → Voice
  ```

## Your own calendar

**Settings → Calendar** shows Google Calendar, or any calendar with an iCal address (Outlook, iCloud),
on Nocha's Calendar page. It's read-only: you change events where they are now.

For Google, on a computer (the phone app doesn't show the address): point at the calendar in the list on the
left, then **⋮ → Settings and sharing → Integrate calendar**, copy the **Secret address in iCal format**
and paste it in Nocha. Add as many calendars as you like. Some work and school accounts don't offer the
address.

Anyone with that address can read the calendar, so treat it like a password; Google can reset it on the same
page. Nocha keeps it with [its keys](#settings-and-secrets), outside your space, reads the calendar again about every 15 minutes while you
look at it, and keeps the last copy in `state/calendars/` (neither is in the backups' git history). A job sees
your events only if it has `calendar = true` (the Morning job does): today's titles and times, nothing
else. Nocha warns you before a job gets both that and the web. A new event shows once Google has put it in the feed.

## Back up

`bin/nocha-backup` runs every night at 03:30 (the scheduler's `nocha-backup`; a failure goes to `~alerts`) and keeps a
history **on this computer only**. It never pushes anywhere: your notes and Nocha's database (your
posts, threads and conversations) stay private.
1. It dumps Nocha's database as SQL text into the data folder's `backup/nocha.sql`. That's a
   consistent snapshot while Nocha writes, and it keeps the schema version.
2. It commits the data folder: jobs, agents, `nocha.toml`, that dump, and of `state/` only what can't be made again: the
   agents' conversations (`pi-sessions/`) and a few choices. Not `logs/`, nor the rest of `state/`. Signed-in devices and where
   notifications go are left out of the dump.
   That history is then copied to the recovery volume.
3. It commits the vault (`bin/notes-commit`, which also runs every 15 minutes), if you chose a history
   of your notes.

The copies in the recovery volume (`/recovery/<space-id>/nocha.git`, and `notes.git` when notes history is on) survive
deletion of the space. The old `.nocha/history/notes.git`, when present, stays as a historical snapshot.

**Recover a deleted space** in a new folder, as of the last backup:

```sh
bin/nocha recover ~/notes-recovered     # notes, jobs, settings, posts and conversations; changes nothing else
bin/nocha space ~/notes-recovered       # opens it
```

Your notes are in it only if you kept a history of them: else put a copy of them in that folder before you open it. Run logs aren't in it, and
each device signs in again. If the install's `.env` is gone too, give the space's ID after the folder
(`docker run --rm -v nocha_recovery:/r alpine ls /r` lists them).

The recovery volume is on the same disk. Protect against disk failure by copying the **whole space**, including hidden files, to a private
backup disk while Nocha is stopped.
The copy has everything but [what isn't in your space](#what-isnt-in-your-space): with it, a new install needs
your AI sign-in, your keys and Tailscale again.

**Restore** the database from the last dump:

```sh
bin/nocha restore                 # or: bin/nocha restore path/to/nocha.sql
```

It waits for a run that's going, stops Nocha, builds a new database from the dump (with the image's
sqlite3: nothing to install), checks it, puts it in place and starts Nocha. The database it replaced
is kept as `state/nocha.db.replaced-<when>`. What changed since the dump (messages, reads) is lost.
Each device signs in again with its passkey and turns notifications on again. Nocha's keys aren't in the dump, its git history
or a copy of the space.

## Move it

Run `nocha space` to see the current folder. Run `nocha stop`, move the whole folder including
`.nocha/`, then run `nocha space "/new/path"`. Accept the trust prompt only for your own or reviewed
data. Reopen Nocha. Keep one active copy per space ID. Opening a copy with the same ID while the
original folder still exists is refused.

To initialize another ordinary folder use Settings → Notes → Space or `nocha space DIR`.
To trust a previously initialized space, use the local terminal. The previous space's jobs stop.
Finish pending edits first. Unsent drafts and queued changes stay associated with their original space.

## Move to a new computer

1. Stop Nocha. Copy the entire folder privately, including hidden files, permissions and history.
2. Install Nocha on the new computer and choose the copied space. Review and accept the trust prompt.
3. Sign in to your AI again (Settings → AI), add your other keys (Settings → Voice, Calendar) and sign in to Tailscale
   (Settings → Phone & devices): they [aren't in the space](#what-isnt-in-your-space). Or [take the keys along](#settings-and-secrets).
   Then check jobs, settings, notes and phone access.
4. Keep the old instance stopped. Running both copies could duplicate jobs and Tailscale identities.

## Start fresh

For a new, empty Nocha on the same computer, run the install line again and choose **Start fresh**. It asks once more first,
and deletes nothing:
- **Your notes** aren't touched. You choose again which folder to use.
  In the same one, the new Nocha uses the **Getting started** folder the one before made. What you wrote there stays.
- **Nocha's data** is moved beside the space to `<space>-data-before-<date>`, and the settings to `.env.before-<date>` in the install folder.
  A data folder that's a disk of its own can't be moved like that: Nocha says so, and changes nothing.
- **If the new one can't be set up** (no room, no network, no notes folder chosen, Ctrl-C), the one from before is put
  back and started. If setup created data at the original path, the installer saves it beside the space with an `-unfinished-` suffix.
- **The sign-ins** to your AI stay in their Docker volumes; the new Nocha gets its own, so you sign in again. Your phone
  and other devices are added again too.

To go back, stop Nocha. Keep the new data in a separate private folder, restore the saved data
at the original `.nocha/` path and restore the matching installation `.env.before-<date>` as `.env`.
Run `nocha start` and verify the restored notes and jobs.

## Remove

```sh
bin/nocha stop
docker compose -p nocha down                  # the container and its network
docker volume rm nocha-management             # pending management requests
docker volume rm nocha-pi                     # your AI sign-ins
docker volume rm nocha-secrets nocha-tailscale  # Nocha's other keys, its Tailscale sign-in
docker volume rm nocha_recovery               # the second copy of your notes' and Nocha's data's history, if you want it gone too
docker volume rm nocha-claude                 # Claude's sign-in, only there from an older version
docker rmi $(docker images -q nocha)          # Nocha's images (about 1 GB each)
rm -rf ~/.local/share/nocha ~/.local/bin/nocha  # its install folder
tailscale serve --https=443 off             # if this computer's own Tailscale served it
```

Your space stays where it is: your notes, and Nocha's data in its `.nocha/`. Delete that folder too if you won't come back.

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
- **To the AI you chose** (OpenAI, Anthropic, GitHub, Moonshot AI for Kimi, xAI, OpenCode, Z.AI or OpenRouter, which passes
  it on to the model's maker): what a job or a reply works on, its prompt and the notes and pages it reads. With a
  local model, it goes to the server you gave instead.
- **Web pages**: a job with `web = true` searches and reads the web. Nocha itself fetches the
  pages you link in posts and notes, for their titles and previews (and YouTube's oEmbed for videos), and
  the articles you save to Read later.
- **Web searches**: with a model that has no web search of its own, what a run searches for goes to
  [Exa](https://exa.ai) ([which models](writing-a-job.md#the-ai-a-job-runs-on)).
- **The weather**, if you name a city for the Morning job: the city's name, then its place, go to
  [Open-Meteo](https://open-meteo.com).
- **Calendars**, if you add one: Nocha fetches its iCal address (from Google, say).
- **Voice**, only once it's set up: your recordings, to the provider you chose in Settings → Voice, to be written out.
- **Push notifications**: through your phone's push service (Apple's, Google's or Mozilla's),
  encrypted so they can't read them.
- **To GitHub**, every 6 hours: the question which release of Nocha is the newest, with nothing about you or your
  notes (GitHub sees your address, as any site does). Settings → About turns it off. An update downloads Nocha
  from GitHub.
- **Tailscale**, if you use it: its coordination server knows your devices; the traffic between them
  is encrypted end to end.

Nothing else: no analytics, no account with us, and nothing of yours on our servers.

### OpenRouter with zero data retention

With zero data retention (ZDR), OpenRouter sends what you write only to providers whose policy is not to keep it.
You set it in your OpenRouter account, and it holds for everything Nocha sends there:
1. In OpenRouter's [privacy settings](https://openrouter.ai/settings/privacy), turn on ZDR for every group of models.
2. There too, choose **ZDR only** over Safety Retention. Otherwise some providers may keep prompts to look for abuse.
   Most of Google's models are then unavailable.
3. In Nocha, sign in to OpenRouter in Settings → AI, and pick a model that
   [has ZDR](https://openrouter.ai/api/v1/endpoints/zdr). With one that hasn't, runs fail.
4. Check that every job and agent uses it: one set to another provider's model still sends its text there.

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
- **"pi's folder isn't as the image made it"**: something changed the `nocha-pi` volume. `docker rm -f nocha`,
  `docker volume rm nocha-pi`, `bin/nocha start`, and sign in to your AI again.
- **"Choose a model in Settings → AI"**: no AI is chosen yet, or a job or agent is still set to one Nocha no longer
  uses. Settings → AI lists them.
- **Jobs held, "ChatGPT isn't signed in"**, or another AI's name (in `~alerts`): Settings → AI. Jobs due meanwhile run
  once it's signed in again, within a week.
- **"ChatGPT's usage limit is reached"**, or another AI's (in `~alerts`): nothing to do. The run it refused and the jobs due
  meanwhile wait, and run when the limit resets. A reply refused at the limit says when to ask again.
- **A job failed**: its post in `~alerts` says why; the whole run is in the data folder's
  `state/runs/<job>/`. `bin/nocha exec bin/nocha-runs start <job>` tries it again.
- **unhealthy** in `docker ps`: `bin/nocha logs`, then `bin/nocha restart`.

## What's still specific to one person

Nocha is single-user: whoever gets in sees everything. This computer gets in without signing in, any other
device with a passkey ([above](#reach-it-from-your-phone)). The vault's folders are settings
(`[folders]` above); the Journal and the DM with Nocha (`dm-nocha`) are built in and keep those names.
