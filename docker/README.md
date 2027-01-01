# Nocha's image

How to install, update and run Nocha: [docs/install.md](../docs/install.md) (`bin/nocha`, which
starts this image from `compose.yml`). This page is what's inside.

One image with everything: Nocha (the web page), its scheduler (`bin/nocha-scheduler --run`: jobs at
their times, the housekeeping), the jobs' runner (Claude Code, confined with Landlock:
`lib/claude_run.py`) and thread replies. `docker/start` is its entry: a data folder if there's none,
then Nocha and the scheduler; if either ends, the container ends and Docker starts it again.

- `/data`: the data folder (jobs, Nocha's database, run history, `nocha.toml`, `.env`). Claude's
  sessions and memory are in its `state/claude-projects` (`~/.claude/projects` is a link there, so no
  job can write another's), and Claude's settings file in `state/claude.json`.
- `/notes` mounts the selected space. Its `.nocha/` directory is masked read-only here and available through `/data`.
- `/recovery` holds an independent mirror of each space's notes history when enabled.
- `/home/node/.claude`: Claude Code's sign-in, a named volume (`nocha-claude`), never a folder: its
  config entries must stay root's so runs can't change them, and `docker/start` refuses otherwise.
- It runs as you (compose.yml's `user`, from `.env`'s `NOCHA_UID`). A uid the image doesn't know gets a
  name on start (Node and Claude need one); nothing in the image is setuid, and compose adds
  `no-new-privileges`.
- `NOCHA_SCHEDULER=off`: Nocha alone, no jobs (`bin/nocha update`'s trial of a new version).
- `NOCHA_MEMORY_MB`: Nocha's own memory (2 GB). `compose.yml` limits the container to 6 GB.
- The code (`/app`) is root's: Nocha reads and runs it, never changes it.

Releases publish it for amd64 and arm64 without Claude Code (the Dockerfile's `app` stage;
`.github/workflows/release.yml`); `bin/nocha update` adds that on your computer.

Build one by hand, to look inside: `docker build -f docker/Dockerfile -t nocha-test .` (amd64 or arm64).
A container of it isn't Nocha until `bin/nocha update` starts it.
