# Daily review

Organizes yesterday's daily note at night: a short summary, Log, Ideas, To do, Done; archives the original.

- `prepare`: yesterday's note (skipped if empty or already organized), and the People/Places/Organizations/Topics pages
  there are; keeps the note as read in `data/<date>.note`.
- `prompt.md`: rewrites the note and lists the pages it links (`data/<date>.pages`).
- `after`: checks the new version (nothing lost: links, tags, done items; the note unchanged meanwhile,
  but for to-dos Nocha moved to its bottom),
  archives the original in `Archive/Daily/<date> (original).md` (`Archive/<daily folder>/`), writes the note, and adds the day's
  mention to each page (`pages.py`). Runs outside the run's confinement: it's the job's own code.
- Posts no result of its own: its last words go in the thread under that day's post in the Journal
  (`post = { thread = "daily", under = "{daily}/{date}" }`; `{daily}` is the daily notes' folder,
  `Journal` unless `nocha.toml`'s `[folders]` says otherwise, or the vault had one already).
