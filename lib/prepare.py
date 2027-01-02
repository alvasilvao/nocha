#!/usr/bin/env python3
"""Run a job's prepare script (bin/job-run and bin/job-prepare do, with its environment set).

What it prints goes in the job's prompt. It comes from a template or from me, never from an agent (whose script is
gather.py: lib/gather.py), and isn't confined.

    lib/prepare.py <job> <script> [args...]
"""
import os
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import jobs  # noqa: E402
import settled  # noqa: E402


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__.strip().splitlines()[-1].strip())
    try:
        settled.load_settled(argv[0])
    except jobs.JobError as e:
        sys.exit(f"{argv[0]}: its script wasn't run: {e}")
    os.execv(argv[1], argv[1:])


if __name__ == "__main__":
    main(sys.argv[1:])
