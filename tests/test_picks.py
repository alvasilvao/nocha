"""Picks in two jobs: picks-topics sees the daily notes, without the web; picks gets only its topics."""
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import unittest

from support import CODE, NOCHA, NOTES, make_job


class Prepare(unittest.TestCase):
    def run_prepare(self, job, template="picks-topics", db=NOCHA / "none.db"):
        return subprocess.run([sys.executable, str(CODE / "templates" / template / "prepare")], capture_output=True, text=True,
                              cwd=job.dir, env={**os.environ, "JOB_DIR": str(job.dir), "NOCHA_DB": str(db)})

    def test_only_new_notes_with_something_in_them(self):
        daily = NOTES / "Daily"
        shutil.rmtree(daily, ignore_errors=True)
        daily.mkdir()
        self.addCleanup(shutil.rmtree, daily)
        job = make_job("picks-test", 'label = "Picks"\n[rules]\nread = ["job"]\n')
        (daily / "2026-01-02.md").write_text("## Log\n")
        self.assertEqual(self.run_prepare(job).returncode, 10)
        (daily / "2026-01-03.md").write_text("Thinking about raised beds\n")
        (daily / "Ideas.md").write_text("not a day\n")
        r = self.run_prepare(job)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("raised beds", r.stdout)
        self.assertNotIn("not a day", r.stdout)
        (job.dir / "data").mkdir(exist_ok=True)
        (job.dir / "data" / "skipped.txt").write_text("nothing\n")
        os.utime(job.dir / "data" / "skipped.txt", (time.time() + 60,) * 2)
        self.assertEqual(self.run_prepare(job).returncode, 10)

    def test_my_messages_and_study_goals_but_no_dms_or_jobs_posts(self):
        daily, study = NOTES / "Daily", NOTES / "Study"
        for d in (daily, study):
            shutil.rmtree(d, ignore_errors=True)
            d.mkdir()
            self.addCleanup(shutil.rmtree, d)
        (daily / "2026-01-03.md").write_text("Thinking about raised beds\n")
        (study / "Rust.md").write_text("## My goal\nWrite a parser\n\n## My questions\n\n## Map\nthe tutor's map\n")
        (study / "Yoga.md").write_text("## My goal\n(not set: reply in a lesson's thread to tell me)\n")
        job = make_job("picks-messages", 'label = "Picks"\n[rules]\nread = ["job"]\n')
        self.addCleanup(shutil.rmtree, job.dir)
        file = NOCHA / "picks-test.db"
        self.addCleanup(file.unlink)
        db = sqlite3.connect(file)
        db.execute("CREATE TABLE channels (id TEXT, name TEXT)")
        db.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, channel_id TEXT, thread_id INTEGER, author TEXT, "
                   "body TEXT, created_at INTEGER, note_id TEXT, hidden_at INTEGER)")
        db.executemany("INSERT INTO channels VALUES (?, ?)", [("cycling", "cycling"), ("dm-assistant", "dm-assistant")])
        now = int(time.time() * 1000)
        db.executemany("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
            (1, "cycling", None, "cycling", "# Tonight's races\nthe job's words", now, None, None),
            (2, "cycling", 1, "me", "how do cobbles\nchange tactics?", now, None, None),
            (3, "dm-assistant", None, "me", "a private thing", now, None, None),
            (4, "cycling", 1, "me", "an old reply", now - 5 * 86400_000, None, None),
            (5, "cycling", 1, "me", "a deleted reply", now, None, now),
            (6, "cycling", None, "me", "a note's post", now, "Daily/2026-01-03", None)])
        db.commit()
        db.close()
        r = self.run_prepare(job, db=file)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("- #cycling, under “Tonight's races”: how do cobbles change tactics?", r.stdout)
        self.assertIn("- Rust, my goal: Write a parser", r.stdout)
        for no in ("the job's words", "a private thing", "an old reply", "a deleted reply", "a note's post", "my questions:", "tutor's map", "not set"):
            self.assertNotIn(no, r.stdout)

    def test_picks_gets_the_topics_and_not_the_notes(self):
        topics = make_job("p-topics", 'label = "T"\ntemplate = "picks-topics"\n[rules]\nread = ["job"]\n')
        job = make_job("p", 'label = "P"\ntemplate = "picks"\n[rules]\nweb = true\nread = ["job"]\n')
        for j in (topics, job):
            self.addCleanup(shutil.rmtree, j.dir)
            (j.dir / "data").mkdir(exist_ok=True)
        self.assertEqual(self.run_prepare(job, "picks").returncode, 10)
        (topics.dir / "data" / "2026-01-03.md").write_text("- raised beds\n")
        r = self.run_prepare(job, "picks")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("raised beds", r.stdout)
        (job.dir / "data" / "skipped.txt").write_text("x\n")
        os.utime(job.dir / "data" / "skipped.txt", (time.time() + 60,) * 2)
        self.assertEqual(self.run_prepare(job, "picks").returncode, 10)
        shutil.rmtree(topics.dir)
        r = self.run_prepare(job, "picks")
        self.assertEqual(r.returncode, 1)
        self.assertIn("picks-topics", r.stderr)
        topics.dir.mkdir()


if __name__ == "__main__":
    unittest.main()
