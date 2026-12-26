"""lib/websearch.py and the proxy's SEARCH_HOST: a pi run searches without ever having the key."""
import json
import os
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

import support  # noqa: F401  (a data folder of the tests' own)
import jobs
import netproxy
import websearch


class Service(unittest.TestCase):
    """Against a stand-in for Exa."""

    def setUp(self):
        self.seen, self.reply = [], (200, {"result": {"content": [{"type": "text", "text": "Title: A page"}]}})
        test = self

        class Exa(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                test.seen.append((self.headers.get("x-api-key"), body["params"]["arguments"]["query"]))
                code, out = test.reply
                self.send_response(code)
                self.end_headers()
                self.wfile.write(f"event: message\ndata: {json.dumps(out)}\n\n".encode())

            def log_message(self, *a):
                pass

        self.exa = HTTPServer(("127.0.0.1", 0), Exa)
        threading.Thread(target=self.exa.serve_forever, daemon=True).start()
        os.environ["NOCHA_SEARCH_URL"] = f"http://127.0.0.1:{self.exa.server_port}/"
        self.env = jobs.ROOT / ".env"
        self.env.unlink(missing_ok=True)

    def tearDown(self):
        os.environ.pop("NOCHA_SEARCH_URL")
        self.env.unlink(missing_ok=True)
        self.exa.shutdown()
        self.exa.server_close()

    def fails(self, why):
        with self.assertRaises(websearch.SearchError) as e:
            websearch.search("x")
        self.assertIn(why, str(e.exception))

    def test_with_and_without_a_key(self):
        self.assertEqual(websearch.search("one"), "Title: A page")
        self.env.write_text("OTHER=1\nEXA_API_KEY='a$b'\n")
        websearch.search("two")
        self.assertEqual(self.seen, [(None, "one"), ("a$b", "two")])

    def test_says_what_went_wrong(self):
        self.reply = (429, {})
        self.fails("a free Exa key")
        self.reply = (200, {"result": {"content": [{"type": "text", "text": "Invalid API key"}], "isError": True}})
        self.fails("Invalid API key")
        self.reply = (200, {"error": {"message": "bad"}})
        self.fails("bad")
        self.reply = (200, [])
        self.fails("can't be reached")

    def test_through_the_proxy(self):
        self.env.write_text("EXA_API_KEY=secret\n")
        self.assertEqual(self.ask(netproxy.Proxy(True, search=websearch.Searches()), "a\n b"), {"text": "Title: A page"})
        self.assertEqual(self.seen, [("secret", "a b")])
        # A job without the web, or a run whose provider searches itself: the name is nobody's.
        for proxy in (netproxy.Proxy(False, search=websearch.Searches()), netproxy.Proxy(True)):
            with self.assertRaises(urllib.error.HTTPError) as e:
                self.ask(proxy, "a")
            self.assertEqual(e.exception.code, 403)
        self.assertEqual(len(self.seen), 1)

    def test_at_most_so_many_a_run(self):
        s = websearch.Searches(lambda q: q)
        for _ in range(websearch.MAX_SEARCHES):
            s("x")
        with self.assertRaises(websearch.SearchError):
            s("x")

    def ask(self, proxy, query):
        self.addCleanup(proxy.close)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": f"http://127.0.0.1:{proxy.start()}"}))
        with opener.open(f"http://{netproxy.SEARCH_HOST}/", json.dumps({"query": query}).encode(), timeout=10) as r:
            return json.load(r)


if __name__ == "__main__":
    unittest.main()
