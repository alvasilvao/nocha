"""bin/page: a page's text with its links, only some lines, or its links alone (a local server)."""
import http.server
import os
import subprocess
import threading
import unittest

from support import CODE

HTML = b"""<html><head><title>t</title><style>p{}</style><script>var secret=1</script></head><body>
<h1>Calendar</h1>
<div class="row"><div>Sun</div><div>13</div><div>Dec</div><a href="/race/glasgow/">World Cup Glasgow</a></div>
<div class="row"><div>Sat</div><div>19</div><div>Dec</div><a href="https://example.org/namur">Namur</a></div>
<p>Results &amp; more</p></body></html>"""


class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(HTML)

            def log_message(self, *a):
                pass
        cls.server = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/cal"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def page(self, *args):
        env = {k: v for k, v in os.environ.items() if "proxy" not in k.lower()}
        r = subprocess.run([str(CODE / "bin/page"), self.url, *args], capture_output=True, text=True, env=env)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_text_with_links_and_dates_whole_without_scripts(self):
        out = self.page()
        self.assertIn("Sun 13 Dec", out)
        self.assertIn(f"[World Cup Glasgow](http://127.0.0.1:{self.server.server_port}/race/glasgow/)", out)
        self.assertIn("Results & more", out)
        self.assertNotIn("secret", out)

    def test_find_gives_the_lines_with_a_word_and_around_them(self):
        out = self.page("--find", "namur")
        self.assertIn("Sat 19 Dec", out)
        self.assertIn("(https://example.org/namur)", out)
        self.assertNotIn("Glasgow", out)

    def test_a_page_that_doesnt_close_its_head(self):
        global HTML
        was = HTML
        self.addCleanup(lambda: globals().__setitem__("HTML", was))
        for page in (HTML.replace(b"</head>", b""), HTML.replace(b"</head><body>", b""), HTML.replace(b"<head>", b"").replace(b"</head>", b"")):
            HTML = page
            out = self.page()
            self.assertIn("Sun 13 Dec", out)
            self.assertNotIn("secret", out)

    def test_links_alone(self):
        self.assertIn("Namur\thttps://example.org/namur", self.page("--links"))
