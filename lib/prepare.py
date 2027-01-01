#!/usr/bin/env python3
"""Run a job's prepare script (bin/job-run and bin/job-prepare do, with its environment set).

What it prints goes in the job's prompt, so for a job with the web it follows the same rule as the run
(lib/access.py): it can't open my notes, but in the folders the job's rules name. Hidden with them: their
history and their search index. The OS holds it (lib/landlock.py); where that can't be done, it doesn't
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


def hidden():
    """Where my notes are: the vault, the copies of its history kept outside it (bin/notes-commit: the recovery
    volume, and history/ from before there was one), and Nocha's index of their text."""
    return [jobs.NOTES, pathlib.Path("/recovery"), *([os.environ["NOCHA_RECOVERY"]] if os.environ.get("NOCHA_RECOVERY") else []),
            jobs.ROOT / "history", *(jobs.STATE / f"notes-search.db{x}" for x in ("", "-wal", "-shm"))]


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__.strip().splitlines()[-1].strip())
    try:
        job = jobs.load(argv[0])
        if job.rules.web:
            landlock.hide(hidden(), access.run(job).read)
    except (jobs.JobError, landlock.Unavailable) as e:
        sys.exit(f"{argv[0]}: its script wasn't run: {e}")
    os.execv(argv[1], argv[1:])


if __name__ == "__main__":
    main(sys.argv[1:])
