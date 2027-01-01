# Security

Nocha runs AI agents on a schedule, next to your notes. If you find a way for a job, a web page or another
person to do more than they should, please tell me privately first.

## Report a problem

Use [**Report a vulnerability**](https://github.com/alvasilvao/nocha/security/advisories/new) on GitHub: only
the maintainer sees it. Please don't open a public issue for it. Say what you did, what happened, and which
version you have (Settings → About). Leave out real notes, tokens and addresses.

One person maintains Nocha, so there's no promised reply time.

Fixes go into the newest version only: update before you report, if you can.

## What counts

- A job's run reading, writing or reaching something its rules don't allow.
- Getting into someone's Nocha without being let in, or a web page making Nocha do something.
- Notes, sign-ins or keys leaving the computer in a way the docs don't describe.

## Spaces

Treat a complete space as private executable content. Its hidden `.nocha/` directory contains
device sessions, scripts and configuration. The launcher requires local trust confirmation
for imported spaces. The Docker mask protects the ordinary notes path. Other tools on the host
can still see hidden files. Exclude them from live synchronization and public repositories.
Your AI sign-ins, Nocha's other keys and its Tailscale sign-in aren't in the space: they're in Docker volumes, which anyone
who can use Docker on this computer can read. Copies of a space from an older version may have keys in `.nocha/.env`
([what isn't in your space](docs/install.md#what-isnt-in-your-space)).

## Known gaps

The main ones. [What a job can do](docs/what-a-job-can-do.md#not-covered-yet) has the whole list.

- **A job that can run commands can read Nocha's AI sign-in.** The other jobs' tools are kept out of its folder. One with
  a shell and the web that a malicious page tricks could send it out. Give both only to jobs that need them.
- **A job with a shell can send data out over UDP**, which isn't blocked.
- **The updater can do anything on your computer**, since it has Docker's socket. It installs only the newest release of
  this repo and listens on no port. Nocha can ask it only to update, to start Nocha's Tailscale, to list the folders
  in your home (names and how many notes each holds, no hidden ones), and to use one of them for the notes.
- **Anyone signed in to Nocha can point it at another folder in your home**, and then read and change the notes there.
  Lost a phone that's signed in? Remove it in Settings → Phone & devices.
- **A job's `prepare` and `after` scripts aren't confined.** They run as you: use only ones you trust.
