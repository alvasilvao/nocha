"""What an answer in Nocha changed (bin/bot-reply): each job's files as they were before and after, what a conversation
may not change undone, the rest committed and said under the answer; and new times asked for by the default agent."""
import difflib
import json
import os
import pathlib
import re
import subprocess
import sys

import jobs

SKIP_DIRS = {"data", "gather"}  # the job's own output (and what its gather.py keeps), not its setup (its work places too: permissions.work_places)
DIFF_LINES = 40  # longer diffs are cut in the thread (the commit has it all)
# The default agent's line for new times, alone on its line: ⏰ picks = ["06:10"]
TIMES_LINE = re.compile(r"^[ \t]*`?\u23f0\ufe0f?[ \t]*([a-z0-9][a-z0-9-]*)[ \t]*=[ \t]*(\[[^\n]*\])[ \t]*`?[ \t]*$\n?", re.M)


def take_times(answer):
    """The default agent's ⏰ lines, taken out of its answer: (the answer without them, [(job, times or
    None when they don't read)]), the last line of a job counting."""
    asked = {}
    for m in TIMES_LINE.finditer(answer):
        try:
            times = json.loads(m[2])
        except json.JSONDecodeError:
            times = None
        asked[m[1]] = times if isinstance(times, list) and all(isinstance(t, str) for t in times) else None
    return (TIMES_LINE.sub("", answer).strip(), list(asked.items())) if asked else (answer, [])


def set_times(asked, thread_id):
    """Carries out take_times's changes with bin/agent (checked, committed). Returns the report's lines."""
    report = []
    for name, times in asked:
        try:
            if times is None:
                raise ValueError("its new times don't read")
            old = jobs.load(name).schedule
            if old == times:
                continue
            r = subprocess.run([sys.executable, str(jobs.CODE / "bin" / "agent"), "schedule", name, *times,
                                "--from", f"a Nocha DM, #{thread_id}"], capture_output=True, text=True, timeout=60)
            if r.returncode != 0:
                raise ValueError((r.stderr.strip() or "it was refused").removeprefix("✗ "))
            now = subprocess.run([sys.executable, str(jobs.CODE / "bin" / "job-schedule"), name],
                                 capture_output=True, text=True, timeout=60)
            report.append(f"⏰ `{name}` · {' · '.join(old) or 'off'} → {now.stdout.strip() or ' · '.join(times) or 'off'}")
        except (jobs.JobError, OSError, ValueError, subprocess.TimeoutExpired) as e:
            report.append(f"↩️ `{name}` · its times didn't change: {e}.")
    return report


def schedule_of(p, data):
    """The schedule's entries in a job.toml, from its bytes (for the report)."""
    try:
        return jobs.tomllib.loads(data.decode()).get("schedule") or ["off"]
    except (ValueError, UnicodeDecodeError):
        return ["(unreadable)"]


def snapshot(job_dir, work, only=None):
    """Every file of the job's setup (through links too) and its bytes, data/ and its work places aside.
    work: as the job's rules said before the answer (an answer may break job.toml; its work places
    are still its work, never undone). only: just these files (a DM: what it may change)."""
    if only is not None:
        return {p: p.read_bytes() for p in only if p.is_file()}
    files = {}
    work = {pathlib.Path(p).resolve() for p in work}
    for dirpath, dirnames, filenames in os.walk(job_dir):
        here = pathlib.Path(dirpath)
        dirnames[:] = [d for d in dirnames if not (here == job_dir and d in SKIP_DIRS) and (here / d).resolve() not in work]
        for n in filenames:
            p = here / n
            try:
                files[p] = p.read_bytes()
            except OSError:
                pass
    return files


def git(*args):
    """git in the data folder, which holds the jobs (NOCHA_HOME, its own repo): a changed prompt is
    committed there. Not a repository: the change stays, not committed."""
    return subprocess.run(["git", "-C", str(jobs.ROOT), *args], capture_output=True, text=True, timeout=60)


def diff_lines(old, new):
    lines = list(difflib.unified_diff(old.splitlines(), new.splitlines(), lineterm="", n=1))[2:]
    if len(lines) > DIFF_LINES:
        lines = lines[:DIFF_LINES] + [f"… {len(lines) - DIFF_LINES} more lines"]
    return lines


def through_link(p, job_dir):
    """The first part of p, below the job's folder, that is a link (an answer may swap a script, or a
    folder in scripts/, for one); None if none is."""
    at = job_dir
    for part in p.relative_to(job_dir).parts:
        at = at / part
        if at.is_symlink():
            return at
    return None


def put_back(p, data, job_dir):
    """Writes a file as it was, never through a link: this runs unconfined, so a link left in its place
    would have the old text written wherever it points (.git/config, another job's prepare)."""
    while link := through_link(p, job_dir):
        link.unlink()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)


def settle(job, job_dir, before, editable, thread_id, work=(), scripts=None, where="a Nocha thread", only=None):
    """After the answer: undoes changes to files a thread may not change, puts back a schedule that
    bin/job-schedule refuses, applies a good one, commits the changed EDITABLE files. Returns what
    changed, as lines for the end of the answer (empty: nothing changed)."""
    if scripts and scripts.is_dir() and not scripts.is_symlink() and not any(scripts.iterdir()):
        scripts.rmdir()  # made for the answer (Landlock grants only what exists), and left empty
    after = snapshot(job_dir, work, only)
    report, changed = [], []
    for p in sorted(set(before) | set(after)):
        if before.get(p) == after.get(p):
            continue
        rel = p.relative_to(job_dir)
        if p in editable and p in after:
            changed.append(p)
            continue
        # A helper script, written or removed (not a link: it could point anywhere).
        if scripts and p.is_relative_to(scripts) and not through_link(p, job_dir):
            changed.append(p)
            continue
        if p in before:
            put_back(p, before[p], job_dir)
        else:
            p.unlink(missing_ok=True)
        report.append(f"↩️ Undid a change to `{rel}`: a thread may change only "
                      f"{', '.join(f'`{f.name}`' for f in editable) or 'nothing here'}.")
        print(f"undid a change to {p}", flush=True)
    manifest = job_dir / jobs.MANIFEST
    if manifest in changed:  # only its schedule may change: a reply can't widen its own rules
        try:
            same = jobs.without_schedule(before[manifest].decode()) == jobs.without_schedule(manifest.read_text())
            why = "only its `schedule` may change from a thread"
        except (ValueError, UnicodeDecodeError) as e:
            same, why = False, f"it no longer reads as TOML ({e})"
        if not same:
            manifest.write_bytes(before[manifest])
            changed.remove(manifest)
            report.append(f"↩️ Undid a change to `{jobs.MANIFEST}`: {why}.")
    sched = manifest
    if sched in changed:
        old = schedule_of(sched, before[sched])
        check = subprocess.run([str(jobs.CODE / "bin" / "job-schedule"), "--check", job], capture_output=True, text=True)
        if check.returncode != 0:
            sched.write_bytes(before[sched])
            changed.remove(sched)
            why = (check.stderr.strip() or "it was refused").lstrip("✗ ")
            report.append(f"↩️ Kept the schedule as it was ({' · '.join(old)}): {why}.")
        else:
            applied = subprocess.run([str(jobs.CODE / "bin" / "job-schedule"), job], capture_output=True, text=True)
            if applied.returncode == 0:
                report.append(f"⏰ **Schedule** {' · '.join(old)} → {applied.stdout.strip()}")
            else:  # checked, but the job can't be read now: back to the old one, which ran
                sched.write_bytes(before[sched])
                changed.remove(sched)
                subprocess.run([str(jobs.CODE / "bin" / "job-schedule"), job], capture_output=True)
                report.append(f"↩️ Kept the schedule as it was: it couldn't be read "
                              f"({(applied.stderr or applied.stdout).strip()[:200]}).")
    if not changed:
        return report
    names = [str(p.relative_to(jobs.ROOT)) for p in changed]
    msg = f"{job}: {', '.join(str(p.relative_to(job_dir)) for p in changed)} changed from {where} (#{thread_id})"
    added = git("add", "--", *names)
    done = added.returncode == 0 and git("commit", "-q", "-m", msg, "--", *names).returncode == 0
    commit = git("rev-parse", "--short", "HEAD").stdout.strip() if done else None
    print(f"changed {', '.join(names)}" + (f": commit {commit}" if commit else ": not committed"), flush=True)
    for p in changed:
        if p == sched:
            continue
        rel = p.relative_to(job_dir)
        new = p.read_text(errors="replace") if p.exists() else ""
        lines = diff_lines(before.get(p, b"").decode(errors="replace"), new)
        what = "Removed" if not p.exists() else "Added" if p not in before else "Changed"
        report.append(f"✏️ **{what} `{rel}`**" + (f" · commit `{commit}`" if commit else " (not committed)"))
        report.append("```diff\n" + "\n".join(lines) + "\n```")
    if sched in changed and not commit:
        report.append("(the schedule change isn't committed)")
    return report
