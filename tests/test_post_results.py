"""bin/post-results --all: one file that can't be posted never holds up the others, nor is a link out of
the job's data/ followed."""
import http.server
import json
import os
import subprocess
import threading
import unittest

from support import CODE, NOCHA, make_job


class FakeNocha(http.server.BaseHTTPRequestHandler):
    seen = []

    def do_POST(self):
        FakeNocha.seen.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"id": 1}')

    def log_message(self, *a):
        pass


class All(unittest.TestCase):
    def test_bad_files_are_told_and_the_rest_posted(self):
        server = http.server.HTTPServer(("127.0.0.1", 0), FakeNocha)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        FakeNocha.seen = []
        (NOCHA / "secret.md").write_text("secret")
        a = make_job("posts-a", 'label = "A"\n', {"data/2026-12-01.md": "one", "job-notes.md": "not a result"}).dir / "data"
        make_job("posts-b", 'label = "B"\n', {"data/2026-12-02.md": "two"})
        (a / "broken.md").symlink_to(a / "gone.md")
        (a / "loop.md").symlink_to(a / "loop.md")
        (a / "out.md").symlink_to(NOCHA / "secret.md")
        (a / "own.md").symlink_to(a.parent / "job-notes.md")
        (a / "bytes.md").write_bytes(b"\xff\xfe")
        (a / "folder.md").mkdir()
        r = subprocess.run([str(CODE / "bin" / "post-results"), "--all"], capture_output=True, text=True,
                           env={**os.environ, "NOCHA_URL": f"http://127.0.0.1:{server.server_port}"})
        self.assertEqual(sorted(m["body"] for m in FakeNocha.seen if m["channel"].startswith("posts-")), ["one", "two"], r.stderr)
        self.assertEqual(r.returncode, 1)
        self.assertNotIn("Traceback", r.stderr)
        for name in ("broken", "loop", "out", "own", "bytes", "folder"):
            self.assertIn(f"{name}.md: ", r.stderr)


if __name__ == "__main__":
    unittest.main()
