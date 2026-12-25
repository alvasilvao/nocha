# Job templates

A template is a kind of job, shipped with Nocha: `templates/<name>/` holds what a new job
starts with. Everything is copied into the job (`bin/job-new`) and is its own from then on: a change here
reaches only jobs made after it. `template = "<name>"` in a `job.toml` only says where it came from.

- `prompt.md`: the prompt (placeholders as for any job; `{{INSTRUCTIONS}}` is where a job's own
  `instructions.md` goes, `{{BIN}}` this repo's `bin/`).
- `prepare`, `after` (optional, executable): run in the job's folder with `JOB_DIR`, `JOB_NAME`,
  `NOCHA_HOME` (the data folder) and `NOTES_DIR` set. Use those, never the script's own location: it's copied. To import
  Nocha's `lib/`, find it as the others do (`NOCHA_CODE`); modules of its own go beside it (a link to
  another template's is copied as a file). Try one with
  `bin/job-prepare <job>`.
- `scripts.txt` (optional): what `prepare` and `after` read or change beyond the job's rules, since they
  run unconfined. One plain sentence a line (`#` starts a comment; without the file, a general warning is shown); New job and Agents show them with the rules. Keep it true.
- `job.toml`: a starting point for a new job (`bin/job-new <template> <job>` copies it): its rules,
  how it posts, a default time.
- `README.md`: what it does; its first line is shown by `bin/job-new --list`.

A job's threads may change its `prompt.md` and `instructions.md` (its standing instructions), never its
scripts. A fix every job needs goes in `lib/` or `bin/`, which jobs use as they are.
