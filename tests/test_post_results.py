"""bin/post-results --all: only what's new is sent; one file that can't be posted never holds up the others, nor is a link out of
the job's data/ followed."""
import http.server
import json
import os
import shutil
import subprocess
import threading
import unittest

from support import CODE, NOCHA, make_job

POSTED = NOCHA / "state" / "posted.json"


class FakeNocha(http.server.BaseHTTPRequestHandler):
    seen = []

    def do_POST(self):
        msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if msg["body"] == "breaks it":
            self.send_response(500)
            return self.end_headers()
        FakeNocha.seen.append(msg)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"id": 1}')

    def log_message(self, *a):
        pass


class All(unittest.TestCase):
    def setUp(self):
        self.server = http.server.HTTPServer(("127.0.0.1", 0), FakeNocha)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        POSTED.unlink(missing_ok=True)
        for d in (NOCHA / "jobs").iterdir():
            shutil.rmtree(d)

    def sync(self, port=None):
        """Runs it; the bodies posted."""
        FakeNocha.seen = []
        self.r = subprocess.run([str(CODE / "bin" / "post-results"), "--all"], capture_output=True, text=True,
                                env={**os.environ, "NOCHA_URL": f"http://127.0.0.1:{port or self.server.server_port}"})
        return [m["body"] for m in FakeNocha.seen]

    def test_only_whats_new_is_sent(self):
        d = make_job("posts-a", 'label = "A"\n', {"data/1.md": "one", "data/2.md": "two"}).dir
        self.assertEqual(self.sync(port=9), [])  # Nocha down: nothing counts as posted
        self.assertEqual(sorted(self.sync()), ["one", "two"], self.r.stderr)
        self.assertEqual(self.sync(), [])
        (d / "data/1.md").write_text("one, again")
        os.utime(d / "data/1.md", (2e9, 2e9))
        self.assertEqual(self.sync(), ["one, again"])
        (d / "job.toml").write_text('label = "Another name"\n')
        self.assertEqual(len(self.sync()), 2)  # its channel shows the new label
        self.assertEqual(FakeNocha.seen[0]["channelInfo"]["label"], "Another name")
        self.assertEqual(self.sync(), [])

    def test_one_nocha_fails_at_or_a_pipe_holds_up_no_other(self):
        d = make_job("posts-a", 'label = "A"\n', {"data/1.md": "breaks it", "data/2.md": "two"}).dir
        os.utime(d / "data/1.md", (1e9, 1e9))
        os.mkfifo(d / "data/0.md")
        self.assertEqual(self.sync(), ["two"], self.r.stderr)
        self.assertEqual(self.r.returncode, 1)
        self.assertIn("not a file", self.r.stderr)

    def test_not_what_a_run_thats_going_or_failed_wrote(self):
        d = make_job("posts-a", 'label = "A"\n', {"data/1.md": "half"}).dir
        runs = NOCHA / "state" / "runs"
        runs.mkdir(parents=True, exist_ok=True)
        cur, record = runs / "posts-a.current.json", runs / "posts-a.jsonl"
        self.addCleanup(record.unlink, missing_ok=True)
        at = int((d / "data/1.md").stat().st_mtime)
        cur.write_text(json.dumps({"start": at, "pid": os.getpid(), "log": ""}))
        self.assertEqual(self.sync(), [])
        cur.unlink()
        record.write_text(json.dumps({"start": at - 1, "end": at + 1, "exit": 1, "result": "failed", "log": ""}) + "\n")
        self.assertEqual(self.sync(), [])
        os.utime(d / "data/1.md", (at + 60, at + 60))  # I put it right
        self.assertEqual(self.sync(), ["half"], self.r.stderr)

    def test_all_again_after_a_day_or_with_another_database(self):
        make_job("posts-a", 'label = "A"\n', {"data/1.md": "one"})
        self.assertEqual(self.sync(), ["one"])
        kept = json.loads(POSTED.read_text())
        POSTED.write_text(json.dumps({**kept, "at": kept["at"] - 25 * 3600}))
        self.assertEqual(self.sync(), ["one"])
        self.assertEqual(self.sync(), [])
        db = NOCHA / "state" / "nocha.db"
        db.write_text("")
        self.addCleanup(db.unlink)
        self.assertEqual(self.sync(), ["one"])
        self.assertEqual(self.sync(), [])
        POSTED.write_text("not json")
        self.assertEqual(self.sync(), ["one"])

    def test_bad_files_are_told_and_the_rest_posted(self):
        (NOCHA / "secret.md").write_text("secret")
        a = make_job("posts-a", 'label = "A"\n', {"data/2026-12-01.md": "one", "job-notes.md": "not a result"}).dir / "data"
        make_job("posts-b", 'label = "B"\n', {"data/2026-12-02.md": "two"})
        (a / "broken.md").symlink_to(a / "gone.md")
        (a / "loop.md").symlink_to(a / "loop.md")
        (a / "out.md").symlink_to(NOCHA / "secret.md")
        (a / "own.md").symlink_to(a.parent / "job-notes.md")
        (a / "bytes.md").write_bytes(b"\xff\xfe")
        (a / "folder.md").mkdir()
        self.assertEqual(sorted(self.sync()), ["one", "two"], self.r.stderr)
        self.assertEqual(self.sync(), [])  # told again each time, the others not sent again
        r = self.r
        self.assertEqual(r.returncode, 1)
        self.assertNotIn("Traceback", r.stderr)
        for name in ("broken", "loop", "out", "own", "bytes", "folder"):
            self.assertIn(f"{name}.md: ", r.stderr)


if __name__ == "__main__":
    unittest.main()
