# Nocha Notes

**[Nocha Notes](https://nochanotes.com) is an open source notes app with AI agents, on your own computer.**
Nocha, for short. Writing notes and keeping track of your
ideas is a good habit, and AI can help you get more out of it: write things down as they come, rough is fine,
and agents tidy them, ask about your day and follow up on your ideas. The more
you write, the more they have to work with. Nocha is an inbox and a notes app
on top of a folder of markdown notes (an Obsidian vault, or a new one). Jobs run on a
schedule, such as a morning brief, a daily lesson or a review of yesterday's note, and each posts to
its own channel. You answer in their threads, and the job's agent answers back.

> **Nocha is in beta.** It's young and changes often, and its agents can edit your notes, so keep a copy of them
> on another disk ([how](docs/install.md#back-up)). It's free and comes as is, without warranty (see the [license](LICENSE)).

![A morning in Nocha: a channel per job on the left, today's brief open](docs/images/inbox.png)

- **Local first.** Your notes stay where they are, as plain markdown. Nocha's own data is in the same folder, in
  `.nocha/`, and its backups stay on this computer. No account with us, no analytics, and nothing of
  yours on our servers.
- **Confined jobs.** Each job says what it may read and write, and the operating system holds it to
  that ([what a job can do](docs/what-a-job-can-do.md)).
- **Your own AI.** Sign in with ChatGPT, GitHub Copilot, Kimi, an API key and [more](docs/writing-a-job.md#the-ai-a-job-runs-on), or use a model on your
  own computer. Jobs run on [Pi](https://github.com/earendil-works/pi), an open source agent, which comes with Nocha.
- **On your phone and other computers**, each added once with a link (through [Tailscale](https://tailscale.com)), with
  notifications. Optional.

No jobs run until you add one: each run counts towards your subscription's usage, or your API key's bill.

## What's in it

| | |
|---|---|
| `:` **Note** | A plain Markdown file, written by you or by an agent. |
| `/` **Folder** | Where notes are kept: an ordinary folder on your computer. |
| `/:` **Project** | A folder for something you're working on, with an overview, its to-dos and an agent of its own. |
| `~` **Channel** | A folder in order of time, for following one thing, like your job search. A note in a channel is also called a post. |
| `≈` **Thread** | A conversation about one note in a channel. Reply to it, and the agent that wrote it answers you there. |
| `@` **Agent** | An AI with a job, such as tidying your notes or teaching you something. It works on a schedule and writes its notes in a channel. |
| `_` **Journal** | Your daily notes, one for each day. It's where you write what's on your mind. |

Two pages help you keep track: **Catch up** has the new notes in your channels, one channel at a time, and **New in notes** the
other notes an agent changed, with the lines that are new or different.

## What it looks like

| | |
|---|---|
| ![A lesson with a question answered in its thread](docs/images/thread.png) Reply under a post, and the job answers. | ![Catch up, one channel at a time](docs/images/catch-up.png) Catch up on what's new, one channel at a time. |
| ![The Agents page](docs/images/agents.png) Agents, their jobs, and what each may do. | ![New job: ready ideas and templates](docs/images/new-job.png) Add a ready job, or say what you want. |
| ![A daily note in the Journal](docs/images/daily.png) Your daily notes are a journal. | ![The calendar](docs/images/calendar.png) To-dos and runs on a calendar. |

<p>
  <img src="docs/images/phone-home.png" width="24%" alt="Home on a phone">
  <img src="docs/images/phone-catch-up.png" width="24%" alt="Catch up on a phone">
  <img src="docs/images/phone-thread.png" width="24%" alt="A thread on a phone">
  <img src="docs/images/phone-todo.png" width="24%" alt="To-do on a phone">
</p>

The person and everything they read here are made up (`demo/demo.py`).

## What you need

- **Linux on amd64** (Ubuntu, Debian, Fedora: 5.13 or later, with Landlock). Or a **Mac**, with an up-to-date
  Docker Desktop set to [gRPC FUSE](docs/install.md#docker-desktop-on-a-mac): jobs run there, though it's less tried.
  Linux on arm64 installs and starts, but jobs aren't tested there yet; Windows isn't tried.
- **Docker** with Compose, Docker Engine 28 or later, usable without sudo. Not there yet? `setup`
  offers to install it.
- **curl**, and about 3 GB free (Nocha takes under 1 GB of it).
- An **AI to sign in to**: [one Nocha can use](docs/writing-a-job.md#the-ai-a-job-runs-on), such as ChatGPT, GitHub Copilot or an API key, or a model
  of your own. A Claude subscription can't be used.

The details, and what to do when a check fails: [Install](docs/install.md#requirements).

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/alvasilvao/nocha/release/install.sh | bash
```

Choose a **space** during setup. The default is `~/Nocha`. You can also choose an existing
Markdown folder or Obsidian vault. Nocha keeps its database, conversations, agents, jobs, settings and logs inside
`.nocha/` in that folder. Keep the space private. It has your conversations and executable scripts.
A few things stay outside it, your sign-ins and keys above all: [what isn't in your space](docs/install.md#what-isnt-in-your-space).

Run `nocha space` to see the current folder and `nocha space DIR` to change it.
If you still use two folders, [check compatibility before updating](docs/install.md#existing-installations).

Installed already? The same line offers to update it, or to start fresh, which deletes nothing.

Then open http://127.0.0.1:8787.

![A new install: what's left to set up on the left, what Nocha is beside it](docs/images/setup.png)

**Finish setting up**, on the left, has the rest, a click each. The install has asked for your space, so what's left is your name and emoji, signing
in to your AI, **Superpower your notes**: a check-in, a daily review, your morning, picks, your city and a tutor, built on your notes. And a first line in today's note, for them to work from. **When you want** has the rest: a **Getting started** channel to try Nocha in (you can remove it after), a DM to an agent, your calendar, your phone, notifications, dictation. Each has an ✕ that skips it.

Step by step, with what you should see: [From zero to your first job](docs/install.md#from-zero-to-your-first-job).

## More

- [Install](docs/install.md): updates, backups, the phone, moving to a new computer, removing it, troubleshooting.
- [How notes work](lib/how-notes-work.md): links, to-dos and checklists, as your agents are told.
- [Write a job](docs/writing-a-job.md): your own jobs, beyond the ones New job offers.
- [What a job can do](docs/what-a-job-can-do.md): the rules, and what enforces them.
- [How it works](docs/how-it-works.md): the code, for contributors.
- [Security](SECURITY.md): what's known to be open, and how to report a problem privately.
- [Contributing](CONTRIBUTING.md): run it from the code, test it, propose a change.

## Contact

Bugs and feature requests: [open an issue](https://github.com/alvasilvao/nocha/issues). Anything else:
[alvaro@sanluca.cc](mailto:alvaro@sanluca.cc). Security problems: see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). It covers Nocha's code, not what it runs or builds on, such as Pi, which have
their own licenses and terms. The components in `web/src/components/ui` come from
[shadcn/ui](https://ui.shadcn.com) ([MIT](web/src/components/ui/LICENSE)).
