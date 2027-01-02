"""Connectors (lib/connectors.py): a job uses an MCP server without ever having its key, and only as its rules say."""
import json
import os
import shutil
import subprocess
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from support import CODE, NOCHA, NOTES, agents, jobs, make_job, permissions
import access
import connector_auth
import connectors
import dm_actions
import netproxy
import pi_run
import runner

TOML = 'label = "Issues"\nicon = "x"\nschedule = ["07:30"]\n[rules]\nread = ["job"]\nwrite = ["job:data"]\nconnectors = ["git-hub"]\n'
TOOLS = [
    {"name": "list_issues", "description": "Lists issues", "inputSchema": {"type": "object", "properties": {"repo": {"type": "string"}}, "required": ["repo"]},
     "annotations": {"readOnlyHint": True}},
    {"name": "close_issue", "description": "Closes one"},
]


class FakeServer:
    """An MCP server: sessions, a list in two pages, answers as JSON or as a stream."""

    def __init__(self):
        self.seen, self.sessions, self.key, self.stream, self.tools, self.redirect, self.says = [], 0, "s3cret", True, TOOLS, None, ""
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                m = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                fake.seen.append((m["method"], self.headers.get("Authorization")))
                if fake.redirect:
                    return self.send(302, b"", {"Location": fake.redirect})
                if fake.key and self.headers.get("Authorization") != f"Bearer {fake.key}":
                    return self.send(401, b"no", {"WWW-Authenticate": fake.says})
                if m["method"] == "initialize":
                    fake.sessions += 1
                    return self.answer(m, {"protocolVersion": "2025-03-26"}, {"Mcp-Session-Id": str(fake.sessions)})
                if self.headers.get("Mcp-Session-Id") != str(fake.sessions):
                    return self.send(404, b"session over")
                if "id" not in m:
                    return self.send(202, b"")
                if m["method"] == "tools/list":
                    at = int(m["params"].get("cursor", 0))
                    return self.answer(m, {"tools": fake.tools[at:at + 1], **({"nextCursor": str(at + 1)} if at + 1 < len(fake.tools) else {})})
                args = m["params"]["arguments"]
                if args.get("repo") == "bad":
                    return self.answer(m, {"isError": True, "content": [{"type": "text", "text": "no such repo"}]})
                self.answer(m, {"content": [{"type": "text", "text": f"{m['params']['name']} {json.dumps(args)}"}, {"type": "image", "data": "x"}]})

            def answer(self, m, result, headers=None):
                out = json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": result})
                if fake.stream:
                    note = json.dumps({"jsonrpc": "2.0", "method": "notifications/progress", "params": {}})
                    return self.send(200, f"event: message\ndata: {note}\n\nevent: message\ndata: {out}\n\n".encode(), {"Content-Type": "text/event-stream", **(headers or {})})
                self.send(200, out.encode(), {"Content-Type": "application/json", **(headers or {})})

            def send(self, code, body, headers=None):
                self.send_response(code)
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_port}/mcp"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def close(self):
        self.http.shutdown()
        self.http.server_close()


class Base(unittest.TestCase):
    def setUp(self):
        self.server = FakeServer()
        self.addCleanup(self.server.close)
        self.addCleanup(connectors.FILE.unlink, True)
        self.addCleanup(connector_auth.FILE.unlink, True)
        self.addCleanup(jobs.KEYS.unlink, True)
        self.addCleanup(shutil.rmtree, NOCHA / "agents", True)
        docker = mock.patch("connectors.address", side_effect=lambda typed: typed)
        docker.start()
        self.addCleanup(docker.stop)

    def add(self):
        made = connectors.add("Git Hub", self.server.url, "s3cret")
        jobs.KEYS.write_text("CONNECTOR_GIT_HUB_KEY=s3cret\n")
        return made


class Adding(Base):
    def test_what_only_reads_is_ticked_and_the_key_isnt_kept_here(self):
        made = self.add()
        self.assertEqual([(t["name"], t["on"]) for t in made["tools"]], [("list_issues", True), ("close_issue", False)])
        self.assertNotIn("s3cret", connectors.FILE.read_text())
        self.assertEqual(connectors.key_name(made["id"]), "CONNECTOR_GIT_HUB_KEY")
        with self.assertRaisesRegex(connectors.ConnectorError, "already"):
            self.add()

    def test_a_server_that_answers_plain_json(self):
        self.server.stream = False
        self.assertEqual(len(self.add()["tools"]), 2)

    def test_read_again_ticks_nothing_new(self):
        self.add()
        connectors.choose("git-hub", ["close_issue"])
        self.server.tools = [*TOOLS, {"name": "new", "annotations": {"readOnlyHint": True}}]
        self.assertEqual([t["on"] for t in connectors.refresh("git-hub")["tools"]], [False, True, False])

    def test_says_what_went_wrong(self):
        for key, why in (("", "wants a key"), ("other", "refuses the key")):
            with self.assertRaisesRegex(connectors.ConnectorError, why):
                connectors.add("x", self.server.url, key)
        with self.assertRaisesRegex(connectors.ConnectorError, "can’t be reached"):
            connectors.add("x", "http://127.0.0.1:9/", "")
        self.assertEqual(connectors.all_connectors(), [])

    def test_the_key_follows_no_redirect(self):
        other = FakeServer()
        self.addCleanup(other.close)
        self.server.redirect = other.url
        with self.assertRaisesRegex(connectors.ConnectorError, "has moved"):
            self.add()
        self.assertEqual(other.seen, [])

    def test_the_page_tool(self):
        def tool(*args, given=None):
            return subprocess.run([CODE / "bin/connector", *args], input=json.dumps(given), capture_output=True, text=True, timeout=60)

        with mock.patch.dict(os.environ):
            self.add()
            r = tool("choose", "git-hub", given=["close_issue"])
            self.assertEqual(r.returncode, 0, r.stderr)
            shown = json.loads(tool("list").stdout)[0]
            self.assertEqual([t["on"] for t in shown["tools"]], [False, True])
            self.assertTrue(shown["hasKey"])
            self.assertNotIn("s3cret", json.dumps(shown))
            self.assertIn("✗", tool("refresh", "nope").stderr)
            tool("remove", "git-hub")
            self.assertEqual(connectors.all_connectors(), [])


BACK = "https://nocha.example.ts.net/api/connector-signin"


class SigningIn(Base):
    """On the service's own page, with a service that lets Nocha register itself."""

    def setUp(self):
        super().setUp()
        test, self.asked, self.access, self.refresh, self.more = self, [], 0, 0, {}

        class Service(BaseHTTPRequestHandler):
            def do_GET(self):
                at = f"http://127.0.0.1:{test.auth.server_port}"
                if self.path == "/.well-known/oauth-authorization-server":
                    return self.say(200, {"issuer": at, "authorization_endpoint": f"{at}/authorize", "token_endpoint": f"{at}/token",
                                          "registration_endpoint": f"{at}/register", "code_challenge_methods_supported": ["S256"],
                                          "token_endpoint_auth_methods_supported": ["none"], **test.more})
                if self.path.startswith("/resource"):
                    return self.say(200, {"resource": test.server.url, "authorization_servers": [at], "scopes_supported": ["read"]})
                self.say(404, {})

            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"])).decode()
                if self.path == "/register":
                    test.asked.append(("register", json.loads(body)))
                    return self.say(201, {"client_id": "me", "token_endpoint_auth_method": "none"})
                f = dict(urllib.parse.parse_qsl(body))
                test.asked.append((f.get("grant_type", self.path), f))
                if f.get("refresh_token", f"r{test.refresh}") != f"r{test.refresh}" or f.get("code", "good") != "good":
                    return self.say(400, {"error": "invalid_grant"})
                test.access, test.refresh = test.access + 1, test.refresh + 1
                test.server.key = f"a{test.access}"
                self.say(200, {"access_token": f"a{test.access}", "refresh_token": f"r{test.refresh}", "token_type": "Bearer"})

            def say(self, code, out):
                self.send_response(code)
                self.end_headers()
                self.wfile.write(json.dumps(out).encode())

            def log_message(self, *a):
                pass

        self.auth = ThreadingHTTPServer(("127.0.0.1", 0), Service)
        threading.Thread(target=self.auth.serve_forever, daemon=True).start()
        self.addCleanup(self.auth.server_close)
        self.addCleanup(self.auth.shutdown)
        self.server.says = f'Bearer resource_metadata="http://127.0.0.1:{self.auth.server_port}/resource"'

    def page(self, cid=""):
        made, page = connectors.connect("Git Hub", self.server.url, BACK, cid)
        self.assertIsNone(made)
        return dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(page).query))

    def sign_in(self):
        return connectors.finish(self.page()["state"], "good")

    def test_makes_the_connector(self):
        q = self.page()
        self.assertEqual((q["redirect_uri"], q["scope"], q["resource"], q["code_challenge_method"]), (BACK, "read", self.server.url, "S256"))
        self.assertEqual(connectors.all_connectors(), [])
        made = connectors.finish(q["state"], "good")
        self.assertEqual([t["on"] for t in made["tools"]], [True, False])
        self.assertNotIn("a1", connectors.FILE.read_text())
        self.assertEqual(connector_auth.FILE.stat().st_mode & 0o777, 0o600)
        self.assertEqual(dict(self.asked)["authorization_code"]["resource"], self.server.url)
        with self.assertRaisesRegex(connectors.ConnectorError, "used already"):
            connectors.finish(q["state"], "good")

    def test_what_doesnt_finish(self):
        for given, why in (({"error": "access_denied"}, "didn’t allow"), ({"code": "bad"}, "invalid_grant"),
                           ({"code": "good", "iss": "https://evil.example"}, "another service")):
            with self.assertRaisesRegex(connectors.ConnectorError, why):
                connectors.finish(self.page()["state"], **given)
        q = self.page()
        with mock.patch("connector_auth.time.time", return_value=time.time() + 3600), self.assertRaisesRegex(connectors.ConnectorError, "is over"):
            connectors.finish(q["state"], "good")
        with self.assertRaisesRegex(connectors.ConnectorError, "is over"):
            connectors.finish("made up", "good")
        self.assertEqual(connectors.all_connectors(), [])

    def test_a_service_it_cant_sign_in_to(self):
        for more, why in (({"registration_endpoint": None}, "only lets apps it knows"), ({"code_challenge_methods_supported": ["plain"]}, "PKCE"),
                          ({"authorization_endpoint": "javascript:alert(1)"}, "isn’t safe"), ({"token_endpoint": "http://10.0.0.1/x"}, "isn’t safe"),
                          ({"issuer": "https://evil.example"}, "wants a key")):
            self.more = more
            with self.assertRaisesRegex(connectors.ConnectorError, why):
                self.page()

    def test_renewed_in_a_run_and_once_for_all(self):
        self.sign_in()
        one, two = connectors.Connectors(["git-hub"]), connectors.Connectors(["git-hub"])
        self.server.key = "over"
        asked = {"tool": "git-hub__list_issues", "args": {"repo": "a"}}
        self.assertIn("list_issues", one(asked)["text"])
        self.assertIn("list_issues", two(asked)["text"])  # with the one that's just been renewed
        self.assertEqual([k for k, _ in self.asked].count("refresh_token"), 1)

    def test_over_until_signed_in_again(self):
        self.sign_in()
        connectors.choose("git-hub", ["close_issue"])
        self.server.key, self.refresh = "over", 99
        with self.assertRaisesRegex(connectors.ConnectorError, "sign in again"):
            connectors.Connectors(["git-hub"])({"tool": "git-hub__close_issue", "args": {}})
        self.assertTrue(connector_auth.signin("git-hub", self.server.url)["lost"])
        again = connectors.finish(self.page("git-hub")["state"], "good")
        self.assertEqual([t["on"] for t in again["tools"]], [False, True])
        self.assertNotIn("lost", connector_auth.signin("git-hub", self.server.url))

    def test_only_for_its_address_and_gone_with_it(self):
        self.more = {"revocation_endpoint": f"http://127.0.0.1:{self.auth.server_port}/revoke"}
        self.sign_in()
        self.assertIsNone(connector_auth.signin("git-hub", "https://other.example/"))
        connectors.remove("git-hub")
        self.assertIsNone(connector_auth.signin("git-hub", self.server.url))
        self.assertEqual(self.asked[-1][0], "/revoke")

    def test_one_that_wants_no_key_is_just_added(self):
        self.server.key = ""
        made, page = connectors.connect("Git Hub", self.server.url, BACK)
        self.assertEqual((made["id"], page, self.asked), ("git-hub", None, []))


class Address(unittest.TestCase):
    def test_address(self):
        self.assertEqual(connectors.address("http://localhost:8080/mcp", docker=True), "http://host.docker.internal:8080/mcp")
        self.assertEqual(connectors.address(" https://a.example/mcp ", docker=True), "https://a.example/mcp")
        for bad in ("ftp://x", "x", "https://u:p@x/", "https://x/ y"):
            with self.assertRaises(connectors.ConnectorError):
                connectors.address(bad)


class InARun(Base):
    def ask(self, proxy, asked):
        self.addCleanup(proxy.close)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": f"http://127.0.0.1:{proxy.start()}"}))
        with opener.open(f"http://{netproxy.CONNECTORS_HOST}/", json.dumps(asked).encode(), timeout=10) as r:
            return json.load(r)

    def test_through_the_proxy_without_the_web(self):
        self.add()
        ask = lambda asked: self.ask(netproxy.Proxy(False, connectors=connectors.Connectors(["git-hub"])), asked)  # noqa: E731
        self.assertEqual([t["name"] for t in ask({"list": True})["tools"]], ["git-hub__list_issues"])
        self.assertEqual(ask({"tool": "git-hub__list_issues", "args": {"repo": "a"}})["text"], 'list_issues {"repo": "a"}\n[image, left out]')
        self.assertEqual(ask({"tool": "git-hub__list_issues", "args": {"repo": "bad"}}), {"error": "no such repo"})
        calls = len(self.server.seen)
        for name in ("git-hub__close_issue", "close_issue", None):  # not ticked, or not a name of the run's
            self.assertIn("no such tool", ask({"tool": name, "args": {}})["error"])
        self.assertEqual(len(self.server.seen), calls)

    def test_a_run_without_connectors_has_none(self):
        self.add()
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.ask(netproxy.Proxy(False), {"list": True})
        self.assertEqual(e.exception.code, 403)
        self.assertEqual(connectors.Connectors(["other"])({"list": True}), {"tools": []})

    def test_a_session_that_ends_is_begun_again(self):
        self.add()
        run = connectors.Connectors(["git-hub"])
        asked = {"tool": "git-hub__list_issues", "args": {"repo": "a"}}
        run(asked)
        self.server.sessions += 1
        self.assertIn("list_issues", run(asked)["text"])

    def test_at_most_so_many_calls(self):
        self.add()
        run = connectors.Connectors(["git-hub"])
        run.left = 1
        asked = {"tool": "git-hub__list_issues", "args": {"repo": "a"}}
        run(asked)
        with self.assertRaisesRegex(connectors.ConnectorError, "has made its"):
            run(asked)

    def test_pi_gets_the_ticked_tools_and_no_key(self):
        self.add()
        job = make_job("issues", TOML, {"prompt.md": "x"})
        rules = runner.run_rules(job.dir)
        cmd, env = pi_run.Pi("openai/x").command(rules, job.dir)
        self.assertEqual(cmd[cmd.index("--tools") + 1].split(",")[-1], "git-hub__list_issues")
        self.assertEqual(json.loads(env["NOCHA_PI_RULES"])["connectors"], ["git-hub"])
        self.assertNotIn("s3cret", json.dumps([cmd, env]))
        with mock.patch.dict(os.environ, CONNECTOR_GIT_HUB_KEY="s3cret"):
            self.assertNotIn("CONNECTOR_GIT_HUB_KEY", runner.run_env())
        self.assertEqual(pi_run.Pi.steps({"type": "tool_execution_start", "toolName": "git-hub__list_issues"}), ["🔌 git-hub: list issues"])


class Rules(Base):
    def test_within_its_agents_limits(self):
        rules = permissions.Rules(connectors=["git-hub"])
        self.assertEqual(permissions.beyond(rules, permissions.Rules()), ["the connector git-hub"])
        wide = permissions.widened(permissions.Rules(), rules)
        self.assertEqual((wide.connectors, permissions.beyond(rules, wide)), (["git-hub"], []))
        self.assertIn('connectors = ["git-hub"]', permissions.limits_toml(wide))
        with self.assertRaises(jobs.JobError):
            make_job("issues", TOML, fit=False)
        for bad in ('"a)"', "3"):
            with self.assertRaises(jobs.JobError):
                jobs.from_manifest(jobs.JOBS / "x", TOML.replace('"git-hub"', bad))

    def test_its_as_open_as_the_web(self):
        both = permissions.Rules(connectors=["git-hub"], read=["notes"])
        self.assertIn("the connector git-hub together with all your notes", permissions.risk(both))
        self.assertEqual(permissions.risk(permissions.Rules(connectors=["git-hub"])), "")
        job = make_job("issues", TOML, {"prompt.md": "x"})
        may = access.thread(job)
        self.assertFalse(may.all_notes or may.web)
        self.assertTrue(may.hides)
        self.assertNotIn(NOTES, [p.resolve() for p in may.read])
        plain = make_job("plain", TOML.replace('connectors = ["git-hub"]\n', ""), {"prompt.md": "x"})
        self.assertTrue(access.thread(plain).all_notes)

    def test_asked_for_in_the_dm(self):
        new = {"do": "new-job", "label": "Open issues", "schedule": ["07:00"], "prompt": "List them.", "access": {"connectors": ["git-hub"]}}
        self.assertIn("no connector git-hub", "\n".join(dm_actions.do_actions([new], 7)))
        self.assertIn("none is set up", dm_actions.actions_text())
        self.add()
        self.assertIn("`git-hub` (Git Hub): list_issues", dm_actions.actions_text())
        said = "\n".join(dm_actions.do_actions([new], 7))
        self.assertIn("New job", said)
        self.assertEqual(jobs.load("open-issues").rules.connectors, ["git-hub"])
        self.assertIn("git-hub", agents.limits(agents.load_agent("nocha")).connectors)


if __name__ == "__main__":
    unittest.main()
