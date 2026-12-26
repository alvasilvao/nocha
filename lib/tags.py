"""The tags of a note, as Nocha reads them (web/src/lib/tags.ts): `#idea`, `#sport/cycling` at a line's start or after
a space or `(`, not only digits, not in code or inside links; or `tags:` in the frontmatter. The same cases test
both: tests/same-rules.json."""
import re

BODY = r"[\w/-]*(?:[^\W\d]|[/-])[\w/-]*"
INLINE = re.compile(rf"(?:^|(?<=[\s(]))#({BODY})", re.M)
FRONTMATTER = re.compile(r"\A---\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
KEY = re.compile(r"tags?\s*:\s*(.*)", re.I)


def clean(raw):
    """A tag's name without its #, slashes trimmed, or None if it isn't one."""
    t = raw.strip().removeprefix("#").strip("/")
    return t if re.fullmatch(BODY, t) and "//" not in t else None


def inline(text):
    """The tags written in a text (no frontmatter here), in order."""
    text = re.sub(r"```.*?```|`[^`\n]*`", " ", text, flags=re.S)
    text = re.sub(r"!?\[\[[^\]\n]*\]\]|\]\([^)\n]*\)", " ", text)
    return [t for m in INLINE.finditer(text) if (t := clean(m[1]))]


def in_frontmatter(text):
    out, lines = [], text.splitlines()
    for i, line in enumerate(lines):
        m = KEY.fullmatch(line)
        if not m:
            continue
        if value := m[1].strip():  # [a, b], or a, b
            out += [clean(p.strip("\"'")) for p in re.split(r"[,\s]+", value.removeprefix("[").removesuffix("]"))]
            continue
        for under in lines[i + 1:]:  # a "- tag" list under it
            item = re.fullmatch(r"\s*-\s+(.*)", under)
            if item:
                out.append(clean(item[1].strip().strip("\"'")))
            elif under.strip():
                break
    return [t for t in out if t]


def tags_of(body):
    """A note's tags: the frontmatter's, then the text's, each once whatever its case, as first written."""
    m = FRONTMATTER.match(body)
    found = in_frontmatter(m[1]) + inline(body[m.end():]) if m else inline(body)
    seen = {}
    for t in found:
        seen.setdefault(t.lower(), t)
    return list(seen.values())
