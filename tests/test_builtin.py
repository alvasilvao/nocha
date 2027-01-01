"""How runs are scheduled, started and recorded: nocha-runs, the scheduler's real
mode, Landlock confinement in runner, and a failed run's alert."""
import json
import os
import shutil
import subprocess
import time
import unittest

from support import CODE, HOME, NOCHA, make_job
import runner
import pi_run
import landlock
import runlog

ENV = {**os.environ, "RUN_ALERT": "1", "NOCHA_SIGNED_IN": "1"}  # the scheduler asks: test_held_while_signed_out
# A job whose prepare says there's nothing to do: job-run ends before Claude (exit 0); with
# FAIL=1 in its folder, prepare fails (exit 1).
PREPARE = "#!/bin/sh\n[ -e FAIL ] && exit 1\nexit 10\n"
JOB = 'label = "Weather"\nicon = "🌦"\nschedule = ["07:00"]\n[rules]\nread = ["job"]\nwrite = ["job:data"]\n'


def sh(*cmd):
    return subprocess.run([str(c) for c in cmd], capture_output=True, text=True, env=ENV)


def wait_done(name, timeout=20):
    t = time.time()
    while time.time() - t < timeout:
        st = runlog.state(name)
        if st and st["result"] != "running":
            return st
        time.sleep(0.2)
    raise AssertionError(f"{name} didn't finish")


class Builtin(unittest.TestCase):
    def setUp(self):
        for d in ("jobs", "state"):
            shutil.rmtree(NOCHA / d, ignore_errors=True)
            (NOCHA / d).mkdir()
        make_job("weather", JOB, {"prompt.md": "x", "prepare": PREPARE})
        (NOCHA / "jobs/weather/prepare").chmod(0o755)

    def test_list(self):
        rows = json.loads(sh(CODE / "bin/nocha-runs", "list", "--log").stdout)
        self.assertEqual([r["id"] for r in rows][:1], ["nocha-sync"])  # soonest first: every 2 min
        w = next(r for r in rows if r["job"] == "weather")
        self.assertEqual((w["when"], w["schedule"], w["result"], w["enabled"], w["log"]), ("daily 07:00", ["07:00"], "never", True, []))
        self.assertIsNotNone(w["next"])
        only = json.loads(sh(CODE / "bin/nocha-runs", "list", "weather").stdout)
        self.assertEqual([r["id"] for r in only], ["weather"])

    def test_times(self):
        now = int(time.time())
        out = json.loads(sh(CODE / "bin/nocha-runs", "times", now, now + 3 * 86400).stdout)
        self.assertEqual({r["job"] for r in out}, {"weather"})
        self.assertIn(len(out), (2, 3))

    def test_start_runs_it_and_records_it(self):
        r = sh(CODE / "bin/nocha-runs", "start", "weather")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(wait_done("weather")["result"], "success")
        rows = json.loads(sh(CODE / "bin/nocha-runs", "list", "--log", "weather").stdout)
        self.assertEqual(rows[0]["result"], "success")
        self.assertTrue(any("Nothing to do today" in l for l in rows[0]["log"]), rows[0]["log"])

    def test_not_twice_at_once(self):
        RUNS = NOCHA / "state" / "runs"
        RUNS.mkdir(parents=True, exist_ok=True)
        (RUNS / "weather.current.json").write_text(json.dumps({"start": 1, "pid": os.getpid(), "log": "x"}))
        r = sh(CODE / "bin/nocha-runs", "start", "weather")
        self.assertEqual(r.returncode, 1)
        self.assertIn("running already", r.stderr)

    def test_a_failed_run_alerts(self):
        (NOCHA / "jobs/weather/FAIL").write_text("")
        sh(CODE / "bin/nocha-runs", "start", "weather")
        self.assertEqual(wait_done("weather")["result"], "failed")
        deadline = time.time() + 20
        while time.time() < deadline and not list((NOCHA / "state" / "outbox").glob("*.json")):
            time.sleep(0.2)
        posts = [json.loads(p.read_text()) for p in (NOCHA / "state" / "outbox").glob("*.json")]
        alert = next(p for p in posts if p["channel"] == "alerts")
        self.assertIn("🌦 Weather failed", alert["body"])
        self.assertIn("prepare failed", alert["body"])

    def test_the_scheduler_runs_whats_due(self):
        tool = CODE / "bin/nocha-scheduler"
        self.assertEqual(sh(tool, "--run", "--once", "2026-12-20T06:59:01").stdout, "")
        r = sh(tool, "--run", "--once", "2026-12-20T07:00:01")
        self.assertEqual(r.stdout, "started weather (due)\n", r.stderr)
        self.assertEqual(wait_done("weather")["result"], "success")

    def test_held_while_signed_out(self):
        tool = CODE / "bin/nocha-scheduler"
        sh(tool, "--run", "--once", "2026-12-20T06:59:01")
        out = NOCHA / "state" / "outbox"
        posts = lambda: [json.loads(p.read_text()) for p in out.glob("*.json")] if out.is_dir() else []  # noqa: E731
        off = {**ENV, "NOCHA_SIGNED_IN": "0"}
        r = subprocess.run([str(tool), "--run", "--once", "2026-12-20T07:00:01"], capture_output=True, text=True, env=off)
        self.assertEqual(r.stdout, "holding weather (due): Your AI isn't signed in\n", r.stderr)
        self.assertIsNone(runlog.state("weather"))  # not run
        self.assertEqual([p["body"].splitlines()[0] for p in posts()], ["# 🔑 Your AI isn't signed in"])
        r = subprocess.run([str(tool), "--run", "--once", "2026-12-20T07:01:01"], capture_output=True, text=True, env=off)
        self.assertEqual((r.stdout, len(posts())), ("", 1))  # still held, said once
        r = sh(tool, "--run", "--once", "2026-12-20T07:30:01")
        self.assertEqual(r.stdout, "started weather (held since 07:00: Your AI is signed in again)\n", r.stderr)
        self.assertEqual(wait_done("weather")["result"], "success")
        self.assertIn("# ✅ Your AI is signed in again", [p["body"].splitlines()[0] for p in posts()])
        self.assertEqual(sh(tool, "--run", "--once", "2026-12-20T07:31:01").stdout, "")  # once

    def test_a_held_run_and_its_next_time_run_once(self):
        tool = CODE / "bin/nocha-scheduler"
        sh(tool, "--run", "--once", "2026-12-20T06:59:01")
        off = {**ENV, "NOCHA_SIGNED_IN": "0"}
        subprocess.run([str(tool), "--run", "--once", "2026-12-20T07:00:01"], capture_output=True, text=True, env=off)
        subprocess.run([str(tool), "--run", "--once", "2026-12-21T06:59:01"], capture_output=True, text=True, env=off)
        r = sh(tool, "--run", "--once", "2026-12-21T07:00:30")
        self.assertEqual(r.stdout, "started weather (due)\n", r.stderr)  # today's, not yesterday's too
        wait_done("weather")
        self.assertEqual(sh(tool, "--run", "--once", "2026-12-21T07:01:01").stdout, "")  # nothing left held



FAKE = """#!/bin/sh
# A stand-in for Pi: tries to write where it may and where it mayn't, says how it went.
cat >/dev/null
in=no; out=no; tmp=no
echo x > "$IN" 2>/dev/null && in=yes
echo x > "$OUT" 2>/dev/null && out=yes
echo x > "$TMPDIR/t" 2>/dev/null && tmp=yes
printf '{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"in=%s out=%s tmp=%s"}]}]}\\n' $in $out $tmp
"""


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Landlocked(unittest.TestCase):
    def test_a_confined_run_writes_only_its_places(self):
        d = HOME / "landlocked"
        shutil.rmtree(d, ignore_errors=True)
        (d / "job/data").mkdir(parents=True)
        fake = d / "pi"
        fake.write_text(FAKE)
        fake.chmod(0o755)
        old = pi_run.Pi.program
        pi_run.Pi.program = str(fake)
        os.environ.update(IN=str(d / "job/data/r.md"), OUT=str(d / "job/x.md"))
        try:
            sid, ok, result = runner.run("hi", d / "job", d / "t.jsonl", pi=pi_run.Pi("openai/test"), confine=[d / "job/data"])
        finally:
            pi_run.Pi.program = old
            for k in ("IN", "OUT"):
                os.environ.pop(k)
        self.assertTrue(ok)
        self.assertEqual(result, "in=yes out=no tmp=yes")
        self.assertFalse((d / "job/x.md").exists())


if __name__ == "__main__":
    unittest.main()
