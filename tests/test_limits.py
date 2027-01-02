"""A provider's usage limit (lib/limits.py): a run refused at it waits instead of failing, and runs when it
resets. With a stand-in for Pi, through the real bin/job-run and bin/nocha-scheduler."""
import datetime as dt
import json
import os
import subprocess
import tempfile
import time
import unittest
import unittest.mock

from support import CODE, NOCHA, make_job

import landlock
import limits
import runlog

RESETS = int(time.time()) + 3 * 3600


class Reached(unittest.TestCase):
    NOW = 1_800_000_000

    def reached(self, error, *before):
        f = NOCHA / "logs" / "t.jsonl"
        end = {"type": "agent_end", "messages": [{"role": "assistant", **({"errorMessage": error} if error else {})}]}
        f.write_text("".join(json.dumps(e, separators=(",", ":")) + "\n" for e in (*before, end)) + "not json\n")
        self.addCleanup(f.unlink, missing_ok=True)
        return limits.pi_reached(f, now=self.NOW)

    def test_the_error_says_when_it_resets(self):
        self.assertEqual(self.reached("You have hit your ChatGPT usage limit. Try again in ~42 min."), self.NOW + 42 * 60)

    def test_without_a_time_it_tries_again_in_an_hour(self):
        self.assertEqual(self.reached("429 Too Many Requests"), self.NOW + limits.RETRY)

    def test_out_of_credit_is_a_failure_not_a_wait(self):
        for said in ("429 You exceeded your current quota, please check your plan and billing details.", "insufficient_quota",
                     "Your credit balance is too low", "429 insufficient balance"):
            self.assertIsNone(self.reached(said), said)
        # A limit that says when it ends is one, whatever else it says.
        self.assertEqual(self.reached("Usage limit: see billing. Try again in 5 min."), self.NOW + 5 * 60)

    def test_another_error_isnt_the_limit(self):
        self.assertIsNone(self.reached("boom"))

    def test_an_answer_that_talks_about_limits_is_not_one(self):
        said = {"type": "message_end", "message": {"role": "assistant", "content": [{"type": "text", "text": "You hit your usage limit"}]}}
        self.assertIsNone(self.reached(None, said))

    def test_no_transcript(self):
        self.assertIsNone(limits.pi_reached(NOCHA / "logs" / "none.jsonl"))


class Providers(unittest.TestCase):
    def test_each_providers_limit_is_its_own(self):
        for e in ("claude", "openai"):
            self.addCleanup(limits.path(e).unlink, missing_ok=True)
        limits.hold("claude", 100, "brief")
        limits.hold("openai", 200, "picks")
        self.assertEqual(limits.known(), ["claude", "openai"])
        self.assertIsNone(limits.load("openrouter"))
        self.assertEqual(limits.load("claude"), {"until": 100, "jobs": ["brief"], "told": False})
        self.assertEqual(limits.load("openai"), {"until": 200, "jobs": ["picks"], "told": False})
        with limits.changing("openai") as box:
            box["limit"] = None
        self.assertIsNone(limits.load("openai"))
        self.assertEqual(limits.load("claude")["jobs"], ["brief"])


@unittest.skipUnless(landlock.abi() >= 1, "needs Landlock")
class Waits(unittest.TestCase):
    def setUp(self):
        self.fake = NOCHA / "fake-pi"
        self.fake.write_text("""#!/bin/sh
cat >/dev/null
echo '{"type":"agent_end","messages":[{"role":"assistant","stopReason":"error","errorMessage":"usage limit, try again in 180 min"}]}'
exit 1
""")
        self.fake.chmod(0o755)
        self.addCleanup(self.fake.unlink)
        self.addCleanup(limits.path("openai-codex").unlink, missing_ok=True)
        make_job("weather", 'engine = "pi"\nmodel = "openai-codex/test"\nlabel = "Weather"\nschedule = ["07:00"]\n', {"prompt.md": "Do.\n"})

    def run_it(self, *cmd):
        env = {**os.environ, "PI_BIN": str(self.fake), "NOCHA_SIGNED_IN": "1"}
        return subprocess.run([str(c) for c in cmd], capture_output=True, text=True, env=env, timeout=60)

    def test_a_run_at_the_limit_waits_and_is_started_once_it_resets(self):
        r = self.run_it(CODE / "bin/job-run", "weather")
        self.assertEqual(r.returncode, limits.EXIT, r.stdout + r.stderr)
        self.assertEqual(runlog.state("weather")["result"], "limit")
        held = limits.load("openai-codex")
        self.assertEqual(held["jobs"], ["weather"])
        self.assertFalse(held["told"])
        self.assertAlmostEqual(held["until"], time.time() + 3 * 3600, delta=10)
        scheduler = CODE / "bin/nocha-scheduler"
        before = dt.datetime.fromtimestamp(held["until"] - 60).isoformat(timespec="seconds")
        self.run_it(scheduler, "--run", "--once", before)
        self.assertEqual((limits.load("openai-codex")["jobs"], limits.load("openai-codex")["told"]), (["weather"], True))
        after = dt.datetime.fromtimestamp(held["until"] + 60).isoformat(timespec="seconds")
        out = self.run_it(scheduler, "--run", "--once", after)
        self.assertIn("started weather (ChatGPT's usage limit has reset)", out.stdout)
        # It goes on in the background: over before the next test runs the same job.
        until = time.monotonic() + 20
        while not (lock := runlog.lock("weather")):
            self.assertLess(time.monotonic(), until, "weather didn't finish")
            time.sleep(0.05)
        lock.close()

    def test_a_run_without_a_sign_in_says_so(self):
        # As pi does: it ends before any answer.
        self.fake.write_text("#!/bin/sh\ncat >/dev/null\necho 'No API key found for openai-codex.'\nexit 1\n")
        with tempfile.TemporaryDirectory() as d, unittest.mock.patch.dict(os.environ, {"PI_CODING_AGENT_DIR": d}):
            r = self.run_it(CODE / "bin/job-run", "weather")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("ChatGPT isn't signed in: Settings → AI.", r.stdout)

    def test_a_waiting_job_that_changed_provider_runs_at_once(self):
        self.addCleanup(limits.path("openai").unlink, missing_ok=True)
        make_job("forecast", 'label = "Forecast"\n', {"prompt.md": "Do.\n"})
        limits.hold("openai", RESETS, "forecast")
        limits.hold("openai", RESETS, "gone")
        now = dt.datetime.fromtimestamp(RESETS - 60).isoformat(timespec="seconds")
        out = self.run_it(CODE / "bin/nocha-scheduler", "--run", "--once", now)  # the default is Claude
        self.assertIn("started forecast (no longer on OpenAI", out.stdout)
        self.assertEqual(limits.load("openai")["jobs"], [])


if __name__ == "__main__":
    unittest.main()
