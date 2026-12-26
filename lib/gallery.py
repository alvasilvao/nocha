"""What a new job is made from: the templates (templates/<name>/) and the gallery's ideas."""
import os
import re
import shutil
import sys

from nocha_home import JobError, JOBS, NAME, ROOT, TEMPLATES, tomllib
from jobs import MANIFEST

# A template's files that aren't copied to a job made from it (bin/job-new writes its job.toml).
NOT_COPIED = (MANIFEST, "README.md", "__pycache__")
# In the data folder: every job here has its own files (own_copies).
COPIED_MARK = ".own-copies"


def templates():
    """The shipped job types: templates/<name>/ with a prompt.md."""
    return sorted(d.name for d in TEMPLATES.iterdir() if (d / "prompt.md").exists()) if TEMPLATES.is_dir() else []


def copy_template(template, job_dir):
    """Copies the template's files the job doesn't have (its prompt, scripts and what they import) into
    its folder: its own from then on. Returns the paths made."""
    made = []
    # What its scripts do beyond its rules is the template's to say only when all of them are the template's.
    own_scripts = any((job_dir / n).exists() for n in ("prepare", "after"))
    for f in sorted((TEMPLATES / template).iterdir()):
        to = job_dir / f.name
        if f.name in NOT_COPIED or not f.is_file() or os.path.lexists(to) or (own_scripts and f.name == "scripts.txt"):
            continue
        # Under another name first: a copy cut short is never taken for the whole file. A link's file, not the link.
        part = to.with_name(f".{f.name}.part")
        shutil.copyfile(f, part)
        part.chmod(0o755 if os.access(f, os.X_OK) else 0o644)
        part.rename(to)
        made.append(to)
    return made


def own_copies():
    """Once per data folder: jobs from when a template's prompt and scripts were shared get their own copies,
    as they are now. Read from job.toml's line, not load(): a job that doesn't load gets them too.
    Returns the paths made (the mark, COPIED_MARK, included), [] when it was done before."""
    mark = ROOT / COPIED_MARK
    if mark.exists():
        return []
    made = []
    for d in sorted(JOBS.iterdir()) if JOBS.is_dir() else []:
        manifest = d / MANIFEST
        m = manifest.is_file() and re.search(r"""(?m)^template\s*=\s*["']([a-z0-9][a-z0-9-]*)["']""", manifest.read_text())
        if not m:
            continue
        if (TEMPLATES / m[1]).is_dir():
            made += copy_template(m[1], d)
        else:
            print(f"jobs/{d.name}: no template `{m[1]}` to copy from", file=sys.stderr)
    mark.write_text("Every job here has its own prompt and scripts (lib/gallery.py, own_copies). Keep this file.\n")
    return [*made, mark]


GALLERY = TEMPLATES / "gallery.toml"
IDEA_KEYS = {"id": str, "title": str, "template": str, "icon": str, "label": str, "line": str, "schedule": list,
             "ask": str, "example": str, "instructions": str}


def gallery():
    """The gallery's ideas (templates/gallery.toml): good first jobs, each a template with its
    instructions and times chosen. Raises JobError on an idea that isn't right, so a mistake shows in
    the tests, not on someone's New job page."""
    import scheduler  # here: scheduler reads jobs
    if not GALLERY.is_file():
        return []
    with GALLERY.open("rb") as f:
        ideas = tomllib.load(f).get("idea", [])
    seen, out = set(), []
    for i in ideas:
        where = f"templates/gallery.toml: idea `{i.get('id', '?')}`"
        if set(i) - set(IDEA_KEYS) or not all(isinstance(i.get(k, t()), t) for k, t in IDEA_KEYS.items()):
            raise JobError(f"{where}: its keys are {', '.join(IDEA_KEYS)}")
        missing = [k for k in ("id", "title", "template", "icon", "label", "line", "schedule", "instructions") if not i.get(k)]
        if missing:
            raise JobError(f"{where}: no {', '.join(missing)}")
        if not NAME.fullmatch(i["id"]) or i["id"] in seen:
            raise JobError(f"{where}: an id is lowercase with dashes, and once")
        if i["template"] not in templates():
            raise JobError(f"{where}: no template `{i['template']}`")
        if ("{answer}" in i["label"] + i["instructions"]) != bool(i.get("ask")):
            raise JobError(f"{where}: `ask` and an {{answer}} in its label or instructions go together")
        try:
            scheduler.check(i["schedule"])
        except scheduler.BadSchedule as e:
            raise JobError(f"{where}: {e}") from None
        seen.add(i["id"])
        out.append({"ask": "", "example": "", **i, "instructions": i["instructions"].strip() + "\n"})
    return out


def from_idea(idea, answer):
    """An idea made someone's: its label and instructions with their answer in."""
    answer = " ".join(answer.split())[:200]
    if idea.get("ask") and not answer:
        raise JobError(f"{idea['ask']}?")
    return {"label": idea["label"].replace("{answer}", answer)[:60],
            "instructions": idea["instructions"].replace("{answer}", answer)}
