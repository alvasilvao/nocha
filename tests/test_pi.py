import json
import shutil
import subprocess
import unittest

import support  # noqa: F401  (a data folder of the tests' own)
import jobs
import pi_run

HEAD = 'engine = "pi"\nmodel = "openai-codex/some-model"\n'


def job(text):
    return jobs.from_manifest(jobs.JOBS / "p", text)


class Manifest(unittest.TestCase):
    def test_claude_unless_said(self):
        self.assertEqual(job("").engine, "claude")
        self.assertIsNone(pi_run.engine_of(job("")))

    def test_pi(self):
        j = job(HEAD)
        self.assertEqual((j.engine, j.model), ("pi", "openai-codex/some-model"))
        self.assertEqual(pi_run.engine_of(j).hosts(), ("chatgpt.com", "auth.openai.com"))

    def test_every_provider_has_hosts_a_sign_in_and_a_name(self):
        login = (jobs.CODE / "bin" / "pi-login").read_text()
        page = (jobs.CODE / "web" / "src" / "components" / "AiSettings.tsx").read_text()
        self.assertEqual(set(pi_run.HOSTS), set(jobs.PI_PROVIDERS))
        for p in jobs.PI_PROVIDERS:
            with self.subTest(p):
                if p != "local":  # an address, not a sign-in (web/src/server/local-model.server.ts)
                    self.assertRegex(login, rf'(?m)^(const PROVIDERS = .*"{p}"|  "?{p}"?: "https)')
                self.assertRegex(page, rf"(?m)^  '?{p}'?: \['")

    def use(self, engine, model=""):
        """What Settings → AI says."""
        before = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, before)
        text = jobs.with_key(before, "engine", json.dumps(engine))
        jobs.SETTINGS.write_text(jobs.with_key(text, "model", json.dumps(model) if model else None))

    def test_the_job_over_its_agent_over_the_default(self):
        self.use("claude", "sonnet")
        self.assertEqual(jobs.runs_on("", (), ("opus",)), ("claude", "opus"))
        self.assertEqual(jobs.runs_on("", ("haiku",), ("opus",)), ("claude", "haiku"))
        self.assertEqual(jobs.runs_on("", (), ()), ("claude", "sonnet"))
        # Another provider's is passed over, not refused.
        self.assertEqual(jobs.runs_on("", ("openai/x",), ()), ("claude", "sonnet"))
        self.assertEqual(job('model = "openai/x"').model, "sonnet")

    def test_only_a_model_of_the_provider_in_use_counts(self):
        self.use("pi", "openrouter/d")
        self.assertEqual(jobs.runs_on("", ("openai/x",), ("opus",)), ("pi", "openrouter/d"))
        # One for each provider: the choice for this one, and the other's again after a switch back.
        both = ("opus", "openai/x", "openrouter/y")
        self.assertEqual(jobs.runs_on("", both, ()), ("pi", "openrouter/y"))
        self.assertEqual(job('model = ["opus", "openrouter/y"]').model, "openrouter/y")
        self.use("claude")
        self.assertEqual(jobs.runs_on("", both, ()), ("claude", "opus"))

    def test_a_model_of_your_own_server_never_gives_way_by_itself(self):
        for engine, default in (("claude", ""), ("pi", "openai/x")):
            self.use(engine, default)
            with self.subTest(engine):
                self.assertEqual(jobs.runs_on("", ("local/q",), ("opus", "openai/y")), ("pi", "local/q"))
                self.assertEqual(jobs.runs_on("", (), ("local/q",)), ("pi", "local/q"))
        self.assertEqual(jobs.runs_on("", ("local/q", "openai/y"), ()), ("pi", "openai/y"))  # chosen for it too

    def test_a_job_that_says_its_engine_keeps_to_it(self):
        for engine, default in (("claude", "opus"), ("pi", "openrouter/d")):
            self.use(engine, default)
            with self.subTest(engine):
                self.assertEqual(jobs.runs_on("pi", ("openai/x",), ()), ("pi", "openai/x"))
                self.assertEqual(jobs.runs_on("claude", ("haiku",), ("local/q",)), ("claude", "haiku"))
        self.assertEqual(jobs.runs_on("claude", (), ("local/q",)), ("claude", ""))

    def test_refused(self):
        for text in ('engine = "other"', 'engine = "pi"', 'model = "Not A Model"', 'engine = "pi"\nmodel = "anthropic/x"', 'engine = ""', 'model = 3',
                     'model = ["opus", "Not A Model"]'):
            with self.subTest(text), self.assertRaises(jobs.JobError):
                job(text)


def args(allow, deny=(), *more):
    return ["-p", "--settings", json.dumps({"permissions": {"allow": allow, "deny": list(deny)}}), *more]


class Run(unittest.TestCase):
    def test_claudes_rules(self):
        r = pi_run.rules(args(["Read(./**)", "Edit(./**)", "Edit(//data/x.md)", "Bash(/b/note:*)", "WebSearch"],
                              ["Edit(./Jobs/**)", "Read(./Private/**)"]), "/v")
        self.assertEqual(r["write"], ["/v/**", "/data/x.md"])
        self.assertEqual((r["noWrite"], r["noRead"]), (["/v/Jobs/**"], ["/v/Private/**"]))
        self.assertEqual(r["commands"], [{"words": ["/b/note"], "more": True}])
        self.assertEqual((r["search"], r["web"]), (True, False))

    def test_command(self):
        cwd = jobs.ROOT / "pi-cwd"
        (cwd / ".claude").mkdir(parents=True, exist_ok=True)
        (cwd / ".claude" / "AGENTS.md").write_text("the vault's rules")
        sid = "00000000-0000-0000-0000-000000000001"
        cmd, _ = pi_run.Pi("openai/x").command(args([], (), "--append-system-prompt", "more", "--resume", sid), cwd)
        self.assertEqual(cmd[cmd.index("--append-system-prompt") + 1], "the vault's rules\n\nmore")
        self.assertEqual(cmd[cmd.index("--session") + 1], sid)
        self.assertEqual(cmd[cmd.index("--tools") + 1], "read,grep,find,ls")

    def test_every_model_can_search(self):
        for model, tool in (("openrouter/a/b", True), ("xai/x", True), ("openai/x", False), ("openai-codex/x", False)):
            with self.subTest(model):
                cmd, env = pi_run.Pi(model).command(args(["WebSearch", "WebFetch"]), jobs.ROOT)
                self.assertEqual("web_search" in cmd[cmd.index("--tools") + 1].split(","), tool)
                self.assertEqual(json.loads(env["NOCHA_PI_RULES"])["search"], not tool)
                cmd, env = pi_run.Pi(model).command(args([]), jobs.ROOT)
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
        script = (f"import {{ allowed, matches }} from {json.dumps(str(jobs.CODE / 'lib' / 'pi-words.ts'))};"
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

    def test_globs(self):
        cases = [("/v/Jobs/a.md", "/v/Jobs/**"), ("/v/Jobs", "/v/Jobs/**"), ("/v/a/Threads/x", "/v/**/Threads/**"),
                 ("/v/.channel", "/v/**/.channel"), ("/v/Jobsx/a", "/v/Jobs/**"), ("/w/a", "/v/**")]
        got = self.node(f"{json.dumps(cases)}.map(([p, g]) => matches(p, g))")
        self.assertEqual(got, [True, True, True, True, False, False])


if __name__ == "__main__":
    unittest.main()
