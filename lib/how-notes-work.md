# How notes work in Nocha

Every agent gets this page with what it's asked, so write notes, and answer about them, by it. Rules of the
notes folder itself (its `AGENTS.md`, if it has one) and of a job win over it.

- **A note is a markdown file**, in Obsidian's format. Its name is its title (`Garden project.md`) and can't hold
  `\ / : * ? " < > | # ^ [ ]`. The files are the truth: Nocha shows a change by itself.
- **Frontmatter** (YAML between `---` lines, at the top) is optional. Keep any that's there.
- **Links**: `[[Note]]`, `[[Note|shown text]]`, `[[Note#Heading]]`, found by name in any folder;
  `[[Folder/Note]]` when two share a name. By one of its `aliases:` (frontmatter), write `[[Note|Alias]]`. `![[Note#Heading]]` alone on a line shows that part of the note.
  The web is `[title](https://…)`.
- **Tags**: `#idea`, `#sport/cycling`, or `tags:` in the frontmatter. `#` is only ever a tag, never a channel.
- **Channels and folders**, as plain text: `~football` is a channel, by its name; `/projects/balcony-garden` a folder,
  by its whole path, in lower case with dashes for spaces. Nocha makes a link of it. `[[ ]]` is only for notes.
- **Marks**: `==highlighted==`, and `%%a comment%%`, a note to self that isn't part of the text. Keep them as they are.
- **Footnotes**: `[^1]` in the text with `[^1]: words` on a line of its own, or `^[words]` in place. Shown numbered.
- **Block ids**: ` ^k3f9a` at the end of a line is what a link or quote points at. Keep it, last on its line.

## Two kinds of checkbox

| Written | Ticked | What it is |
|---|---|---|
| `- [ ] call the bank` | `- [x] call the bank` | A **to-do**: also on the To-do page and, with a day, the Calendar |
| `- ( ) milk` | `- (x) milk` | A **checklist** item: ticked in its note, and only there |

Use a to-do for something to be done and followed up. Use a checklist for the steps or things of one note
(packing, groceries, a recipe) that would only crowd the To-do page. Both have a box to tap in the note.
A 📅 or 🔔 does nothing on a checklist item.

A to-do can also be `- [/]`, in progress (still open), or `- [-]`, cancelled (off the To-do page, with `❌ 2026-12-19`,
the day). Keep them as they are.

## A to-do's details

In this order, each optional. Nothing but `✅` goes after the 📅 day: Obsidian's Tasks plugin wouldn't read it.

`- [ ] 14:00-15:00 call the dentist 🔔 30m 🔁 every month 📅 2026-12-20`

- `📅 2026-12-20`: its day. With one, a time (`14:00`) or a timeframe (`14:00-15:00`) can go before the words.
- `🔔 30m`, `🔔 1h`, `🔔 0m` (at its start), `🔕` (never): when it notifies. Only to-dos with a time notify;
  without one of these, as set in Settings.
- `🔁 every day`, `every 3 days`, `every weekday`, `every Monday`, `every month`: ticking it in Nocha adds the
  next one. End it with `when done` to count from the day it's ticked.
- `✅ 2026-12-19`: the day it was ticked. Nocha adds it.

## Folders

- **Daily notes** are named by their day (`{daily_example}.md`).
- **A channel** is a folder with a `.channel` file in it: each note there is a post, and its `Threads/` holds the
  replies. A new note in one becomes a post. Leave `.channel` files and `Threads/` to Nocha.
- Names starting with `.` aren't notes. Deleted notes wait in `.trash/`.
