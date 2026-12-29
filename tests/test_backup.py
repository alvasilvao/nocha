"""bin/nocha-backup: what a new data folder (bin/nocha-init) keeps in its history each night."""
import os
import pathlib
import subprocess
import tempfile
import unittest

from support import CODE


class Backup(unittest.TestCase):
    def test_what_jobs_make_is_kept_and_working_state_isnt(self):
        """A job's own lists (what it already posted) are nowhere else: its posts are notes too, those aren't."""
        with tempfile.TemporaryDirectory() as tmp:
            home, notes = pathlib.Path(tmp).resolve() / "nocha", pathlib.Path(tmp).resolve() / "notes"
            notes.mkdir()
            env = {**os.environ, "NOCHA_HOME": str(home), "NOTES_DIR": str(notes)}

            def run(*cmd):
                r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, env=env, timeout=60)
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
                return r.stdout

            run(CODE / "bin/nocha-init")
            self.assertTrue((home / "nocha.toml").is_file())
            for f in ("data/2026-12-29.md", "data/posted.txt", "data/given.jsonl", "scratch/a.rs"):
                p = home / "jobs/sky" / f
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text("x\n")
            (home / "logs").mkdir(exist_ok=True)
            (home / "logs/run.jsonl").write_text("x\n")
            run(CODE / "bin/nocha-backup")
            kept = set(run("git", "-C", home, "ls-files").split("\n"))
            self.assertLessEqual({"jobs/sky/data/2026-12-29.md", "jobs/sky/data/posted.txt", "jobs/sky/data/given.jsonl"}, kept)
            self.assertFalse([f for f in kept if f.startswith(("jobs/sky/scratch", "logs/", "state/", ".env"))])


if __name__ == "__main__":
    unittest.main()
