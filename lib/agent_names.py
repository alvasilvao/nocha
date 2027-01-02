"""Move one agent identity together with its jobs, private state and DM references."""
import contextlib
import json
import re
import sqlite3

import jobs
from nocha_home import AGENTS, JOBS, NOTES, STATE, JobError, NAME, tomllib


@contextlib.contextmanager
def changes():
    """Undo filesystem changes if validation, an edit or the database commit fails."""
    STATE.mkdir(parents=True, exist_ok=True)
    with contextlib.ExitStack() as undo:
        path = STATE / "nocha.db"
        db = sqlite3.connect(path if path.is_file() else ":memory:", timeout=5)
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE")
            db.execute("PRAGMA defer_foreign_keys=ON")
            yield db, undo
            db.commit()
            undo.pop_all()
        finally:
            db.close()


def channels(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='channels'").fetchone():
        return set()
    return {row[0][3:] for row in db.execute("SELECT id FROM channels WHERE id LIKE 'dm-%'")}


def taken(db, name):
    return (AGENTS / name).exists() or (STATE / "dm" / name).exists() or name in channels(db)


def replace(undo, file, text):
    if file.is_symlink():
        raise JobError(f"Cannot change a linked file: {file}")
    if file.exists():
        undo.callback(file.write_bytes, file.read_bytes())
    else:
        undo.callback(file.unlink, missing_ok=True)
    jobs.write_whole(file, text)


def move(db, undo, old, new):
    """Update explicit job assignments only. Unassigned jobs always follow the default."""
    if not NAME.fullmatch(old) or not NAME.fullmatch(new) or taken(db, new):
        raise JobError(f"Choose another agent name. @{new} is taken.")
    files = []
    for path in (AGENTS / old, STATE / "dm" / old):
        if not path.exists():
            continue
        if path.is_symlink():
            raise JobError(f"Cannot move a linked folder: {path}")
        dest = path.with_name(new)
        path.rename(dest)
        undo.callback(dest.rename, path)
        if path.parent == AGENTS:
            files.extend([path, dest])
            config = dest / "agent.toml"
            if config.exists():
                text = jobs.with_key(config.read_text(), "label", json.dumps(new))
                replace(undo, config, text.replace("# The agent " + old + ":", "# The agent " + new + ":"))
    for path in JOBS.glob("*/job.toml"):
        text = path.read_text()
        if tomllib.loads(text).get("agent") == old:
            text = jobs.with_key(text, "agent", json.dumps(new))
            if tomllib.loads(text).get("agent") != new:
                raise JobError(f"Could not update {path}")
            replace(undo, path, text)
            files.append(path)
    if old not in channels(db):
        return files
    src, dst = "dm-" + old, "dm-" + new
    folder = db.execute("SELECT folder FROM channels WHERE id=?", (src,)).fetchone()[0]
    if folder:
        mark = NOTES / folder / ".channel"
        if mark.is_file() and mark.resolve().is_relative_to(NOTES) and not mark.is_symlink():
            replace(undo, mark, re.sub(r"(?m)^(channel:\s*)" + re.escape(src) + r"$", r"\g<1>" + dst, mark.read_text()))
    db.execute("UPDATE channels SET id=?, name=?, label=?, bot_label=? WHERE id=?", (dst, dst, new, new, src))
    for table, field in (("messages", "channel_id"), ("messages", "author"), ("reads", "channel_id"),
                         ("saved", "channel_id"), ("gone_channels", "channel_id"), ("projects", "channel"),
                         ("note_changes", "author"), ("writer_sessions", "author"), ("stars", "ref"), ("section_items", "ref")):
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
            where = " AND kind='channel'" if field == "ref" else ""
            db.execute(f"UPDATE {table} SET {field}=? WHERE {field}=?" + where, (dst, src))
    db.execute("UPDATE messages SET meta=json_set(meta, '$.mention', ?) WHERE json_valid(meta) AND json_extract(meta, '$.mention')=?", (new, old))
    return files


def upgrade():
    """Run before the scheduler and web server. Free nocha before moving the old default."""
    with changes() as (db, undo):
        old = taken(db, "assistant")
        # A restored data folder may lack the old DM database. A scoped project
        # named nocha must never inherit the privileges of the built-in agent.
        config = AGENTS / "nocha/agent.toml"
        legacy = config.is_file() and tomllib.loads(config.read_text()).get("label") != "nocha"
        if not old and not legacy:
            return []
        files = []
        if taken(db, "nocha"):
            name = "nocha-project"
            n = 2
            while taken(db, name):
                name = f"nocha-project-{n}"
                n += 1
            files.extend(move(db, undo, "nocha", name))
        files.extend(move(db, undo, "assistant", "nocha"))
        return files
