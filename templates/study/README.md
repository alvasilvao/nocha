# Study: a nightly tutor, one topic per channel

A nightly lesson on one topic, only once you've read the last one; a channel per topic (`bin/study-add`).

One template, any number of topics. Each topic is a job, `jobs/study-<topic>/`, with its own copy of the files
here and a `job.toml` (label, icon, schedule, the study rules, `template = "study"`): a change here reaches only
topics added after it.

- `prepare`: **the gate**. If the topic's last lesson is still unread in Nocha (its channel's
  read cursor, `reads.last_read_id`, is behind the newest post), it exits 10 and `bin/claude-job` skips
  the night: no new lesson until you've read the last one. Otherwise it prints the context: the topic
  note, the last 3 lessons in full (older ones by title) and your replies in their threads.
  `bin/nocha exec bin/job-prepare study-<topic> --force` prints the context whatever the read state.
- `prompt.md`: the tutor. Picks one idea (your replies first, then the topic note's `## Next`, with a
  review lesson now and then), researches it, writes `data/<date>.md` (posted to the channel and kept in
  the vault as `Study/<Topic>/<date>.md`), then updates the topic note.
- The rules, in each topic's `job.toml` (`bin/study-add` writes them): web, read the job's
  folder and the vault's `Study/`, write `data/` and `Study/` (the OS enforces both). A topic about code adds its commands
  and `job:scratch` to run its examples there (`jobs/study-rust/`: cargo, rustc).

Lessons are notes in the vault's `Study/<Topic>/`, a folder tagged as the topic's channel (`study-add` makes
it, so Nocha posts there instead of in `Jobs/`). The topic note, `Study/<Topic>.md`, is the memory between nights: `## My goal` and `## My questions` are yours (level,
language, lesson length, what you want out of it; edit it any time), `## Map`, `## Covered`, `## Next`
and `## Notes on me` are the tutor's.

Questions: write them under `## My questions` in the topic note. The next lesson answers them first
and moves them to `## Answered` with a link. An open question also lets the night run even if the
last lesson is unread.

Steering: reply in a lesson's thread (answers to its questions, "too basic", "more on X"). The answer
comes right away (`bin/bot-reply`), and the next lesson reads the whole thread.

Add a topic: `bin/nocha exec bin/study-add "🏛 Stoicism" "<your goal>" [--at 05:00] [--now]`
Pause a topic: `schedule = []` in `jobs/study-<topic>/job.toml` (or ask in one of its threads), then
`bin/nocha exec bin/job-schedule study-<topic>`. The time is set there too.

Per-topic instructions: `jobs/study-<topic>/instructions.md` (lesson style, format, what to stress or skip),
added to the prompt after the context when it says anything (`bin/claude-job`, `{{INSTRUCTIONS}}`). The
topic's threads can change it, the topic's own `prompt.md` and the schedule (`bin/bot-reply`).
