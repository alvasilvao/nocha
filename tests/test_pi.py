import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

import support  # noqa: F401  (a data folder of the tests' own)
import jobs
import runner
import landlock
import pi_run

HEAD = 'engine = "pi"\nmodel = "openai-codex/some-model"\n'


def job(text):
    return jobs.from_manifest(jobs.JOBS / "p", text)


class Manifest(unittest.TestCase):
    def test_unconfigured_jobs_still_load(self):
        self.assertEqual(job("").model, "")
        self.assertEqual(job('engine = "pi"').model, "")
        self.use("claude", "opus")
        self.assertEqual(job("").model, "")

    def test_pi(self):
        j = job(HEAD)
        self.assertEqual(j.model, "openai-codex/some-model")
        self.assertEqual(pi_run.Pi(j.model).hosts(), ("chatgpt.com", "auth.openai.com"))

    def test_every_provider_has_hosts_a_sign_in_and_a_name(self):
        login = (jobs.CODE / "bin" / "pi-login").read_text()
        page = (jobs.CODE / "web" / "src" / "components" / "AiSettings.tsx").read_text()
        self.assertEqual(set(pi_run.HOSTS), set(jobs.PI_PROVIDERS))
        for p in jobs.PI_PROVIDERS:
            with self.subTest(p):
                if p != "local":  # an address, not a sign-in (web/src/server/local-model.server.ts)
                    self.assertRegex(login, rf'(?m)^(const PROVIDERS = .*"{p}"|  "?{p}"?: "https)')
                self.assertRegex(page, rf"(?m)^  '?{p}'?: \['")

    def test_claude_takes_a_key_and_not_a_subscription(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(pi_run.Pi, "folder", lambda _: pathlib.Path(d)):
            for kind, ok in (("api_key", True), ("oauth", False)):
                (pathlib.Path(d) / "auth.json").write_text(json.dumps({"anthropic": {"type": kind}, "xai": {"type": kind}}))
                self.assertEqual(pi_run.signed_in("anthropic/x"), ok)
                self.assertTrue(pi_run.signed_in("xai/x"))

    def use(self, engine, model=""):
        """What Settings → AI says."""
        before = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, before)
        text = jobs.with_key(before, "engine", json.dumps(engine))
        jobs.SETTINGS.write_text(jobs.with_key(text, "model", json.dumps(model) if model else None))

    def test_the_job_over_its_agent_over_the_default(self):
        self.use("pi", "openai/default")
        self.assertEqual(jobs.runs_on("", (), ("openai/agent",)), "openai/agent")
        self.assertEqual(jobs.runs_on("", ("openai/job",), ("openai/agent",)), "openai/job")
        self.assertEqual(job("").model, "openai/default")
        self.assertEqual(job('model = "opus"').model, "")
        self.assertEqual(job('model = ["opus", "openai/x"]').model, "openai/x")
        self.assertEqual(job('model = "openrouter/x"').model, "openai/default")
        self.assertEqual(job('engine = "claude"').model, "")

    def test_a_model_of_your_own_server_never_gives_way_by_itself(self):
        for engine, default in (("claude", ""), ("pi", "openai/x")):
            self.use(engine, default)
            with self.subTest(engine):
                self.assertEqual(jobs.runs_on("", ("local/q",), ("opus", "openai/y")), "local/q")
                self.assertEqual(jobs.runs_on("", (), ("local/q",)), "local/q")
        self.assertEqual(jobs.runs_on("", ("local/q", "openai/y"), ()), "openai/y")  # chosen for it too

    def test_a_job_that_says_its_engine_keeps_to_it(self):
        for engine, default in (("claude", "opus"), ("pi", "openrouter/d")):
            self.use(engine, default)
            with self.subTest(engine):
                self.assertEqual(jobs.runs_on("pi", ("openai/x",), ()), "openai/x")
                self.assertEqual(jobs.runs_on("claude", ("haiku",), ("local/q",)), "")
        self.assertEqual(jobs.runs_on("claude", (), ("local/q",)), "")

    def test_refused(self):
        for text in ('engine = "other"', 'model = "Not A Model"', 'engine = "pi"\nmodel = "mistral/x"', 'engine = ""', 'model = 3',
                     'model = ["opus", "Not A Model"]'):
            with self.subTest(text), self.assertRaises(jobs.JobError):
                job(text)


def grants(allow, deny=()):
    return {"allow": allow, "deny": list(deny)}


class Run(unittest.TestCase):
    def test_resolved_rules(self):
        r = pi_run.rules(grants(["Read(./**)", "Edit(./**)", "Edit(//data/x.md)", "Bash(/b/note:*)", "WebSearch"],
                              ["Edit(./Jobs/**)", "Read(./Private/**)"]), "/v")
        self.assertEqual(r["write"], ["/v/**", "/data/x.md"])
        self.assertEqual((r["noWrite"], r["noRead"]), (["/v/Jobs/**"], ["/v/Private/**"]))
        self.assertEqual(r["commands"], [{"words": ["/b/note"], "more": True}])
        self.assertEqual((r["search"], r["web"]), (True, False))

    def test_command(self):
        cwd = jobs.ROOT / "pi-cwd"
        cwd.mkdir(parents=True, exist_ok=True)
        (cwd / "AGENTS.md").write_text("the vault's rules")
        sid = "00000000-0000-0000-0000-000000000001"
        cmd, _ = pi_run.Pi("openai/x").command(grants([]), cwd, system="more", resume=sid)
        self.assertEqual(cmd[cmd.index("--append-system-prompt") + 1], "the vault's rules\n\nmore")
        self.assertEqual(cmd[cmd.index("--session") + 1], sid)
        self.assertEqual(cmd[cmd.index("--tools") + 1], "read,grep,find,ls")

    def test_helpers_get_the_same_tools_without_recursion_or_session(self):
        pi = pi_run.Pi("openai/x")
        cmd, env = pi.command(grants(["Agent", "Edit(./**)", "Bash(note:*)"], ["Read(./private/**)"]),
                              jobs.ROOT, system="--resume", resume="parent")
        config = json.loads(env["NOCHA_PI_RULES"])
        child = config["child"]
        self.assertEqual(config["noRead"], [f"{jobs.ROOT}/private/**"])
        self.assertIn("--no-session", child)
        self.assertNotIn("--session", child)
        self.assertEqual(cmd[cmd.index("--session") + 1:], ["parent"])
        self.assertEqual(cmd[cmd.index("--tools") + 1], child[child.index("--tools") + 1] + ",agent")
        self.assertNotIn("--settings", cmd)

    @unittest.skipUnless(landlock.abi() >= 1, "needs Landlock")
    def test_confined_pi_run(self):
        folder = jobs.ROOT / "pi-run"
        folder.mkdir(exist_ok=True)
        fake = folder / "pi"
        fake.write_text("""#!/bin/sh
set -eu
test "$(cat)" = "private prompt"
case "$*" in *"private prompt"*|*--settings*) exit 1 ;; esac
test -n "$NOCHA_PI_RULES"
if touch forbidden 2>/dev/null; then exit 1; fi
echo '{"type":"session","id":"abc"}'
echo '{"type":"tool_execution_start","toolName":"read","args":{"path":"check.md"}}'
echo '{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"done"}]}]}'
""")
        fake.chmod(0o755)
        pi = pi_run.Pi("openai/x")
        pi.program = str(fake)
        steps = []
        with mock.patch("netproxy.Proxy") as proxy:
            proxy.return_value.start.return_value = 45678
            proxy.return_value.env.return_value = {}
            proxy.return_value.refused = []
            result = runner.run("private prompt", folder, folder / "pi-test.jsonl",
                                    rules=grants([]), confine=[], web=False, pi=pi, on_step=steps.append)
            self.assertEqual(proxy.call_args.kwargs["service"], pi.hosts())
        self.assertEqual(result, ("abc", True, "done"))
        self.assertIn("check", steps[0])

    def test_every_model_can_search(self):
        for model, tool in (("openrouter/a/b", True), ("xai/x", True), ("openai/x", False), ("openai-codex/x", False)):
            with self.subTest(model):
                cmd, env = pi_run.Pi(model).command(grants(["WebSearch", "WebFetch"]), jobs.ROOT)
                self.assertEqual("web_search" in cmd[cmd.index("--tools") + 1].split(","), tool)
                self.assertEqual(json.loads(env["NOCHA_PI_RULES"])["search"], not tool)
                cmd, env = pi_run.Pi(model).command(grants([]), jobs.ROOT)
                self.assertNotIn("web_search", cmd[cmd.index("--tools") + 1])
                self.assertFalse(json.loads(env["NOCHA_PI_RULES"])["search"])

    def test_the_settings_page_knows_who_searches(self):
        page = (jobs.CODE / "web" / "src" / "components" / "AiSettings.tsx").read_text()
        self.assertIn("const OWN_SEARCH = [%s]" % ", ".join(f"'{p}'" for p in pi_run.NATIVE_SEARCH), page)

    def test_how_it_ended(self):
        said = {"role": "assistant", "stopReason": "stop", "content": [{"type": "text", "text": "hi"}]}
        self.assertIsNone(pi_run.Pi.end({"type": "turn_end"}))
        self.assertEqual(pi_run.Pi.end({"type": "agent_end", "messages": [said]}), (True, "hi"))
        failed = {**said, "stopReason": "error", "errorMessage": "no sign-in"}
        self.assertEqual(pi_run.Pi.end({"type": "agent_end", "messages": [failed]}), (False, "no sign-in"))


@unittest.skipUnless(shutil.which("node") and subprocess.run(
    ["node", "--experimental-strip-types", "-e", ""], capture_output=True).returncode == 0, "Node 22.6 or later")
class Allowed(unittest.TestCase):
    def node(self, call):
        script = (f"import {{ allowed, matches, pageText, visible }} from {json.dumps(str(jobs.CODE / 'lib' / 'pi-words.ts'))};"
                  f"console.log(JSON.stringify({call}))")
        r = subprocess.run(["node", "--experimental-strip-types", "--input-type=module", "-e", script],
                           capture_output=True, text=True, check=True)
        return json.loads(r.stdout)

    def test_one_plain_command_only(self):
        yes = ["note 'a; b'", 'note "two words"', "note one\t two", "note 'line\nline'"]
        no = ["note a; id", "note a && id", "note a | sh", "note a > f", "note $(id)", 'note "$(id)"',
              'note "`id`"', "note a\nid", "note $HOME", "notes", "X=1 note", "note 'open", "note a & id"]
        got = self.node(f"{json.dumps(yes + no)}.map((c) => allowed(c, [{{words: ['note'], more: true}}]))")
        self.assertEqual(got, [True] * len(yes) + [False] * len(no))

    def test_a_pages_text(self):
        page = ('<html><style>p { a > b }</style><script>if (a < b) x()</script><p>One  two</p>\n\n \n<p>1 < 2</p>'
                '<a class="x" href="https://a.test/b">a <b>link</b></a><a href="/here">here</a>')
        self.assertEqual(self.node(f"pageText({json.dumps(page)})"), "One two\n1 < 2 a link (https://a.test/b) here")

    def test_a_page_made_to_be_slow_isnt(self):
        parts = ["<", "<script", "<script>", "<a ", '<a href="https:', "\r", "</script", "<a href=\"https://x\">"]
        ms = self.node(f"{json.dumps(parts)}.map((p) => {{ const t = performance.now(); pageText(p.repeat(300000)); return performance.now() - t }})")
        self.assertLess(max(ms), 3000, ms)

    def test_globs(self):
        cases = [("/v/Jobs/a.md", "/v/Jobs/**"), ("/v/Jobs", "/v/Jobs/**"), ("/v/a/Threads/x", "/v/**/Threads/**"),
                 ("/v/.channel", "/v/**/.channel"), ("/v/Jobsx/a", "/v/Jobs/**"), ("/w/a", "/v/**")]
        got = self.node(f"{json.dumps(cases)}.map(([p, g]) => matches(p, g))")
        self.assertEqual(got, [True, True, True, True, False, False])

    def test_denied_files_arent_in_what_a_search_shows(self):
        text = "Ok/a.md:1: see Reading/x.md:2: hi\nReading/a.md:3: secret\nReading/a.md-4- more\nReading/b-1- c.md:9: x"
        got = self.node(f"visible({json.dumps(text)}, '/v', ['/v/Reading/**'])")
        self.assertEqual(got, "Ok/a.md:1: see Reading/x.md:2: hi")
        self.assertEqual(self.node("visible('Ok/a.md\\nReading/\\nReading/a.md', '/v', ['/v/Reading/**'])"), "Ok/a.md")

    def test_the_path_checked_is_the_one_opened(self):
        """The extension's own handlers, with what pi would hand them."""
        with tempfile.TemporaryDirectory() as tmp:
            d = pathlib.Path(tmp).resolve()
            for f in ("v/Read later/a.md", "v/Ok/a.md", "v/Ok/Cafe\u0301.md", "pi/auth.json", "ext/node_modules/typebox/index.js"):
                (d / f).parent.mkdir(parents=True, exist_ok=True)
                (d / f).write_text("x")
            (d / "v/Ok/out").symlink_to(d / "pi/auth.json")
            (d / "v/Ok/nowhere").symlink_to(d / "pi/new.json")
            (d / "ext/node_modules/typebox/package.json").write_text('{"type": "module", "main": "index.js"}')
            (d / "ext/node_modules/typebox/index.js").write_text("export const Type = { Object: (x) => x, String: (x) => x, Number: (x) => x, Boolean: (x) => x, Optional: (x) => x }")
            package = d / "ext/node_modules/@earendil-works/pi-coding-agent"
            package.mkdir(parents=True)
            (package / "package.json").write_text('{"type": "module", "main": "index.js"}')
            (package / "index.js").write_text("export const createBashTool = (cwd, o) => ({ name: 'bash', hook: o.spawnHook })")
            for f in ("pi-rules.ts", "pi-words.ts"):
                shutil.copy(jobs.CODE / "lib" / f, d / "ext")
            auth, v = d / "pi/auth.json", d / "v"
            cases = [  # tool, path, where it opens (None: refused)
                ("read", "Ok/a.md", v / "Ok/a.md"), ("read", "Ok/Caf\u00e9.md", v / "Ok/Cafe\u0301.md"),
                ("read", "Read later/a.md", None), ("read", "Read\u00a0later/a.md", None),
                ("read", (v / "Read later/a.md").as_uri(), None), ("read", "Read later/none.md", None),
                ("read", str(auth), None), ("read", auth.as_uri(), None), ("read", "FILE://" + str(auth), None),
                ("read", "Ok/out", None), ("write", "Ok/out", None), ("write", "Ok/nowhere", None),
                ("write", auth.as_uri(), None), ("edit", auth.as_uri(), None),
                ("write", "Ok/new.md", v / "Ok/new.md"), ("write", "New/b/c.md", v / "New/b/c.md"),
                ("write", str(d / "x.md"), None), ("grep", None, v), ("grep", "..", None), ("find", "Read later", None)]
            rules = {"write": [f"{v}/**"], "noRead": [f"{v}/Read later/**"], "noWrite": [], "commands": [], "web": False,
                     "search": False, "closed": str(d / "pi"), "child": []}
            script = f"""
                const on = {{}};
                const tools = {{}};
                const load = (await import({json.dumps(str(d / "ext/pi-rules.ts"))})).default;
                const pi = {{ on: (k, f) => (on[k] = f), registerTool: (t) => (tools[t.name] = t) }};
                load(pi);
                const out = [];
                for (const [toolName, path] of {json.dumps([c[:2] for c in cases])}) {{
                  const input = path === null ? {{}} : {{ path }};
                  out.push((await on.tool_call({{ toolName, input }}))?.block ? null : input.path);
                }}
                const bash = {{ toolName: "bash", input: {{ command: "note it's" }} }};
                const unconfined = await on.tool_call(bash);
                process.env.NOCHA_PI_COMMANDS = JSON.stringify({{ box: ["/usr/bin/env", "BOXED=1"], tmp: "/t" }});
                load(pi);
                out.push(unconfined?.block, tools.bash.hook({{ command: `echo "$BOXED it's" '$x'`, cwd: "/", env: {{ A: "1" }} }}));
                console.log(JSON.stringify(out));"""
            r = subprocess.run(["node", "--experimental-strip-types", "--input-type=module", "-e", script], cwd=v,
                               env={**os.environ, "NOCHA_PI_RULES": json.dumps(rules)}, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            *opened, unconfined, ran = json.loads(r.stdout)
            self.assertTrue(unconfined)  # no commands without their own confinement
            self.assertEqual(ran["env"], {"A": "1", "TMPDIR": "/t"})
            self.assertEqual(subprocess.run(["bash", "-c", ran["command"]], capture_output=True, text=True).stdout, "1 it's $x\n")
            for (tool, path, want), got in zip(cases, opened, strict=True):
                with self.subTest(tool=tool, path=path):
                    self.assertEqual(got, want and str(want))

    def test_signing_in_starts_no_process(self):
        """pi runs a stored key that starts with "!": not in pi-login, which isn't confined."""
        with tempfile.TemporaryDirectory() as tmp:
            d = pathlib.Path(tmp)
            (d / "dist").mkdir()
            (d / "package.json").write_text('{"type": "module"}')
            (d / "dist/index.js").write_text(
                'import { execSync, spawnSync } from "node:child_process";\n'
                'export const ModelRuntime = { async create() {\n'
                f'  for (const f of [execSync, spawnSync]) try {{ f("touch {d}/ran", {{ shell: true }}) }} catch {{}}\n'
                '  return { getModels: () => [], listCredentials: async () => [] } } }\n')
            r = subprocess.run(["node", str(jobs.CODE / "bin/pi-login"), "status"], capture_output=True, text=True,
                               env={**os.environ, "PI_PACKAGE": str(d)})
            self.assertEqual(json.loads(r.stdout)["loggedIn"], [], r.stdout)
            self.assertFalse((d / "ran").exists())


if __name__ == "__main__":
    unittest.main()
