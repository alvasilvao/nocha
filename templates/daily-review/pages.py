"""People, places, organizations and topics in my daily notes (used by prepare and after).

Each has a page: People/<Name>.md, Places/<Name>.md, Organizations/<Name>.md, Topics/<Name>.md
(something ongoing: the apartment purchase, a trip). The review links them in the organized note,
`[[People/Katherine|Katherine]]`, and lists them in data/<date>.pages (JSON, not .json: job-session takes
a no-post job's newest .md or .json as its result):

    [{"kind": "person", "name": "Katherine", "about": "My yoga teacher at Riverside", "mention": "Hard class",
      "relation": "yoga teacher"}]

`after` makes a missing page (frontmatter for a person, place or organization, the `about` line, then `## Mentions`)
and adds the day's mention to each
page: `- [[Daily/2026-12-15]] Hard class`. A page that's there is mine too: only that line is added,
at the end of its `## Mentions` (the heading is added if I removed it), once per day.
"""
import json
import os
import pathlib
import re
import sys

sys.path.insert(0, os.path.join(os.environ.get("NOCHA_CODE") or pathlib.Path(__file__).resolve().parents[2], "lib"))
import jobs  # noqa: E402

NOTES = jobs.NOTES  # the vault, as every script finds it (lib/jobs.py)
KINDS = {"person": "People", "place": "Places", "organization": "Organizations", "topic": "Topics"}
MENTIONS = "## Mentions"
# A new page's frontmatter, by kind: `aliases: []` always, the rest only when the review knew it.
FIELDS = {"People": ["relation"], "Places": ["type", "city"], "Organizations": ["type"]}
BAD_NAME = re.compile(r'[\\/:*?"<>|#^\[\]]')
FRONTMATTER = re.compile(r"\A---\n(.*?)\n---[ \t]*\n", flags=re.S)
# A link to one of these pages: [[People/Katherine]] or [[People/Katherine|Katherine]].
PAGE_LINK = re.compile(r"\[\[(" + "|".join(KINDS.values()) + r")/([^\]|#\n]+)(?:[#|][^\]\n]*)?\]\]")


def clean_name(name):
    """A page name Obsidian accepts, or '' (no slashes, brackets…; no leading dot)."""
    name = re.sub(r"\s+", " ", BAD_NAME.sub(" ", str(name or ""))).strip().lstrip(".").strip()
    return name[:80]


def page_file(folder, name):
    """The page's file: one that's there under another case ('katherine' is Katherine.md), else a new one."""
    for f in (NOTES / folder).glob("*.md"):
        if f.stem.lower() == name.lower():
            return f
    return NOTES / folder / f"{name}.md"


def aliases(text):
    """The `aliases:` in a page's frontmatter (a list, inline or one per line)."""
    m = FRONTMATTER.match(text)
    if not m:
        return []
    fm = m.group(1)
    inline = re.search(r"(?m)^aliases:\s*\[(.*)\]\s*$", fm)
    if inline:
        return [a.strip().strip("'\"") for a in inline.group(1).split(",") if a.strip()]
    block = re.search(r"(?m)^aliases:\s*\n((?:\s+-\s.*\n?)+)", fm)
    return [l.strip()[1:].strip().strip("'\"") for l in block.group(1).splitlines()] if block else []


def about(text):
    """A page's first line of text (who or what it is)."""
    body = FRONTMATTER.sub("", text, count=1)
    for line in body.splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            return line[:120]
    return ""


def existing():
    """{folder: [(name, aliases, about)]} for the pages there are."""
    out = {}
    for folder in KINDS.values():
        pages = []
        for f in sorted((NOTES / folder).glob("*.md")):
            try:
                text = f.read_text()
            except OSError:
                continue
            pages.append((f.stem, aliases(text), about(text)))
        out[folder] = pages
    return out


def mentions_file(result_file):
    """data/<date>.pages, next to data/<date>.md."""
    return result_file.with_suffix(".pages")


def read_mentions(result_file, organized):
    """What the review listed, checked, plus every page the organized note links that it didn't
    list (a page with no line about it). Returns [(folder, name, about, mention, fields)], one per page."""
    folder_of = KINDS
    listed = []
    f = mentions_file(result_file)
    if f.exists():
        try:
            data = json.loads(f.read_text())
        except ValueError as e:
            raise SystemExit(f"after: {f.name} isn't JSON ({e}); not changing anything") from None
        for d in data if isinstance(data, list) else []:
            if not isinstance(d, dict) or d.get("kind") not in folder_of:
                continue
            name = clean_name(d.get("name"))
            if name:
                one = lambda k: re.sub(r"\s+", " ", str(d.get(k) or "")).strip()[:300]
                folder = folder_of[d["kind"]]
                fields = {k: one(k)[:80] for k in FIELDS.get(folder, []) if one(k)}
                listed.append((folder, name, one("about"), one("mention"), fields))
    out, seen = [], set()
    for m in listed:
        if (m[0], m[1].lower()) not in seen:
            seen.add((m[0], m[1].lower()))
            out.append(m)
    for folder, name in PAGE_LINK.findall(organized):
        name = clean_name(name)
        if name and (folder, name.lower()) not in seen:
            seen.add((folder, name.lower()))
            out.append((folder, name, "", "", {}))
    return out


def by_alias(mentions, organized, original):
    """A page linked by a name it doesn't have but one of its aliases ([[People/Katherine]] when the page
    is Catherine.md, aliases: [Katherine]) is that page: the links in the organized note point to it,
    and no second page is made. Links that were in my original note are left as I wrote them.
    Returns (organized, mentions, [(old name, page)])."""
    alias_of = {}
    for folder, found in existing().items():
        for name, al, _ in found:
            for a in al:
                alias_of.setdefault((folder, a.lower()), name)
    out, moved = [], []
    for folder, name, ab, mention, fields in mentions:
        page = alias_of.get((folder, name.lower()))
        if page and not page_file(folder, name).exists():
            moved.append((f"{folder}/{name}", f"{folder}/{page}"))
            link = re.compile(r"\[\[" + re.escape(folder) + "/" + re.escape(name) + r"(?=[\]|#])", re.I)
            if not link.search(original):
                organized = link.sub(f"[[{folder}/{page}", organized)
            name = page
        out.append((folder, name, ab, mention, fields))
    # Two names for one page (both linked): one mention.
    seen, merged = set(), []
    for m in out:
        if (m[0], m[1].lower()) not in seen:
            seen.add((m[0], m[1].lower()))
            merged.append(m)
    return organized, merged, moved


def write_atomic(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(text)
    tmp.replace(path)


def add_mention(body, line, note_id):
    """The page with the day's line at the end of ## Mentions (once per day)."""
    if re.search(r"(?m)^- \[\[" + re.escape(note_id) + r"(\|[^\]]*)?\]\]", body):
        return body
    lines = body.rstrip("\n").split("\n")
    start = next((i for i, l in enumerate(lines) if l.strip() == MENTIONS), None)
    if start is None:
        return "\n".join(lines) + f"\n\n{MENTIONS}\n{line}\n"
    end = next((i for i in range(start + 1, len(lines)) if re.match(r"#{1,2}\s", lines[i])), len(lines))
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    lines[end:end] = [line]
    return "\n".join(lines) + "\n"


def yaml_value(v):
    """A frontmatter value: as is when YAML reads it back the same, else double-quoted."""
    if re.fullmatch(r"[^\s:#\[\]{},&*!|>'\"%@`?-][^:#\[\]{}]*", v) and not v.endswith(" ") \
            and v.lower() not in ("true", "false", "yes", "no", "null", "on", "off", "~") \
            and not re.fullmatch(r"[-+.\d][\d.e+-]*", v):
        return v
    return json.dumps(v, ensure_ascii=False)


def new_page(folder, ab, line, fields):
    """A new page: frontmatter (people, places and organizations), the about line, ## Mentions with the day's line."""
    fm = ""
    if folder in FIELDS:
        fm = "---\naliases: []\n" + "".join(
            f"{k}: {yaml_value(fields[k])}\n" for k in FIELDS[folder] if fields.get(k)) + "---\n"
    return fm + (f"{ab}\n\n" if ab else "") + f"{MENTIONS}\n{line}\n"


def update_pages(mentions, note_id):
    """Makes the missing pages and adds the mentions in this daily note. Returns (made, updated) page names."""
    made, updated = [], []
    for folder, name, ab, mention, fields in mentions:
        f = page_file(folder, name)
        line = f"- [[{note_id}]]" + (f" {mention}" if mention else "")
        if f.exists():
            body = f.read_text()
            new = add_mention(body, line, note_id)
            if new != body:
                write_atomic(f, new)
                updated.append(f"{folder}/{f.stem}")
        else:
            write_atomic(f, new_page(folder, ab, line, fields))
            made.append(f"{folder}/{f.stem}")
    return made, updated
