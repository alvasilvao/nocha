"""Claude's usage limit (lib/limits.py): a run refused at it waits instead of failing, and runs when it
resets. With a stand-in for Claude, through the real bin/job-run and bin/nocha-scheduler."""
import datetime as dt
import json
import os
import subprocess
import time
import unittest

from support import CODE, NOCHA, make_job

import landlock
import limits
import runlog

RESETS = int(time.time()) + 3 * 3600


def event(status, resets=RESETS):
    return {"type": "rate_limit_event", "rate_limit_info": {
        "status": status, "resetsAt": resets, "rateLimitType": "five_hour",
        "unifiedWindows": {"five_hour": {"status": status, "resetsAt": resets}}}}


ERROR = {"type": "result", "subtype": "success", "is_error": True, "result": "You've hit your limit · resets 3pm"}


class Reached(unittest.TestCase):
    def reached(self, *events):
        f = NOCHA / "logs" / "t.jsonl"
        f.write_text("".join(json.dumps(e) + "\n" for e in events) + "not json\n")
        self.addCleanup(f.unlink)
        return limits.reached(f, now=RESETS - 100)

    def test_the_event_says_when_it_resets(self):
        self.assertEqual(self.reached(event("rejected"), ERROR), RESETS)

    def test_near_the_limit_isnt_at_it(self):
        self.assertIsNone(self.reached(event("allowed_warning"), {"type": "result", "is_error": True, "result": "boom"}))

    def test_only_its_words_means_try_again_in_an_hour(self):
        self.assertEqual(self.reached(ERROR), RESETS - 100 + limits.RETRY)

    def test_a_result_that_talks_about_limits_is_not_one(self):
        self.assertIsNone(self.reached({"type": "result", "is_error": False, "result": "You've hit your limit"}))


class Providers(unittest.TestCase):
    def test_each_providers_limit_is_its_own(self):
        for e in ("claude", "openai"):
            self.addCleanup(limits.path(e).unlink, missing_ok=True)
        limits.hold(100, "brief")
        limits.hold(200, "picks", "openai")
        self.assertEqual(limits.known(), ["claude", "openai"])
        self.assertIsNone(limits.load("openrouter"))
        self.assertEqual(limits.load(), {"until": 100, "jobs": ["brief"], "told": False})
        self.assertEqual(limits.load("openai"), {"until": 200, "jobs": ["picks"], "told": False})
        with limits.changing("openai") as box:
            box["limit"] = None
        self.assertIsNone(limits.load("openai"))
        self.assertEqual(limits.load()["jobs"], ["brief"])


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

    def test_a_waiting_job_that_changed_provider_runs_at_once(self):
        self.addCleanup(limits.path("openai").unlink, missing_ok=True)
        make_job("forecast", 'label = "Forecast"\n', {"prompt.md": "Do.\n"})
        limits.hold(RESETS, "forecast", "openai")
        limits.hold(RESETS, "gone", "openai")
        now = dt.datetime.fromtimestamp(RESETS - 60).isoformat(timespec="seconds")
        out = self.run_it(CODE / "bin/nocha-scheduler", "--run", "--once", now)  # the default is Claude
        self.assertIn("started forecast (no longer on OpenAI", out.stdout)
        self.assertEqual(limits.load("openai")["jobs"], [])


if __name__ == "__main__":
    unittest.main()
