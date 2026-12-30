"""The to-dos of a note, as Nocha reads them (scanTodos in web/src/server/todos.server.ts), for the jobs that go
over them. The same cases test both: tests/same-rules.json."""
import re

# `- [ ] text`, `* [x] text`, `1. [ ] text`, indented or not; `[/]` is in progress (open), `[-]` cancelled (closed, as done).
CHECKBOX = re.compile(r"\s*(?:[-*+]|\d+[.)])\s+\[([ xX/-])\]\s+(.*\S)\s*")
FRONTMATTER = re.compile(r"\A---\r?\n.*?\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
FENCE = re.compile(r"\s*(```|~~~)")
DUE = re.compile(r"📅\s*(\d{4}-\d{2}-\d{2})")


def scan(text):
    """Every to-do in it, as (whether it's done or cancelled, its words, its line). Not those in frontmatter or code blocks."""
    out, fence = [], False
    for line in FRONTMATTER.sub("", text, count=1).split("\n"):
        if FENCE.match(line):
            fence = not fence
        m = None if fence else CHECKBOX.fullmatch(line)
        if m:
            out.append((m[1] not in " /", m[2], line.strip()))
    return out


def open_todos(text):
    """The open ones: (its line, the day it's due, "2026-12-20", or None)."""
    return [(line, due[1] if (due := DUE.search(words)) else None) for done, words, line in scan(text) if not done]
