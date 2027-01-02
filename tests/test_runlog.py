"""bin/run-record and lib/runlog.py: the run history in the data folder, and how
lib/runs.py (bin/nocha-runs) uses it."""
import json
import os
import shutil
import signal
import subprocess
import time
import unittest

from support import CODE, NOCHA
import runlog

RECORD = str(CODE / "bin" / "run-record")
RUNS = NOCHA / "state" / "runs"


def record(job, script, **kw):
    return subprocess.run([RECORD, job, "--", "sh", "-c", script], capture_output=True, text=True, **kw)


class Record(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(RUNS, ignore_errors=True)

    def test_a_run_goes_through_and_is_recorded(self):
        r = record("weather", "echo one; echo two >&2; exit 0")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "one\ntwo\n", ""))
        rec = runlog.last("weather")
        self.assertEqual((rec["exit"], rec["result"]), (0, "success"))
        self.assertLessEqual(rec["start"], rec["end"])
        lines = runlog.tail(rec["log"])
        self.assertEqual([l.split(" ", 1)[1] for l in lines], ["one", "two"])
        self.assertRegex(lines[0], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d one$")
        self.assertFalse((RUNS / "weather.current.json").exists())
        self.assertEqual(runlog.state("weather")["result"], "success")

    def test_stopped_after_its_time(self):
        t = time.monotonic()
        r = record("slow", "echo started; sleep 60", env={**os.environ, "RUN_ALERT": "0", "RUN_MAX_SECONDS": "1"})
        self.assertLess(time.monotonic() - t, 20)
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(runlog.last("slow")["result"], "timed out")
        self.assertEqual(runlog.state("slow")["result"], "failed")
        self.assertIsNone(runlog.current("slow"))

    def test_waiting_for_a_reply_isnt_its_time(self):
        env = {**os.environ, "RUN_ALERT": "0", "RUN_MAX_SECONDS": "2"}
        # Waits 3 s (as bin/job-session notes it), then works 1 s: within its 2 s.
        r = record("waits", 's=$(date +%s.%N); echo "$s " >"$RUN_WAITED_FILE"; sleep 3; echo "$s $(date +%s.%N)" >"$RUN_WAITED_FILE"; sleep 1; echo done', env=env)
        self.assertEqual((r.returncode, r.stdout), (0, "done\n"))
        self.assertFalse((RUNS / "waits.waited").exists())
        # Its own time still counts after the wait.
        t = time.monotonic()
        record("waits", 's=$(date +%s); echo "$((s - 1)) $s" >"$RUN_WAITED_FILE"; sleep 60', env=env)
        self.assertLess(time.monotonic() - t, 20)
        self.assertEqual(runlog.last("waits")["result"], "timed out")

    def test_a_pid_used_again_isnt_a_run(self):
        RUNS.mkdir(parents=True, exist_ok=True)
        # The pid is alive (this process), but it isn't the process that started that run.
        cur = {"start": 1, "pid": os.getpid(), "started": runlog.started(os.getpid()) + 1, "log": "x/1.log"}
        (RUNS / "lost.current.json").write_text(json.dumps(cur))
        self.assertIsNone(runlog.current("lost"))
        record("lost", "true", env={**os.environ, "RUN_ALERT": "0"})
        recs = [json.loads(l) for l in (RUNS / "lost.jsonl").read_text().splitlines()]
        self.assertEqual([r["result"] for r in recs], ["killed", "success"])

    def test_a_run_goes_first_when_memory_runs_out(self):
        r = record("mem", "cat /proc/self/oom_score_adj")
        self.assertEqual(r.stdout.strip(), "1000")

    def test_its_exit_code_is_the_runs(self):
        self.assertEqual(record("weather", "echo bad; exit 3").returncode, 3)
        self.assertEqual((runlog.last("weather")["exit"], runlog.state("weather")["result"]), (3, "failed"))

    def test_running_then_stopped(self):
        p = subprocess.Popen([RECORD, "slow", "--", "sh", "-c", "echo started; sleep 30"], stdout=subprocess.PIPE, text=True)
        self.assertEqual(p.stdout.readline(), "started\n")
        st = runlog.state("slow")
        self.assertEqual(st["result"], "running")
        self.assertTrue(st["log"][-1].endswith(" started"))
        p.send_signal(signal.SIGTERM)  # as docker stop does
        self.assertEqual(p.wait(timeout=10), 128 + signal.SIGTERM)
        self.assertEqual(runlog.state("slow")["result"], "failed")

    def test_a_process_left_behind_doesnt_keep_the_run_going(self):
        t = time.time()
        r = record("bg", "sleep 30 & echo done")
        self.assertEqual((r.returncode, r.stdout), (0, "done\n"))
        self.assertLess(time.time() - t, 10)
        self.assertEqual(runlog.state("bg")["result"], "success")

    def test_a_dead_runs_current_file_isnt_running(self):
        RUNS.mkdir(parents=True)
        (RUNS / "gone.current.json").write_text(json.dumps({"start": 1, "pid": 2 ** 22 + 7, "log": "x"}))
        self.assertIsNone(runlog.state("gone"))

    def test_a_run_killed_outright_is_put_down_once(self):
        r = subprocess.Popen([RECORD, "weather", "--", "sleep", "30"], stdout=subprocess.DEVNULL)
        cur = RUNS / "weather.current.json"
        while not cur.exists() or not cur.read_text():
            time.sleep(0.02)
        self.assertEqual(runlog.record_lost(), [])  # still going
        child = int(subprocess.run(["pgrep", "-P", str(r.pid)], capture_output=True, text=True).stdout.split()[0])
        self.addCleanup(lambda: os.killpg(child, signal.SIGKILL))
        r.kill()
        r.wait()
        self.assertEqual(runlog.record_lost(), ["weather"])
        self.assertEqual(runlog.last("weather")["result"], "killed")
        self.assertEqual(runlog.record_lost(), [])

    def test_recording_can_fail_the_run_cant(self):
        RUNS.parent.mkdir(parents=True, exist_ok=True)
        RUNS.write_text("not a folder")  # nothing can be written there
        try:
            r = record("weather", "echo still; exit 0")
            self.assertEqual((r.returncode, r.stdout), (0, "still\n"))
            self.assertIn("not recording", r.stderr)
        finally:
            RUNS.unlink()

    def test_not_a_job_name(self):
        r = record("../x", "echo hi")
        self.assertEqual((r.returncode, r.stdout), (0, "hi\n"))
        self.assertFalse((NOCHA / "state" / "x.jsonl").exists())

    def test_only_the_last_logs_are_kept(self):
        d = RUNS / "many"
        d.mkdir(parents=True)
        for i in range(runlog.KEEP + 5):
            (d / f"2026120{i:02d}.log").write_text("x")
        runlog.prune("many")
        self.assertEqual(len(list(d.glob("*.log"))), runlog.KEEP)
        self.assertFalse((d / "202612000.log").exists())

    def test_tail_stays_in_the_runs_folder(self):
        self.assertEqual(runlog.tail("../../nocha.toml"), [])


class ClaudeJob(unittest.TestCase):
    """bin/job-run runs itself through run-record in the background."""

    def test_background_runs_are_recorded(self):
        shutil.rmtree(RUNS, ignore_errors=True)
        env = dict(os.environ)
        env.pop("RUN_RECORDED", None)
        r = subprocess.run([str(CODE / "bin" / "job-run"), "nosuchjob"], capture_output=True, text=True, env=env)
        self.assertEqual(r.returncode, 1)
        self.assertIn("no prompt for nosuchjob", r.stdout + r.stderr)
        self.assertEqual(runlog.last("nosuchjob")["result"], "failed")


if __name__ == "__main__":
    unittest.main()
