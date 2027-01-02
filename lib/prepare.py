#!/usr/bin/env python3
"""Run a job's prepare script (bin/job-run and bin/job-prepare do, with its environment set).

What it prints goes in the job's prompt, so for a job with the web or a connector it follows the same rule as the run
(lib/access.py): it can't open my notes, but in the folders the job's rules name. Hidden with them: every
copy of their text (hidden). The OS holds it (lib/landlock.py); where that can't be done, it doesn't
run. A job without the web isn't limited: its script may hand it any note.

    lib/prepare.py <job> <script> [args...]
"""
import os
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import access  # noqa: E402
import jobs  # noqa: E402
import landlock  # noqa: E402
import settled  # noqa: E402


def hidden():
    """Where my notes' text is: the vault; the copies of its history kept outside it (bin/notes-commit: the recovery
    volume, and history/ from before there was one); the search index and the notes as I last saw them; and what
    may quote any of them: conversations, runs' transcripts, and the database's older copies and dumps, with their
    history. Not the database itself (posts, replies), which scripts read."""
    state = jobs.STATE
    return [jobs.NOTES, pathlib.Path("/recovery"), *([os.environ["NOCHA_RECOVERY"]] if os.environ.get("NOCHA_RECOVERY") else []),
            *(jobs.ROOT / d for d in ("history", "backup", ".git", "logs")), *(state / d for d in ("pi-sessions", "claude-projects")),
            *(state / f"notes-{db}.db{x}" for db in ("search", "seen") for x in ("", "-wal", "-shm")), *state.glob("nocha.db.*")]


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__.strip().splitlines()[-1].strip())
    try:
        job = settled.load_settled(argv[0])
        if job.rules.outside:
            landlock.hide(hidden(), access.run(job).read)
    except (jobs.JobError, landlock.Unavailable) as e:
        sys.exit(f"{argv[0]}: its script wasn't run: {e}")
    os.execv(argv[1], argv[1:])


if __name__ == "__main__":
    main(sys.argv[1:])
