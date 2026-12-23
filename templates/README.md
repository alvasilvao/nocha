# Job templates

A template is a kind of job, shipped with Nocha: `templates/<name>/` holds what every job made from it
shares, so a fix here reaches all of them. A job uses one with `template = "<name>"` in its `job.toml`
(see [docs/writing-a-job.md](../docs/writing-a-job.md) and `lib/jobs.py`).

- `prompt.md`: the prompt (placeholders as for any job; `{{INSTRUCTIONS}}` is where a job's own
  `instructions.md` goes, `{{BIN}}` this repo's `bin/`).
- `prepare`, `after` (optional, executable): run in the job's folder with `JOB_DIR`, `JOB_NAME`,
  `NOCHA_HOME` (the data folder) and `NOTES_DIR` set. Use those, never the script's own location: it's shared. Try one with
  `bin/job-prepare <job>`.
- `scripts.txt` (optional): what `prepare` and `after` read or change beyond the job's rules, since they
  run unconfined. One plain sentence a line; New job and Agents show them with the rules. Keep it true.
- `job.toml`: a starting point for a new job (`bin/job-new <template> <job>` copies it): its rules,
  how it posts, a default time.
- `README.md`: what it does; its first line is shown by `bin/job-new --list`.

A job made from a template has its own `job.toml`, `instructions.md` (standing instructions, which its
threads may change) and `data/`. It can also have its own `prompt.md`, `prepare` or `after`: they win
over the template's.
