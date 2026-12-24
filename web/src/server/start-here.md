---
tags: [nocha]
---
# Start here

This note is how Nocha works, and why. It's yours: change it, keep it, or delete it (it won't come
back).

## Why

**Superpower your notes.** Writing notes and keeping track of your ideas is a good habit, and AI can help
you get more out of it. Write things down
in today's note (the **Journal**) as they come, rough is fine: it gets tidied overnight, you're asked about quiet
days, and what you're curious about comes back with something to read or watch.

Every morning, things you care about are already done: the news for your city, the next lesson of
what you're learning, the scores, what changed on a page you watch, yesterday's notes tidied up.
Your AI does them overnight, each on its own schedule, and each posts where you'll read it, like
messages from a colleague who's always up early.

The more you write, the more there is to work with, and later you can ask about any of it.

It all happens **on your own machine**, in plain files. Your notes are markdown (the same as
Obsidian's), the jobs are folders. What goes out: to your AI's provider, what a job works on; the web pages a job
reads, or that you link (for their previews); with voice on, your recordings, to the voice provider
you chose. Nothing else.

## How it fits together

### Notes are the truth

Everything Nocha shows is a note in this vault: plain markdown files, the same ones Obsidian opens.
A post, a reply, a job's result, your daily note: each is a file you can read, move, link to or
delete. Nocha is a way of reading and answering them; close it and the notes are all still here.

### How notes become channels

- **A channel is a folder.** Each note directly in it is a post, newest at the bottom, the way
  messages arrive in a chat. A note named by a date ("2026-12-20") is that day's post; a note with
  any other name ("Training plan") is pinned at the top of the channel.
- **A job's channel** is made for it: its folder is named after it (`Jobs/Football`), and each run adds a note.
- **Journal** is the daily notes' folder: a note a day, which you write in.
- **Any folder can be a channel**: in the notes tree, its menu → *Show as channel*. Nocha puts a
  small hidden file (`.channel`) in it, so the channel moves with the folder. Good for a folder
  something else fills: a Readwise export, a clippings folder, meeting notes.
- **When a channel makes sense:** for things that arrive over time, that you want to catch up on or answer:
  a job's results, meeting notes, a journal, clippings. For something you keep coming back to and rewriting (a
  person, a project plan, a list), a plain note is better: link it from your daily note with `[[…]]`. A note in
  a channel that isn't named by a date stays pinned at its top, good for what the whole channel is about.
- **Renaming a job** (on [Agents](/agents)) renames its folder too, unless you've named the folder yourself.
- **Where jobs keep notes:** each job can write in `Notes/` inside its channel's folder, for what's worth
  keeping. Those aren't posts.
- Why folders: so nothing is locked in Nocha. A channel in Nocha is a folder in Obsidian, and the
  other way around.

### Messages, threads and replies

- **Any post takes replies**: open it, write below. A reply goes in the post's thread, kept as a
  note too (in the channel's `Threads/` folder), so the conversation stays with the post.
- **Long-press a post** (right-click on a computer) for its menu: reactions, *Reply in thread*,
  *Remind me* (it comes back as unread when you say), *Add to To-do*, *Copy link*.
- **Unread** channels are bold; *Catch up* goes through them one at a time. Notes changed by
  someone else (a job, Claude, Obsidian) come up there too.

### Talking to Claude

There are three ways, and each knows what it's about:

1. **Answer a job's post.** The job answers, picking up the same Claude session that wrote the
   post: it remembers what it read and why. Ask for more ("the second item?"), or change the job
   ("shorter from now on", "run it at 8"): changes to its instructions or times are shown and kept.
   It can't change its own rules.
2. **Ask about one item.** In a job's post, each item (a `###` heading) has *Ask about this*: the
   thread starts with that item quoted.
3. **Ask Assistant anything.** Under *DM agents* on Home, Assistant (your default agent) answers
   what you ask in the box at the bottom. It can read your notes (and only change them as the vault's
   own rules allow). Each question is a thread; answer to go on.

Typing `/` in any box gives commands: `/todo`, `/note` (a line in today's note), `/remind`, `/run`
(a job, now), `/new` (a new job), `/ask`.

### Jobs

A job is Claude doing one thing on a schedule: "every weekday at 7, a brief on Berlin, in English".
Each one has rules (where it may read and write, whether it may use the web) that it can't change.
Make one in [New job](/new-job), or type `/new` and what you want. Every job belongs to an agent,
who posts it: Assistant unless you make others (a Tutor, a Journal). [Agents](/agents) shows each
agent with its jobs: when each runs next, how the last run went, its log, and **Run now**. If the computer was off or
asleep at a job's time, it runs once when it's back, however many of its times went by.

## How jobs are kept to their rules

A job reads web pages anyone could write, so it's treated as something that might one day be told
to misbehave. Its rules are enforced twice: by Claude Code's own permissions, and by the operating
system, which only lets it write where its rules say. A job can't change its own rules, and nothing
it does reaches your other files' settings. [Help](/help#jobs) has the details.

## Your first week

1. **Superpower your notes** (in [New job](/new-job)): the check-in, the daily review, your morning, picks, a city brief and a tutor.
2. Write in today's note as things happen. Rough is fine: the review tidies it overnight.
3. Answer each job in its thread until it's how you want it: the instructions stay.
4. Put Nocha on your phone's home screen ([Settings → Notifications](/settings/notifications) for the alerts).

## Where things are

- **Finish setting up**, on top of the list on the left, until it's done, or you say the optional steps can wait.
- [Settings](/settings): look, notifications, notes, phone, Claude, voice.
- [Help](/help): everything Nocha does, part by part.
