# Contributing

Bug reports, fixes, docs and ideas are all welcome. For anything big, open an issue first, so we agree on
the direction before you spend time on it.

## Run it from the code

You need Node 22 or later, Python 3.11 or later, and git. From the repo's folder:

```sh
export NOCHA_HOME="$(mktemp -d)" NOTES_DIR="$(mktemp -d)"
cd web && npm ci && npm run dev
```

Then open http://localhost:3000. The first line gives it an empty data folder and empty notes. **Don't skip
it if you use Nocha on this computer**: without it, the dev server uses `~/nocha` and `~/notes`, which may be
your real ones.

This runs the pages, not the scheduled jobs. To try the whole thing in Docker, `bin/nocha setup` in your clone
builds it from your code ([Install](docs/install.md) has the rest); `bin/nocha update` then puts your changes
live, and `bin/nocha deploy` only what's committed and passes the checks. `install.sh` is for using Nocha, not
for working on it: it never builds.

## Where things are

- `web/`: the app, pages and server ([web/README.md](web/README.md))
- `bin/`, `lib/`: the scripts, the scheduler and the job runner
- `templates/`: the jobs New job offers
- `docker/`, `compose.yml`: the image and how it runs

[How it works](docs/how-it-works.md) explains how they fit together.

## Screenshots

`demo/demo.py` runs Nocha on a made-up person's data, in a throwaway folder. After a change to how a page
looks, build and retake the README's pictures (Python's `playwright`, with Chromium):

```sh
(cd web && npm run build) && demo/demo.py shoot
```

`demo/demo.py serve` leaves it running, to click around.

## Before you open a pull request

```sh
bin/nocha check
```

It runs the types, tests and lint of `web/`, and the job runner's tests, all on throwaway data. The runner's
confinement tests need Linux with Landlock.

- Keep each pull request to one change, and say what it does and why.
- Add a test when you fix a bug or change what something does.
- Update the docs if what they say changes.
- Changes to what a job may read, write or reach need extra care: read
  [What a job can do](docs/what-a-job-can-do.md) first.
- AI tools are fine. You're responsible for what you send: read it, run it, and be able to explain it.

Never put real notes, tokens or addresses in an issue, a test or a screenshot.

## Releasing

For the maintainer. From a `main` that's pushed and passes its checks:

```sh
git tag v1.2.3 && git push origin v1.2.3
```

`.github/workflows/release.yml` does the rest: checks, an image for amd64 and arm64, each installed once from
nothing, then the `release` branch, the image's `latest` (what installs and updates download) and GitHub's release,
which tells every Nocha there's a new version.

## License

Nocha is under [Apache-2.0](LICENSE). What you contribute is under it too, and there's no separate agreement
to sign.
