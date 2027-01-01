"""A model on a server of your own: what a run may ask it, through the run's proxy (lib/local_model.py)."""
import http.server
import json
import socket
import stat
import threading
import time
import unittest
import urllib.error
import urllib.request

import support  # noqa: F401
import ask
import jobs
import local_model
import netproxy
import pi_run


class Server(unittest.TestCase):
    def setUp(self):
        test = self
        self.seen, self.answer, self.wait = [], (200, b'data: {"a": 1}\n\ndata: [DONE]\n\n'), 0

        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                test.seen.append((self.path, self.headers.get("Authorization"), body))
                time.sleep(test.wait)
                self.send_response(test.answer[0])
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                self.wfile.write(test.answer[1])

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.env = jobs.ROOT / ".env"
        self.env.write_text(f"LOCAL_MODEL_URL=http://127.0.0.1:{self.server.server_port}/v1\nLOCAL_MODEL_KEY='s$t'\n")
        self.proxy = netproxy.Proxy(True, service=(), model=local_model.forward)
        self.port = self.proxy.start()

    def tearDown(self):
        self.proxy.close()
        self.server.shutdown()
        self.server.server_close()
        self.env.unlink(missing_ok=True)

    def post(self, url="http://model.nocha.internal/v1/chat/completions", data=b"{}"):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": f"http://127.0.0.1:{self.port}"}))
        with opener.open(url, data, timeout=10) as r:
            return r.read()

    def tunnel(self, request):
        """As pi does it: CONNECT, then plain http inside."""
        with socket.create_connection(("127.0.0.1", self.port), timeout=10) as s:
            s.sendall(b"CONNECT model.nocha.internal:80 HTTP/1.1\r\n\r\n")
            self.assertTrue(s.recv(1024).startswith(b"HTTP/1.1 200"))
            s.sendall(request)
            out = b""
            while data := s.recv(4096):
                out += data
            return out

    def test_a_chat_goes_through_with_the_key_the_run_never_has(self):
        self.assertEqual(self.post(), self.answer[1])
        big = json.dumps({"x": "y" * 200_000}).encode()
        out = self.tunnel(b"POST /v1/chat/completions HTTP/1.1\r\nAuthorization: Bearer none\r\n"
                          b"Content-Length: %d\r\n\r\n%s" % (len(big), big))
        self.assertTrue(out.endswith(self.answer[1]))
        self.assertEqual(self.seen, [("/v1/chat/completions", "Bearer s$t", b) for b in (b"{}", big)])

    def test_nothing_else_does(self):
        for path in ("/api/delete", "/v1/models", "/v1/chat/completions/../../api/delete", "/v1/chat/completions?x"):
            with self.subTest(path), self.assertRaises(urllib.error.HTTPError) as e:
                self.post("http://model.nocha.internal" + path)
            self.assertEqual(e.exception.code, 403)
        self.assertIn(b" 403 ", self.tunnel(b"POST /api/delete HTTP/1.1\r\nContent-Length: 2\r\n\r\n{}"))
        # Nor its address by itself, web or not.
        with self.assertRaises(netproxy.Refused):
            self.proxy.address("127.0.0.1", 80)
        self.assertEqual(self.seen, [])

    def test_a_run_on_another_provider_has_no_such_name(self):
        other = netproxy.Proxy(False)
        with self.assertRaises(netproxy.Refused):
            other.address(netproxy.MODEL_HOST, 80)
        self.assertIsNone(pi_run.Pi("openai/x").server())

    def test_errors_are_told(self):
        self.answer = (404, b'{"error": {"message": "no such model"}}')
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.post()
        self.assertEqual((e.exception.code, e.exception.read()), self.answer)
        self.env.write_text("LOCAL_MODEL_URL=http://127.0.0.1:1/v1\n")
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.post()
        self.assertIn("doesn't answer", e.exception.read().decode())

    def test_a_slow_model_gives_signs_of_life(self):
        before, local_model.KEEP_ALIVE = local_model.KEEP_ALIVE, 0.1
        self.addCleanup(setattr, local_model, "KEEP_ALIVE", before)
        self.wait = 0.5
        out = self.post()
        self.assertTrue(out.startswith(b": still working\n\n") and out.endswith(self.answer[1]))
        self.answer = (500, b'{"error":\n{"message": "out of memory"}}')
        self.assertTrue(self.post().endswith(b'data: {"error": {"message": "out of memory"}}\n\n'))

    def test_a_draft_asks_it_too(self):
        pi = support.TMP / "pi"
        # Confined, as pi may run what a run left in its folder: it can't write here.
        pi.write_text("#!/bin/sh\ncat >/dev/null\n"
                      f"touch {support.NOCHA}/escaped 2>/dev/null\n"
                      "text=$(curl -s -d '{}' http://model.nocha.internal/v1/chat/completions)\n"
                      "printf '%s' \"$text\" | grep -q DONE && echo "
                      "'{\"type\": \"agent_end\", \"messages\": [{\"role\": \"assistant\", \"content\": "
                      "[{\"type\": \"text\", \"text\": \"{\\\"ok\\\": true}\"}]}]}'\n")
        pi.chmod(pi.stat().st_mode | stat.S_IXUSR)
        text = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, text)
        self.addCleanup(setattr, pi_run.Pi, "program", pi_run.Pi.program)
        jobs.SETTINGS.write_text('engine = "pi"\nmodel = "local/tiny:1b"\n' + text)
        pi_run.Pi.program = str(pi)
        self.assertEqual(ask.draft("hi", {}), {"ok": True})
        self.assertFalse((support.NOCHA / "escaped").exists())


class Set(unittest.TestCase):
    def test_what_pi_is_told(self):
        env = jobs.ROOT / ".env"
        self.addCleanup(env.unlink, missing_ok=True)
        self.assertFalse(pi_run.signed_in("local/a:1b"))
        env.write_text("LOCAL_MODEL_URL=http://me:1/v1\nLOCAL_MODEL_CONTEXT=65536\nLOCAL_MODEL_KEY=secret\n")
        self.assertTrue(pi_run.signed_in("local/a:1b"))
        cmd, extra = pi_run.Pi("local/hf.co/a/b:1b").command({"allow": [], "deny": []}, jobs.ROOT)
        self.assertEqual(json.loads(extra["NOCHA_PI_LOCAL"]), {"id": "hf.co/a/b:1b", "context": 65536})
        self.assertIn(str(jobs.CODE / "lib" / "pi-local.ts"), cmd)
        self.assertNotIn("secret", json.dumps([cmd, extra]))
        self.assertNotIn("me:1", json.dumps([cmd, extra]))
        self.assertNotIn("NOCHA_PI_LOCAL", pi_run.Pi("openai/x").command({"allow": [], "deny": []}, jobs.ROOT)[1])


if __name__ == "__main__":
    unittest.main()
