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

    def test_pi(self):
        j = job(HEAD)
        self.assertEqual((j.engine, j.model), ("pi", "openai-codex/some-model"))

    def test_refused(self):
        for text in ('engine = "other"', 'engine = "pi"', 'model = "openai/x"',
                     'engine = "pi"\nmodel = "anthropic/x"', HEAD + 'post = { thread = "daily", under = "x" }',
                     HEAD + "[rules]\nagents = true"):
            with self.subTest(text), self.assertRaises(jobs.JobError):
                job(text)


class Run(unittest.TestCase):
    def test_tools_follow_the_rules(self):
        self.assertEqual(pi_run.Pi(job(HEAD)).tools(), [])
        p = pi_run.Pi(job(HEAD + '[rules]\nweb = true\nread = ["job"]\ncommands = ["note"]'))
        self.assertEqual(p.tools(), ["read", "grep", "find", "ls", "bash", "web_fetch"])
        self.assertEqual(p.commands(), [[str(jobs.BIN / "note")]])
        self.assertFalse(p.outside_commands())
        self.assertIn("--no-extensions", p.command())
        self.assertEqual(p.hosts(), ("chatgpt.com", "auth.openai.com"))

    def test_how_it_ended(self):
        said = {"role": "assistant", "stopReason": "stop", "content": [{"type": "text", "text": "hi"}]}
        self.assertIsNone(pi_run.Pi.end({"type": "turn_end"}))
        self.assertEqual(pi_run.Pi.end({"type": "agent_end", "messages": [said]}), (True, "hi"))
        failed = {**said, "stopReason": "error", "errorMessage": "no sign-in"}
        self.assertEqual(pi_run.Pi.end({"type": "agent_end", "messages": [failed]}), (False, "no sign-in"))


@unittest.skipUnless(shutil.which("node") and subprocess.run(
    ["node", "--experimental-strip-types", "-e", ""], capture_output=True).returncode == 0, "Node 22.6 or later")
class Commands(unittest.TestCase):
    def test_one_plain_command_only(self):
        yes = ["note 'a; b'", 'note "two words"', "note one\t two", "note 'line\nline'"]
        no = ["note a; id", "note a && id", "note a | sh", "note a > f", "note $(id)", 'note "$(id)"',
              'note "`id`"', "note a\nid", "note $HOME", "notes", "X=1 note", "note 'open", "note a & id"]
        script = (f"import {{ allowed }} from {json.dumps(str(jobs.CODE / 'lib' / 'pi-words.ts'))};"
                  f"console.log(JSON.stringify({json.dumps(yes + no)}.map((c) => allowed(c, [['note']]))))")
        r = subprocess.run(["node", "--experimental-strip-types", "--input-type=module", "-e", script],
                           capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(r.stdout), [True] * len(yes) + [False] * len(no))


if __name__ == "__main__":
    unittest.main()
