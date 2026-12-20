"""lib/nocha_client.py: writer sessions (who changed a note, for Nocha) never get in the work's way."""
import http.server
import json
import threading
import unittest
from unittest import mock

from support import NOTES, nocha_client


class FakeNocha(http.server.BaseHTTPRequestHandler):
    seen = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeNocha.seen.append((self.path, body))
        out = json.dumps({"id": 7} if "start" in body else {"ok": True}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


class WriterSession(unittest.TestCase):
    def test_opens_and_closes_around_the_work(self):
        server = http.server.HTTPServer(("127.0.0.1", 0), FakeNocha)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        FakeNocha.seen = []
        try:
            with mock.patch.object(nocha_client, "NOCHA", f"http://127.0.0.1:{server.server_port}"):
                with nocha_client.writer_session("daily-review", "after", [NOTES / "Daily"]) as s:
                    self.assertEqual(s.id, 7)
                    self.assertEqual(len(FakeNocha.seen), 1)
        finally:
            server.shutdown()
            server.server_close()
        self.assertEqual(FakeNocha.seen, [
            ("/api/writers", {"start": {"author": "daily-review", "via": "after", "places": [str(NOTES / "Daily")]}}),
            ("/api/writers", {"end": 7}),
        ])

    def test_with_the_nocha_down_the_work_still_runs(self):
        ran = False
        with nocha_client.writer_session("check-in", "run", [NOTES]) as s:  # NOCHA_URL: nothing listens
            ran = True
        self.assertTrue(ran)
        self.assertIsNone(s.id)

    def test_no_places_no_session(self):
        with mock.patch.object(nocha_client.writer_session, "_send") as send:
            with nocha_client.writer_session("football", "run", []):
                pass
        send.assert_not_called()

    def test_an_error_in_the_work_still_closes_it(self):
        with mock.patch.object(nocha_client.writer_session, "_send", return_value={"id": 3}) as send:
            with self.assertRaises(ValueError), nocha_client.writer_session("x", "run", [NOTES]):
                raise ValueError("boom")
        self.assertEqual(send.call_args_list[-1].args, ({"end": 3},))


if __name__ == "__main__":
    unittest.main()
