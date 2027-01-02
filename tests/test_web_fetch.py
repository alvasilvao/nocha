"""web_fetch and the helpers of lib/pi-rules.ts, and lib/page-text.mjs, which reads the pages."""
import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import support  # noqa: F401  (a data folder of the tests' own)
import jobs

WORDS = "The quick brown fox jumps over the lazy dog, and then it does so once more. "
STORY = (f"<html><head><title>A  story</title></head><body><nav><a href='/menu'>Menu</a></nav><article><h1>A story</h1>"
         f"<p>Caf&eacute; &amp; tea. {WORDS * 6}<a href='/next'>next one</a></p><p>{WORDS * 12}</p></article>"
         "<script>tracking()</script><footer>Imprint</footer></body></html>")
FRONT = ("<html><head><title>News</title></head><body><nav>Menu</nav>"
         + "".join(f"<div><a href='/s/{i}'>Headline number {i}</a></div>" for i in range(40)) + "</body></html>")
TABLE = "<table><tr><th>City</th><th>People</th></tr><tr><td>Oslo</td><td>700 000</td></tr></table>"


def node_runs_ts():
    return shutil.which("node") and subprocess.run(
        ["node", "--experimental-strip-types", "-e", ""], capture_output=True).returncode == 0


@unittest.skipUnless(node_runs_ts() and (jobs.CODE / "web/node_modules/linkedom").exists(), "Node 22.6 and web's packages")
class Tools(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """The extension in a folder of its own, with what it takes of pi stood in for."""
        cls.pages, cls.seen = {}, []

        class Site(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/moved":
                    self.send_response(302)
                    self.send_header("Location", "/in/story")
                    return self.end_headers()
                kind, body = cls.pages.get(self.path, (None, None))
                self.send_response(200 if body is not None else 404)
                if kind:
                    self.send_header("Content-Type", kind)
                self.end_headers()
                self.wfile.write(body or b"")

            def log_message(self, *a):
                pass

        cls.site = ThreadingHTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=cls.site.serve_forever, daemon=True).start()
        cls.at = f"http://127.0.0.1:{cls.site.server_port}"
        cls.tmp = tempfile.TemporaryDirectory()
        cls.d = d = pathlib.Path(cls.tmp.name).resolve()
        for name, js in (("typebox", "const same = (x) => x; export const Type = { Object: same, String: same, Number: same, Boolean: same, Optional: same }"),
                         ("@earendil-works/pi-coding-agent", "export const createBashTool = () => ({})")):
            (d / "lib/node_modules" / name).mkdir(parents=True)
            (d / "lib/node_modules" / name / "package.json").write_text('{"type": "module", "main": "index.js"}')
            (d / "lib/node_modules" / name / "index.js").write_text(js)
        for f in ("pi-rules.ts", "pi-words.ts", "page-text.mjs"):
            shutil.copy(jobs.CODE / "lib" / f, d / "lib")
        (d / "web").symlink_to(jobs.CODE / "web")

    @classmethod
    def tearDownClass(cls):
        cls.site.shutdown()
        cls.site.server_close()
        cls.tmp.cleanup()

    def call(self, tool, params, child=()):
        """(the text or the error, the updates on the way)"""
        script = f"""
            const tools = {{}}, updates = [];
            (await import({json.dumps(str(self.d / "lib/pi-rules.ts"))})).default({{ on() {{}}, registerTool: (t) => (tools[t.name] = t) }});
            let said;
            try {{ said = (await tools[{json.dumps(tool)}].execute("1", {json.dumps(params)}, undefined, (u) => updates.push(u.details))).content[0].text }}
            catch (e) {{ said = "Error: " + e.message }}
            console.log(JSON.stringify([said, updates]));"""
        env = {k: v for k, v in os.environ.items() if not k.lower().endswith("_proxy")}
        r = subprocess.run(["node", "--experimental-strip-types", "--input-type=module", "-e", script], capture_output=True, text=True,
                           env={**env, "NOCHA_PI_RULES": json.dumps({"child": list(child), "noRead": []})}, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def fetch(self, body, kind="text/html; charset=utf-8", path="/in/story", ask=None, **params):
        self.pages[path] = (kind, body if isinstance(body, bytes) else body.encode())
        return self.call("web_fetch", {"url": self.at + (ask or path), **params})[0]

    def test_an_article(self):
        got = self.fetch(STORY)
        self.assertTrue(got.startswith("Title: A story\n"), got[:80])
        self.assertIn("Café & tea.", got)
        self.assertIn(f"[next one]({self.at}/next)", got)
        for left_out in ("Menu", "Imprint", "tracking"):
            self.assertNotIn(left_out, got)
        whole = self.fetch(STORY, whole=True)
        self.assertIn(f"[Menu]({self.at}/menu)", whole)
        self.assertIn("Imprint", whole)
        self.assertNotIn("tracking", whole)

    def test_links_are_from_where_it_ended_up(self):
        self.assertIn(f"{self.at}/in/b", self.fetch("<p><a href='b'>b</a></p>", ask="/moved"))

    def test_a_front_page_keeps_every_link(self):
        got = self.fetch(FRONT)
        self.assertEqual(got.count("](http"), 40)
        self.assertNotIn("Menu", got)

    def test_an_article_that_isnt_most_of_the_page(self):
        talk = "".join(f"<div class='comment'><span>Someone {i}</span><div>I say {i}: {WORDS * 3}</div></div>" for i in range(40))
        self.assertIn("I say 39", self.fetch(STORY.replace("</article>", f"</article><section>{talk}</section>")))

    def test_a_table_is_a_line_a_row(self):
        got = self.fetch(TABLE)
        self.assertIn("| City | People |\n| Oslo | 700 000 |", got)

    def test_a_long_page_comes_in_parts(self):
        text = "".join(f"{i:09}\n" for i in range(12_000))
        first = self.fetch(text, "text/plain")
        self.assertTrue(first.startswith(text[:50_000] + "\n\n[Cut here: characters 0 to 50000 of 120000."), first[-200:])
        self.assertIn("from: 50000", first)
        self.assertEqual(self.fetch(text, "text/plain", **{"from": 100_000}), text[100_000:])
        self.assertEqual(self.fetch(text, "text/plain", **{"from": 999_999}), "Nothing to read there.")

    def test_other_text_is_left_as_it_is(self):
        self.assertEqual(self.fetch('{"a": "<b>"}', "application/json"), '{"a": "<b>"}')
        self.assertIn("Hi you", self.fetch("<!doctype html><p>Hi <b>you</b>", None).replace("**", ""))

    def test_what_isnt_text_is_said(self):
        self.assertIn("It's application/pdf", self.fetch(b"%PDF-1.7", "application/pdf"))
        self.assertIn("only web pages and text", self.fetch(b"a\0b", None))
        self.assertIn("404", self.call("web_fetch", {"url": self.at + "/none"})[0])

    def test_charsets(self):
        self.assertIn("señor", self.fetch("<p>señor</p>".encode("latin-1"), "text/html; charset=ISO-8859-1"))
        self.assertIn("señor", self.fetch("<head><meta charset='latin1'></head><p>señor</p>".encode("latin-1"), "text/html"))
        self.assertIn("plain", self.fetch("<p>plain</p>", "text/html; charset=nonsense"))

    def test_a_page_that_cant_be_read_is_still_text(self):
        reader = self.d / "lib/page-text.mjs"
        kept = reader.read_text()
        self.addCleanup(reader.write_text, kept)
        reader.write_text("process.exit(1)")
        self.assertIn("Headline number 3 ", self.fetch(FRONT))

    def test_a_page_made_to_be_slow_is_given_up_on(self):
        rules = self.d / "lib/pi-rules.ts"
        kept = rules.read_text()
        self.addCleanup(rules.write_text, kept)
        rules.write_text(kept.replace("PARSE_MS = 10_000", "PARSE_MS = 1500"))
        start = time.monotonic()
        self.assertIn("deep down", self.fetch("<div><b>" * 20_000 + "deep down"))
        self.assertLess(time.monotonic() - start, 10)

    def test_a_helper_says_what_it_used_as_it_goes(self):
        used = {"input": 3, "cost": {"total": 0.01}}
        said = {"role": "assistant", "model": "gpt", "usage": used, "content": [{"type": "text", "text": "é done"}]}
        events = [{"type": "message_end", "message": {"role": "user"}}, {"type": "message_end", "message": said}]
        end = {"type": "agent_end", "messages": [said]}
        lines = lambda evs: "".join(json.dumps(e, separators=(",", ":")) + "\n" for e in evs)  # noqa: E731
        helper = self.d / "helper"
        for body, code, want in ((lines([*events, end]), 0, "é done"), (lines(events), 1, "Error: ")):
            with self.subTest(code):
                helper.write_text(f"#!/bin/sh\ncat >/dev/null\ncat <<'E'\n{body}E\nexit {code}\n")
                helper.chmod(0o755)
                text, updates = self.call("agent", {"description": "x", "prompt": "y"}, [str(helper)])
                self.assertTrue(text.startswith(want), text)
                self.assertEqual(updates, [{"helper": {"model": "gpt", "usage": used}}])


if __name__ == "__main__":
    unittest.main()
