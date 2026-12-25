"""What the weekly and monthly recaps share: which days a period is, what I wrote in them and the to-dos
still open. Their `prepare`s print it for {{CONTEXT}}.

Exit 10 (bin/claude-job: skip the run) when the period already has its recap, or I wrote on too few of
its days for one to say anything.
"""
import datetime as dt
import os
import pathlib
import re
import sys

sys.path.insert(0, os.path.join(os.environ.get("NOCHA_CODE") or pathlib.Path(__file__).resolve().parents[2], "lib"))
import jobs  # noqa: E402

NOTES = jobs.NOTES
DAILY = jobs.FOLDERS["daily"]  # the daily notes' folder (nocha.toml's [folders])

MIN_WORDS = 10   # a day with fewer of my own words isn't a day I wrote
TODOS = 60       # open to-dos shown, oldest first

WORD = re.compile(r"[^\W\d_]{2,}")
FRONTMATTER = re.compile(r"(?s)\A---\n.*?\n---[ \t]*(?:\n|\Z)")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
OPEN = re.compile(r"\s*[-*+]\s+\[ \]")


def skip(why):
    print(why, file=sys.stderr)
    sys.exit(10)


def days_in(folder):
    """{day: file} for the files named after a day."""
    found = {}
    for f in folder.glob("*.md"):
        try:
            if DAY.fullmatch(f.stem):
                found[dt.date.fromisoformat(f.stem)] = f
        except ValueError:  # 2026-02-31
            pass
    return found


def read(f):
    return FRONTMATTER.sub("", f.read_text(errors="replace")).strip()


def words(text):
    """My own words: not quotes (the daily review's summary, study excerpts) or headings."""
    return len(WORD.findall("\n".join(l for l in text.splitlines() if not l.lstrip().startswith((">", "#")))))


def open_todos(notes, end):
    """Open to-dos of the daily notes up to `end`, oldest first, with how long each has been there."""
    return [f"- ({(end - day).days} days old, {DAILY}/{day}) {line.strip()}"
            for day, f in sorted(notes.items()) if day <= end
            for line in read(f).splitlines() if OPEN.match(line)]


def run(start, end, since, min_days, note_chars):
    """Prints the context of the recap of `start`..`end`. since: a recap saved on or after it is this
    period's (results are named after the day they ran)."""
    data = pathlib.Path(os.environ.get("JOB_DIR") or os.getcwd()).resolve() / "data"
    past = days_in(data)
    if any(day >= since for day in past):
        skip(f"{start} to {end} already has its recap")
    notes = days_in(NOTES / DAILY)
    mine = {day: text for day, f in sorted(notes.items()) if start <= day <= end and words(text := read(f)) >= MIN_WORDS}
    if len(mine) < min_days:
        skip(f"{start} to {end}: written on {len(mine)} day(s), a recap needs {min_days}")
    print(f"### The period: {start:%A %-d %B %Y} to {end:%A %-d %B %Y} (I wrote on {len(mine)} days)")
    for day, text in mine.items():
        cut = "\n(cut here)" if len(text) > note_chars else ""
        print(f"\n### {DAILY}/{day} ({day:%A})\n\n````markdown\n{text[:note_chars]}{cut}\n````")
    todos = open_todos(notes, end)
    print("\n### To-dos still open, oldest first\n")
    print("\n".join(todos[:TODOS]) or "None.")
    if len(todos) > TODOS:
        print(f"… and {len(todos) - TODOS} newer ones.")
    if past:
        print("\n### The recap before this one\n")
        print(f"````markdown\n{read(past[max(past)])[:4000]}\n````")
