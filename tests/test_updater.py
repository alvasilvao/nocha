"""bin/nocha-updater and bin/nocha's rollback, with a stand-in for Docker: what Nocha can write in state/update/
is never run, written through or trusted, and going back never loses a database."""
import os
import pathlib
import re
import shutil
import sqlite3
import subprocess
import tempfile
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
# `docker run … -v X:/s … -c CODE` runs CODE here on X; `docker inspect` says Nocha runs and nothing updates.
DOCKER = r'''#!/usr/bin/env python3
import os, subprocess, sys
a = sys.argv[1:]
if a[0] == "inspect":
    print("false" if a[-1].endswith("-updating") else "true")
elif a[0] == "run" and not os.environ.get("NO_DOCKER"):
    s = a[a.index("-v") + 1].rsplit(":", 1)[0]
    sys.exit(subprocess.run([sys.executable, "-c", a[-1].replace("/s/", s + "/")]).returncode)
else:
    sys.exit(125)
'''


class Case(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.t = pathlib.Path(t.name)
        (self.t / "path").mkdir()
        (self.t / "path" / "docker").write_text(DOCKER)
        (self.t / "path" / "docker").chmod(0o755)
        self.data = self.t / "space" / ".nocha"
        (self.data / "state" / "update").mkdir(parents=True)
        self.env = {"PATH": f"{self.t / 'path'}:{os.environ['PATH']}", "HOME": str(self.t)}


class Listens(Case):
    def setUp(self):
        super().setUp()
        # A copy, next to a stand-in for bin/nocha: never the real one.
        src = self.t / "src"
        (src / "bin").mkdir(parents=True)
        shutil.copy(ROOT / "bin" / "nocha-updater", src / "bin")
        (src / "bin" / "nocha").write_text("#!/bin/sh\necho ran $1\n")
        (src / "bin" / "nocha").chmod(0o755)
        (src / ".env").write_text(f"NOCHA_SPACE={self.data.parent}\nNOCHA_CONTAINER=nocha-test\n")
        self.src, self.dir = src, self.data / "state" / "update"
        self.env["TMPDIR"] = str(src / ".tmp")

    def listen(self, until):
        p = subprocess.Popen(["bash", self.src / "bin" / "nocha-updater", "listen"], env=self.env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        try:
            end = time.time() + 15
            while time.time() < end and not until():
                time.sleep(0.1)
            met = until()  # before it stops: it takes `alive` away
            time.sleep(0.5)
        finally:
            p.terminate()
            err = p.communicate(timeout=10)[1]
        self.assertTrue(met, err)

    def says(self, name, text):
        f = self.dir / name
        return lambda: f.exists() and text in f.read_text()

    def test_only_the_dedicated_inbox_accepts_requests(self):
        inbox = self.t / "inbox"
        inbox.mkdir()
        self.env["NOCHA_REQUESTS"] = str(inbox)
        now = str(int(time.time()))
        (self.dir / "tailscale").write_text(now)
        (inbox / "tailscale").write_text(now + "extra")
        self.listen(lambda: not (inbox / "tailscale").exists())
        self.assertFalse((self.dir / "tailscale.run").exists())
        (inbox / "tailscale").write_text(now)
        self.listen(self.says("tailscale.run", "state=done"))
        self.assertTrue((self.dir / "tailscale").exists())

    def test_a_command_in_its_files_never_runs(self):
        bad = f"x[$(touch {self.t}/ran)]"
        (self.dir / "run").write_text(f"state=updating\nstarted={bad}\n")
        (self.dir / "notes.run").write_text(f"state=switching\nat={bad}\n")
        run, notes = self.says("run", "state=failed"), self.says("notes.run", "state=failed")
        self.listen(lambda: run() and notes())
        self.assertFalse((self.t / "ran").exists())

    def test_an_update_just_started_is_left_alone(self):
        (self.dir / "run").write_text(f"state=updating\nstarted={int(time.time())}\n")
        self.listen((self.dir / "alive").exists)
        self.assertIn("state=updating", (self.dir / "run").read_text())

    def test_never_writes_through_a_link(self):
        mine = self.t / "mine"
        mine.write_text("mine")
        for name in ("tailscale.log", "tailscale.run", "alive"):
            (self.dir / name).symlink_to(mine)
        (self.dir / "tailscale").write_text(str(int(time.time())))
        self.listen(self.says("tailscale.run", "state=done"))
        self.assertEqual(mine.read_text(), "mine")
        self.assertEqual((self.dir / "tailscale.log").read_text(), "ran tailscale\n")
        self.assertEqual((self.dir / "tailscale.log").stat().st_mode & 0o777, 0o600)

    def test_its_temporary_files_are_not_in_the_data_folder(self):
        compose = (ROOT / "compose.yml").read_text()
        self.assertEqual(re.findall(r"^\s+TMPDIR: (.*)$", compose, re.M), ["${NOCHA_SRC:-/code}/.tmp"])


class GoesBack(Case):
    def setUp(self):
        super().setUp()
        self.state = self.data / "state"
        code = (ROOT / "bin" / "nocha").read_text()
        parts = [re.search(rf"^{f}\(\) \{{.*?^\}}\n", code, re.M | re.S).group() for f in ("same_tables", "db_for", "backup_db", "keep_backup", "update")]
        self.functions = "set -euo pipefail\nsay() { echo \"$*\"; }\n" + "".join(parts)
        self.script = self.functions + 'db_for image\n'
        self.env.update(DATA=str(self.data), NOCHA_UID="1", NOCHA_GID="1")

    def db(self, name, *tables, row=None):
        (self.state / name).unlink(missing_ok=True)
        c = sqlite3.connect(self.state / name)
        for t in tables:
            c.execute(f"CREATE TABLE {t} (x)")
        c.execute(f"INSERT INTO {tables[0]} VALUES (?)", [row or name])
        c.commit()
        c.close()

    def row(self, f):
        c = sqlite3.connect(f)
        self.addCleanup(c.close)
        return c.execute("SELECT x FROM a").fetchone()[0]

    def back(self, **env):
        return subprocess.run(["bash", "-c", self.script], env={**self.env, **env}, capture_output=True, text=True)

    def kept(self):
        return sorted(self.row(f) for f in self.state.glob("nocha.db.after-*"))

    def test_the_same_tables_keep_todays(self):
        self.db("nocha.db", "a", row="today")
        self.db("nocha.db.before-update", "a")
        self.assertEqual(self.back().returncode, 0)
        self.assertEqual((self.row(self.state / "nocha.db"), self.kept()), ("today", []))

    def test_going_back_twice_keeps_both(self):
        self.db("nocha.db.before-update", "a", row="before")
        for today in ("month", "later"):
            self.db("nocha.db", "a", "b", row=today)
            r = self.back()
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(self.row(self.state / "nocha.db"), "before")
            time.sleep(1.1)  # named by the second
        self.assertEqual(self.kept(), ["later", "month"])

    def update(self, image, comes_up=True):
        """The real update(), its Docker and settings pretended: the image changes the database's tables when it starts."""
        script = self.functions + f'''
FIRST="" PORT=1 NAME=x
fail() {{ echo "$*" >&2; exit 1; }}
get() {{ cat "$DATA/$1" 2>/dev/null || true; }}
put() {{ printf %s "$2" >"$DATA/$1"; }}
own_jobs() {{ :; }}; trial() {{ :; }}; wait_runs() {{ :; }}; compose() {{ :; }}; remove_old() {{ :; }}; stop_native() {{ :; }}
prune() {{ :; }}; updater() {{ :; }}; confine_check() {{ :; }}; running() {{ :; }}; back_on() {{ :; }}
docker() {{
  case "$*" in *backup*) cp "$DATA/state/nocha.db" "$DATA/state/nocha.db.updating" ;; "image inspect"*) ;; *) command docker "$@" ;; esac
}}
up() {{
  [[ $1 != {image} ]] || sqlite "CREATE TABLE IF NOT EXISTS {image} (x)"
  [[ $1 != {image} || -n "{'1' if comes_up else ''}" ]]
}}
sqlite() {{ python3 -c 'import sqlite3, sys; c = sqlite3.connect(sys.argv[1]); c.execute(sys.argv[2]); c.commit()' "$DATA/state/nocha.db" "$1"; }}
update {image}
'''
        return subprocess.run(["bash", "-c", script], env=self.env, capture_output=True, text=True)

    def tables(self, name):
        c = sqlite3.connect(self.state / name)
        self.addCleanup(c.close)
        return sorted(r[0] for r in c.execute("SELECT name FROM sqlite_master"))

    def test_a_failed_update_leaves_rollback_its_database(self):
        self.db("nocha.db", "a")
        (self.data / "NOCHA_IMAGE").write_text("v1")
        self.assertEqual(self.update("v2").returncode, 0)
        r = self.update("v3", comes_up=False)
        self.assertEqual(r.returncode, 1)
        self.assertIn("back on v2", r.stderr)
        self.assertEqual((self.data / "NOCHA_PREVIOUS").read_text(), "v1")
        self.assertEqual(self.tables("nocha.db"), ["a", "v2"])
        self.assertEqual(self.tables("nocha.db.before-update"), ["a"])
        self.assertFalse((self.state / "nocha.db.updating").exists())
        # The same version again changes neither.
        self.assertEqual(self.update("v2").returncode, 0)
        self.assertEqual(self.tables("nocha.db.before-update"), ["a"])
        self.assertEqual(self.back().returncode, 0)
        self.assertEqual(self.tables("nocha.db"), ["a"])

    def test_not_knowing_changes_nothing(self):
        self.db("nocha.db", "a", "b", row="today")
        self.db("nocha.db.before-update", "a")
        self.assertNotEqual(self.back(NO_DOCKER="1").returncode, 0)
        (self.state / "nocha.db.before-update").write_text("not a database, but long enough to be read as one")
        self.assertNotEqual(self.back().returncode, 0)
        self.assertEqual((self.row(self.state / "nocha.db"), self.kept()), ("today", []))


@unittest.skipUnless(shutil.which("sqlite3"), "needs sqlite3")
class Restore(Case):
    """bin/nocha restore: the database from a dump, in place of the one that's there, which is kept."""

    def setUp(self):
        super().setUp()
        self.state, self.dump = self.data / "state", self.data / "backup" / "nocha.sql"
        self.dump.parent.mkdir()
        source = (ROOT / "bin" / "nocha").read_text()
        restore = re.search(r"^restore\(\) \{.*?^\}\n", source, re.M | re.S).group()
        # Docker runs its command here, on the folders it's given; the rest is said, not done.
        self.script = """set -euo pipefail
say() { echo "$*"; }; fail() { echo "$*" >&2; exit 1; }
get() { echo image; }; full() { printf %s "$1"; }; wait_runs() { echo waited; }; compose() { echo "compose $*" >>"$DATA/did"; }
up() { echo "up $1" >>"$DATA/did"; [ ! -e "$DATA/wont-start" ]; }
docker() {
  local s="${*: -1}"
  s="${s//\\/s\\//$DATA/state/}"; s="${s//\\/dump.sql/$dump}"
  sh -c "$s"
}
""" + restore + 'restore "$@"\n'
        self.make("nocha.db", "INSERT INTO m VALUES ('now')")

    def make(self, name, *more):
        c = sqlite3.connect(self.state / name)
        self.addCleanup(c.close)
        c.executescript(";".join(["CREATE TABLE m (body)", *more]) + ";")
        return c

    def restore(self, dump=None):
        r = subprocess.run(["bash", "-c", self.script, "restore", *([str(dump)] if dump else [])],
                           env={**self.env, "DATA": str(self.data), "NOCHA_UID": "1", "NOCHA_GID": "1"}, capture_output=True, text=True)
        did = self.data / "did"
        return r, did.read_text().splitlines() if did.exists() else []

    def said(self, path):
        c = sqlite3.connect(path)
        self.addCleanup(c.close)
        return [b for (b,) in c.execute("SELECT body FROM m")]

    def as_it_was(self):
        self.assertEqual(self.said(self.state / "nocha.db"), ["now"])
        self.assertEqual(sorted(p.name for p in self.state.iterdir()), ["nocha.db", "update"])

    def test_the_dump_takes_its_place_and_the_old_one_is_kept(self):
        self.dump.write_text("BEGIN TRANSACTION;\nCREATE TABLE m (body);\nINSERT INTO m VALUES ('last night');\nCOMMIT;\n")
        # Written since it was last folded in: kept beside it, never read into the restored one.
        (self.state / "nocha.db-wal").write_bytes(b"")
        r, did = self.restore()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(did, ["compose stop nocha tailscale", "up image"])
        self.assertEqual(self.said(self.state / "nocha.db"), ["last night"])
        kept, = self.state.glob("nocha.db.replaced-*[0-9]")
        self.assertIn(kept.name, r.stdout)
        self.assertFalse((self.state / "nocha.db-wal").exists())
        self.assertTrue(kept.with_name(kept.name + "-wal").exists())
        self.assertEqual(self.said(kept), ["now"])

    def test_a_dump_cut_short_or_missing_stops_nothing(self):
        for text, why in ((None, "no dump"), ("BEGIN TRANSACTION;\nCREATE TABLE m (body);\n", "incomplete")):
            if text:
                self.dump.write_text(text)
            r, did = self.restore()
            self.assertEqual((r.returncode, did), (1, []))
            self.assertIn(why, r.stderr)
            self.as_it_was()

    def test_a_dump_that_doesnt_read_changes_nothing_and_nocha_starts_again(self):
        other = self.data / "other.sql"
        other.write_text("BEGIN TRANSACTION;\nCREATE TABLE m (body);\nINSERT INTO nowhere VALUES (1);\nCOMMIT;\n")
        r, did = self.restore(other)
        self.assertEqual((r.returncode, did), (1, ["compose stop nocha tailscale", "up image"]))
        self.assertIn("the database is as it was", r.stderr)
        self.as_it_was()

    def test_says_when_nocha_doesnt_answer_after(self):
        self.dump.write_text("BEGIN TRANSACTION;\nCREATE TABLE m (body);\nCOMMIT;\n")
        (self.data / "wont-start").touch()
        r, _ = self.restore()
        self.assertEqual(r.returncode, 1)
        self.assertIn("restored, but Nocha doesn't answer", r.stderr)
        self.assertEqual(self.said(self.state / "nocha.db"), [])


if __name__ == "__main__":
    unittest.main()
