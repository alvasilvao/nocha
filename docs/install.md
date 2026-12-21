# Install Nocha and its jobs

Nocha runs in Docker, one way on every computer: `bin/nocha`, which sets it up, updates it and starts
it from [compose.yml](../compose.yml). One container has it all: Nocha (the web page), its scheduler
(jobs at their times, the housekeeping), the jobs' runner (Claude Code, confined with Landlock) and
thread replies.

Three folders, kept apart:

| | What | Where | Git |
|---|---|---|---|
| **The code** | this repo: Nocha (`web/`), the scripts (`bin/`, `lib/`), the job templates (`templates/`), the image (`docker/`) | wherever you clone it | this repo; `bin/nocha update` puts a new version live |
| **Your notes** | a folder of markdown notes in Obsidian's format: an existing vault, or a new empty folder | anywhere (`NOCHA_NOTES`) | yours; Nocha keeps a history in it only if you choose so (Welcome) |
| **Nocha's data** | your jobs (`jobs/`), Nocha's database and outbox (`state/`), transcripts (`logs/`), settings (`nocha.toml`), secrets (`.env`) | `~/nocha` by default (`NOCHA_DATA`) | its own repo, private: never push it anywhere public |

Your notes and the data folder are **mounted, never copied**: Nocha works on them where they are, so
Obsidian, sync and backups go on as before. Inside the container they're `/notes` and `/data`.

## Requirements

- **Docker** with Compose (`docker compose version`). On Linux, Docker Engine 28 or later: before 28,
  other computers on your network could reach a port published on 127.0.0.1, and Nocha has no
  login (`bin/nocha setup` warns). Rootful Docker only: rootless Docker and Podman map users
  differently, and Nocha's files in your folders wouldn't be yours. Docker Desktop on Mac and
  Windows isn't tried yet: `bin/nocha update` tells you if its Linux can't confine runs.
- **Linux 5.13 or later with Landlock** (current Ubuntu, Debian, Fedora) where the container runs:
  every run is confined with it and refuses to start without it. Linux 6.7 or later also holds a run's
  network: it connects only to its own proxy, which lets it reach public addresses on ports 80 and 443
  (`NOCHA_RUN_PORTS`), never this computer, the local network or the tailnet, so never Nocha; with
  `web = false`, only Claude's own service ([what a job can do](what-a-job-can-do.md)).
- **git**, to get the code and update it. An amd64 computer (arm64, for Apple Silicon and a Raspberry Pi, isn't tried yet).
- A **Claude Pro, Max or Ultra subscription**, your own. Jobs and replies run the official Claude Code,
  unchanged, on it, so they count towards its usage like your own sessions do (an API key isn't used:
  runs never get one). Subscription limits assume ordinary personal use: a few jobs a day is that,
  many jobs running all day may not be. Nocha signs in on its own, with Claude Code's own sign-in, in a
  terminal on the computer Nocha runs on: `bin/nocha exec claude auth login`. Welcome and
  Settings → Claude offer the same from the page (a link to open, a code to paste back). Its sign-in
  is the Docker volume `nocha-claude`, never your `~/.claude`, so jobs
  don't see your own settings, memory or other projects. Your Claude Code agents and skills don't show
  up in Nocha for that reason. Without a sign-in Nocha works, but nothing posts or answers.
- Optional: **Tailscale**, to reach Nocha from your phone.

## Install

```sh
git clone git@github.com:alvasilvao/nocha.git ~/code/nocha && cd ~/code/nocha && bin/nocha setup
```

The repo is private for now: the computer needs an SSH key on a GitHub account with access to it
(`ssh-keygen -t ed25519`, then `~/.ssh/id_ed25519.pub` in GitHub → Settings → SSH and GPG keys).

`setup` is the whole install:
1. **It checks this computer** and lists everything that's missing at once: Docker and Compose, that you
   can use Docker without sudo, Landlock in the kernel, the ports (8787, and 8788 for trying updates),
   and 3 GB free for the image. If only Docker is in the way (on Linux), it offers to fix it, asking
   each time: install it with Docker's own script (get.docker.com), start it, or add you to the `docker`
   group (as good as root on this computer). It carries on without logging out and in; plain `docker`
   commands of yours need that once.
2. **It asks where your notes are** (or `--notes DIR`): an Obsidian vault, or a new empty folder.
   `--data DIR` puts Nocha's data somewhere other than `~/nocha`. Both stay outside the code folder.
3. **It builds Nocha and starts it** (`bin/nocha update`; a few minutes). With `--no-start` it stops
   before this.

The settings are in `.env` next to `compose.yml` (git-ignored). To change something, run `setup` again,
then `bin/nocha start`:
- `NOCHA_NOTES`, `NOCHA_DATA`: the two folders, as full paths. It makes the data folder if it isn't there.
- `NOCHA_UID`, `NOCHA_GID`: you. Nocha runs as you, so what it writes in your folders is yours.
- `TZ`: this computer's time zone. Jobs run at its times (07:00 is yours, not UTC's).
- `NOCHA_GIT_NAME`, `NOCHA_GIT_EMAIL`: from your git config. Nocha's commits in your vault are in your name.
- Optional, by hand: `NOCHA_PORT` (8787), `NOCHA_CONTAINER` (`nocha`). A second Nocha on the same computer
  needs both changed, plus `NOCHA_CLAUDE_VOLUME`, in its own `.env` (`NOCHA_ENV_FILE=path bin/nocha …`).

Then open http://127.0.0.1:8787 on that computer (over SSH: `ssh -L 8787:127.0.0.1:8787 you@computer`
from yours, then the same address there). A new install opens on **Welcome**, which walks through the notes it
found, signing Claude in, the phone, a first job from a template, and running it now. On the first
start Nocha makes its data folder (`bin/nocha-init`): `jobs/`, `state/`, `logs/`, `nocha.toml`, a
`.gitignore`, push keys in `.env`, and its own git repo with a first commit.

An existing vault works as it is. A new empty folder fills in as you write (a daily note a day in
`Daily/`, from `Templates/Daily.md` if you write one).

**A history of your notes.** Jobs and Claude write in your notes, so Nocha can keep a history of
them: every 15 minutes it commits what changed (`bin/notes-commit`), in a git repo inside the folder,
on this computer only, and any change can be undone. It never does so unasked: Welcome's first step
asks, and until you choose it leaves the folder alone (and won't make a job that changes notes). If
your notes are a git repo of yours already, it says so, and warns when that repo has a remote:
whatever pushes there (you, or a plugin like Obsidian Git) would push Nocha's commits too. The choice
is kept in the data folder's `state/notes-history` (`on` or `off`). Welcome also lists links in your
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
data folder's `state/runs/`; a run that fails, or is stopped after its time, is posted to `#alerts`.
`bin/nocha status` shows Nocha's own check (`/api/health`: the database answers, the scheduler still
looks every minute); `docker ps` shows it as healthy or unhealthy.

## Update

```sh
git pull
bin/nocha update
```

`update` puts a new version live only once it has shown it works, so a failed update leaves Nocha
as it was:
1. It builds an image from this checkout.
2. It tries it on a copy of your data (the database, the notes without their history, the jobs
   read-only) on port 8788 (`NOCHA_SMOKE_PORT`), without the scheduler: every page, live updates, the
   request checks, Landlock, a clean stop. The copy is thrown away after.
3. It waits for a run that's going (up to 25 minutes), and backs up the database
   (`state/nocha.db.before-update`).
4. It switches. If the new version doesn't answer, it goes back to the one before by itself.

`bin/nocha rollback` goes back to the version before the last update. It puts back the database from
before that update only if the update changed the database's tables. Two versions are kept: the live
one and the one before.

If `update` is stopped while it switches (Ctrl-C), it starts the version before again rather than
leave none running.

Later, with releases, `bin/nocha update` will pull a published image instead of building one
(`bin/nocha update IMAGE` does that already). Claude Code is pinned in the image
(`CLAUDE_CODE_VERSION` in `docker/Dockerfile`): a new one comes with an update of this repo, and
never by itself.

## How the folders connect

- The data folder's **`nocha.toml`** says where in `/notes` the notes are and more. Its paths are the
  container's (`/notes`, `/data`), not this computer's:
  ```toml
  notes = "/notes"                        # the vault (a folder inside /notes works too)
  hosts = ["me.tailnet-name.ts.net"]      # names Nocha answers to besides 127.0.0.1 (optional)
  tailscale_users = ["you@github"]        # who gets in from the tailnet (bin/nocha phone sets it)
  reply = "bin/nocha-reply"                 # what answers replies in threads (optional; the default)

  [folders]                               # folders in the vault with a meaning (optional; the defaults)
  daily = "Daily"                         # a note a day, shown as #daily
  daily_template = "Templates/Daily"      # a new daily note starts from this note, if it's there
  jobs = "Jobs"                           # a job's channel gets its folder here: Jobs/<label>
  claude = "Claude"                       # your direct messages with Assistant: questions and answers
  dms = "DMs"                             # your DMs with other agents, a folder each (DMs/Tutor)
  attachments = "Attachments"             # pictures and files you paste or drop in Nocha
  ```
  `reply` is a command with three subcommands: `start <unit> <max-seconds> <spec-file>`, `stop <unit>`
  and `running <unit>` (prints its state, exits 0 while it runs). The default, `bin/nocha-reply`, runs
  Claude on the reply (`bin/bot-reply`) as a process of its own, confined, with memory and time limits.
  A path that isn't absolute is in the code folder. `reply = ""` makes Nocha a plain inbox: posts
  still take your own replies, but nothing answers them, and Direct messages and Agents aren't there.

  Set `[folders]` before those folders hold notes (or move a folder when you change its name), and
  `bin/nocha restart` after a change. If the vault's rules (`.claude/settings.json`, below) name these
  folders, change them there too. `bin/nocha exec bin/nocha-config` prints what Nocha uses.
- The vault's own rules for Claude (what a conversation may write, what's off limits) are in the vault,
  in `.claude/settings.json`. Claude Code reads them there in any conversation in the vault, and
  Nocha applies them to replies in job threads.
- Each job is a folder in the data folder's `jobs/<name>/` with a `job.toml` ([Write a job](writing-a-job.md)).
  A job made from a template (`template = "study"`) uses the code's `templates/study/` for its prompt
  and scripts: an update updates every job made from it, and leaves your own files alone.

## Your first job

Welcome makes one from a template, and so does **New job** in Nocha. From the terminal:

```sh
bin/nocha exec bin/job-new --list                       # the templates: brief, check-in, daily-review, lesson, study, watch
bin/nocha exec bin/job-new daily-review daily-review    # a job from a template (it runs at its job.toml's times)
bin/nocha exec bin/job-new --blank football --label Football --icon ⚽ --at 07:30   # your own
```

A job of your own needs its prompt written: `prompt.md` in its folder in the data folder
(`~/nocha/jobs/football/prompt.md`).

A job's channel appears in Nocha with its first post. To run one now: **Run now** on its page,
`/run <name>` in Nocha, or `bin/nocha exec bin/nocha-runs start <name>`. How to write one:
[Write a job](writing-a-job.md).

## Reach it from your phone

Nocha listens on 127.0.0.1 only. The way in from elsewhere is [Tailscale](https://tailscale.com), and
Nocha comes with its own: a second container next to Nocha (`compose.yml`), which does nothing until
you sign it in. Nothing to install on this computer, and nothing on the phone either: Funnel is on by
default.

**Settings → Phone & devices** (or Welcome's Phone step) does it all in the browser:

1. **Connect Tailscale**: a sign-in link. Sign in, or make a free account; Nocha joins your tailnet as
   a machine called `nocha` and is served at `https://nocha.<tailnet>.ts.net`, with HTTPS. If your
   tailnet hasn't HTTPS certificates on yet, the page gives Tailscale's link to turn them on, once.
2. **Funnel**, on by default: any device reaches the address from anywhere, no Tailscale app, and
   signs in with a passkey; without one, only the sign-in and pairing pages answer. Tailscale's
   relays pass the encrypted connection through to this computer without reading it (unlike
   Cloudflare Tunnel, which decrypts on its servers). Tailscale may ask you to allow Funnel for the
   tailnet, once (the page links to it); until then Nocha is on the tailnet only. Funnel is free, in
   beta, and limited in bandwidth. Turned off in Settings → Phone & devices, it stays off.
3. **Add a device**: a QR code with a one-time link (10 minutes). Opened on the phone (through Funnel,
   or on the tailnet), it makes a passkey there (Face ID, a fingerprint or the device's code).

With Funnel off, the address works only on your own devices with Tailscale, signed in to the same
account.

From a terminal instead: `bin/nocha phone` (the sign-in link, then the address, with QR codes if
`qrencode` is installed) and `bin/nocha pair` (a link that adds a device). `bin/nocha update` offers
`phone` the first time.

On the phone, open the address and add it to the Home Screen: it installs as an app, and push
notifications need that. On an iPhone the Home Screen app keeps its own sign-in apart from Safari's:
sign in there once with the same passkey.

**Keep the address.** Passkeys and push notifications belong to it. It's the shipped Tailscale's name and
your tailnet's, kept in the data folder's `state/tailscale/` (not in git): it stays the same across
updates and if this computer is renamed. Signing it out, removing that folder or moving to another
tailnet gives a new address, and every device is added again.

**Who gets in.** This computer always (127.0.0.1, not through serve). From the tailnet: the login the
shipped Tailscale was first signed in as, plus any in `tailscale_users` in `nocha.toml`; nobody else
without a passkey. Through Funnel: only with a passkey. Tailscale marks each request (and removes any
header a sender put there to look like you), so Nocha tells them apart. Passkeys and their sessions:
Settings → Phone & devices (remove a device there, and it's signed out at once). Lost every passkey? `bin/nocha
pair` on this computer.

Nocha never gets the Tailscale container's socket: a run with a shell could reach that. They share files
in `state/tailscale/`, which runs can neither read nor write.

**Tailscale already on this computer?** `bin/nocha phone` uses that one then: it runs `tailscale serve`
(`https://<machine>.<tailnet>.ts.net`, or `:8443` if 443 is taken), adds that name to `hosts` in
`nocha.toml` (Nocha refuses names it doesn't know) and your Tailscale login to `tailscale_users`,
restarts Nocha and prints the address. Running it again changes nothing. If it stops on the way, it
says why: Tailscale not signed in, MagicDNS or HTTPS off for the tailnet (admin console), or on Linux
`sudo tailscale set --operator=$USER`. The shipped Tailscale then stays idle, until you
sign it in (Settings → Phone & devices → Use Nocha's own address): Nocha then has its own name, whatever this computer is called. Funnel on that one is
yours to turn on: `bin/nocha phone --funnel` (`--no-funnel` turns it off); Nocha asks for a passkey for what
comes through it all the same. Until then the address is on the tailnet only, and so is the link that adds a device: the phone needs
Tailscale on to open it (and, signed in as you, needs no passkey).

## Settings and secrets

There are two `.env` files:
- **Next to `compose.yml`**, in the code folder: where things are and who Nocha runs as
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
  - **Voice**: `MODEL_API_KEY`, a key for Meta's speech-to-text (Muse Voice Transcribe, about $0.18 an
    hour of audio, from dev.meta.ai). Paste it in Welcome or Settings → Voice, which writes it here.
    Without it Nocha shows no mic. Your recordings go to Meta to be written out.
  Voice's settings are in `nocha.toml`, all optional:
  ```toml
  [voice]
  task_words = ["task"]        # a capture starting with one is a to-do ("Task: call the bank")
  price_per_hour = 0.18        # what transcription costs you (USD an hour), for the usage on /settings
  keywords = "Voice/Keywords"  # a note whose lines help spell names right ("" for none)
  languages = ["English"]      # the languages you speak in, e.g. ["English", "Spanish"]
  ```

## Back up

`bin/nocha-backup` runs every night at 03:30 (the scheduler's `nocha-backup`; a failure goes to `#alerts`) and keeps a
history **on this computer only**. It never pushes anywhere: your notes and Nocha's database (your
posts, threads and conversations) stay private.
1. It dumps Nocha's database as SQL text into the data folder's `backup/nocha.sql`. That's a
   consistent snapshot while Nocha writes, and it keeps the schema version.
2. It commits the data folder (jobs, `nocha.toml`, that dump; never `state/`, `logs/` or `.env`).
3. It commits the vault (`bin/notes-commit`, which also runs every 15 minutes), if you chose a history
   of your notes.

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
(or `--notes DIR`), `bin/nocha start`. Inside the container the paths don't change, so jobs, Claude's
sessions and threads go on. To move the code: move the folder, then `bin/nocha start` from the new place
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
   git clone git@github.com:alvasilvao/nocha.git ~/code/nocha && cd ~/code/nocha && bin/nocha setup --notes ~/notes --data ~/nocha
   ```
   Use the same version or a newer one than the old computer ran (`git log -1`): an older one doesn't
   know a newer database.
3. **Sign Claude in** (Settings → Claude): its sign-in is in a Docker volume, not in the folders. Jobs due
   before that wait for it.
4. **The phone.** With the Tailscale that comes with Nocha, the address moves with the data folder, and
   devices go on as before. If the old one used the computer's own Tailscale, the address has that
   computer's name: run `bin/nocha phone` on the new one, open the new address on the phone, and turn
   notifications on again there.

Leave the old one stopped (it stays so after a reboot) until the new one has run a job, then
[remove it](#remove). Until then going back is `bin/nocha start` there, without what changed on the new one.

## Remove

```sh
bin/nocha stop
docker compose -p nocha down                  # the container and its network
docker volume rm nocha-claude                 # Claude's sign-in, if you want it gone too
docker rmi $(docker images -q nocha)          # Nocha's images (about 1 GB each)
tailscale serve --https=443 off             # if you used bin/nocha phone (8443 if it took that)
```

Your data folder and your notes stay where they are.

## What leaves this computer

Nocha keeps your notes, posts and conversations here, and its backups too. What goes out:
- **To Anthropic**, by Claude Code: what a job or a reply works on (its prompt, the notes and pages
  it reads), as with any Claude Code session.
- **Web pages**: a job with `web = true` searches and reads the web. Nocha itself fetches the
  pages you link in posts and notes, for their titles and previews (and YouTube's oEmbed for videos).
- **Voice**, only with a voice key: your recordings, to Meta, to be written out.
- **Push notifications**: through your phone's push service (Apple's, Google's or Mozilla's),
  encrypted so they can't read them.
- **Tailscale**, if you use it: its coordination server knows your devices; the traffic between them
  is encrypted end to end.

Nothing else: no analytics, no accounts, no hosted service.

## When something's wrong

`bin/nocha status` and `bin/nocha logs` first. What Nocha says, and what to do:
- **"you can't use Docker without sudo"**: `bin/nocha setup` offers to fix it. By hand: add yourself to the `docker` group (`sudo usermod -aG docker
  $USER`, then log out and in). Being in that group is as good as root on this computer.
- **"port 8787 is taken"** (or 8788, for trying updates): another program uses it; `NOCHA_PORT=…` in the code folder's
  `.env` (for 8788: `NOCHA_SMOKE_PORT=8798 bin/nocha update`).
- **"Landlock off" / "older than 5.13"**: runs can't be confined, so they don't run. A newer kernel,
  or Landlock turned on (`lsm=landlock,…` on the kernel command line).
- **"belongs to uid …, and Nocha runs as uid …"**: a folder Docker made itself (the path in `.env`
  didn't exist). `sudo chown -R $(id -u) <the folder>`, or `bin/nocha setup` with the right one.
- **"Claude's folder isn't as the image made it"**: the `nocha-claude` volume is from an older image.
  `docker volume rm nocha-claude`, `bin/nocha start`, and sign Claude in again.
- **Jobs held, "Claude isn't signed in"** (in `#alerts`): Settings → Claude. Jobs due meanwhile run
  once it's signed in again, within a week.
- **A job failed**: its post in `#alerts` says why; the whole run is in the data folder's
  `state/runs/<job>/`. `bin/nocha exec bin/nocha-runs start <job>` tries it again.
- **unhealthy** in `docker ps`: `bin/nocha logs`, then `bin/nocha restart`.

## What's still specific to one person

Nocha is single-user, without a login (the tailnet is the lock). The vault's folders are settings
(`[folders]` above); the `#daily` channel and the DM with Assistant (the channel `claude` underneath) are Nocha's own and keep those names.
