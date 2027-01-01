# Nocha's image

How to install, update and run Nocha: [docs/install.md](../docs/install.md) (`bin/nocha`, which
starts this image from `compose.yml`). This page is what's inside.

One image with everything: Nocha (the web page), its scheduler (`bin/nocha-scheduler --run`: jobs at
their times, the housekeeping), the jobs' runner (Pi, confined with Landlock:
`lib/runner.py`) and thread replies. `docker/start` is its entry: a data folder if there's none,
then Nocha and the scheduler; if either ends, the container ends and Docker starts it again.

- `/data`: the data folder (jobs, Nocha's database, run history, `nocha.toml`), the
  space's `.nocha/`. Pi's conversations are in its `state/pi-sessions`, a folder for each place a run works in, and a run
  sees only its own.
- `/notes` mounts the selected space. Its `.nocha/` directory is masked read-only here and available through `/data`.
- `/recovery` holds an independent mirror of each space's notes history when enabled.
- `/home/node/.pi/agent`: the AI sign-ins, a named volume (`nocha-pi`), never a folder: its
  config entries must stay root's so runs can't change them, and `docker/start` refuses otherwise.
- `/secrets`: Nocha's other keys, a named volume (`nocha-secrets`) with a folder per space (`NOCHA_SECRETS`). `bin/nocha` makes the
  folder and moves keys an older version left in the space. Without `NOCHA_SECRETS` they're in `/data/.env`.
- `/run/nocha-management`: requests to the updater, a named volume (`nocha-management`).
- Which of these aren't in the space, and what losing them means:
  [what isn't in your space](../docs/install.md#what-isnt-in-your-space).
- It runs as you (compose.yml's `user`, from `.env`'s `NOCHA_UID`). A uid the image doesn't know gets a
  name on start (Node and Pi need one); nothing in the image is setuid, and compose adds
  `no-new-privileges`.
- `NOCHA_SCHEDULER=off`: Nocha alone, no jobs (`bin/nocha update`'s trial of a new version).
- `NOCHA_MEMORY_MB`: Nocha's own memory (2 GB). `compose.yml` limits the container to 6 GB.
- The code (`/app`) is root's: Nocha reads and runs it, never changes it.

Releases publish it for amd64 and arm64, Pi included (the Dockerfile's `app` stage;
`.github/workflows/release.yml`), and `bin/nocha update` runs it as it is.

Build one by hand, to look inside: `docker build -f docker/Dockerfile -t nocha-test .` (amd64 or arm64).
A container of it isn't Nocha until `bin/nocha update` starts it.
