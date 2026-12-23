# Check-in

On a quiet day, one or two questions about it in the evening, under today's post in the Journal.

- `prepare`: decides if today was quiet (today's note and your Nocha messages under 40% of your usual words),
  and gives today's and the last days' notes and due to-dos. Skips active days, runs before 18:00, and
  3 days after 2 unanswered check-ins. Try it: `bin/nocha exec bin/job-prepare <job> --dry-run [--force]`.
- `prompt.md`: the questions; your answers in the thread go into the note's `## Log` through `bin/note`
  (so the job may write `notes:{daily}`, your daily notes' folder).
