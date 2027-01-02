"""lib/scheduler.py and bin/nocha-scheduler: Nocha's scheduler. Its real runs: test_builtin.py."""
import datetime as dt
import os
import shutil
import signal
import subprocess
import unittest
from unittest import mock

from support import CODE, NOCHA, make_job, script
import scheduler as s

T = dt.datetime
D = dt.timedelta
TOOL = str(CODE / "bin" / "nocha-scheduler")
JOB = 'label = "Weather"\nicon = "🌦"\nschedule = {}\n[rules]\nread = ["job"]\nwrite = ["job:data"]\n'


def job_task(*entries):
    return s.Task("weather", ["bin/job-run", "weather"], s.check(entries), job="weather")


class Parse(unittest.TestCase):
    def test_the_documented_times(self):
        every = frozenset(range(7))
        self.assertEqual(s.parse("22:00"), s.At(every, 22, 0))
        self.assertEqual(s.parse("7:30:00"), s.At(every, 7, 30))
        self.assertEqual(s.parse("Mon,Thu 07:30"), s.At(frozenset({0, 3}), 7, 30))
        self.assertEqual(s.parse("Sat,Sun 09:00").days, frozenset({5, 6}))
        self.assertEqual(s.parse("Mon..Fri 06:00").days, frozenset(range(5)))
        self.assertEqual(s.parse("Fri..Mon 06:00").days, frozenset({4, 5, 6, 0}))
        self.assertEqual(s.parse("monday 06:00").days, frozenset({0}))

    def test_a_day_of_the_month(self):
        self.assertEqual(s.parse("1st 08:00"), s.At(frozenset(range(7)), 8, 0, 1))
        t = job_task("1st 08:00")
        self.assertEqual(s.next_time(t, T(2026, 12, 2, 9, 0), None), T(2027, 1, 1, 8, 0))
        self.assertEqual(s.occurrences(t.when[0], T(2026, 12, 1), T(2027, 2, 2)),
                         [T(2026, 12, 1, 8), T(2027, 1, 1, 8), T(2027, 2, 1, 8)])
        self.assertEqual(s.describe(t), "1st 08:00")
        for bad in ("0th 08:00", "29th 08:00", "31st 08:00"):
            with self.assertRaises(s.BadSchedule, msg=bad):
                s.parse(bad)
        with self.assertRaisesRegex(s.BadSchedule, "an hour apart"):
            s.check(["Sun 22:00", "1st 22:30"])  # only in a month whose 1st is a Sunday

    def test_anything_else_is_refused(self):
        for bad in ("*-*-* 07:30", "Funday 07:00", "25:00", "07:61", "07:30 Mon", "hourly", "", "07:30:15"):
            with self.assertRaises(s.BadSchedule, msg=bad):
                s.parse(bad)

    def test_limits_as_job_schedule(self):
        hourly = [f"{h:02}:00" for h in range(24)]
        self.assertEqual(len(s.check(hourly)), 24)
        with self.assertRaisesRegex(s.BadSchedule, "at most 24"):
            s.check([*hourly, "12:00"])
        with self.assertRaisesRegex(s.BadSchedule, "an hour apart"):
            s.check(["07:00", "07:30"])
        with self.assertRaisesRegex(s.BadSchedule, "an hour apart"):
            s.check(["23:30", "00:10"])  # across midnight
        self.assertEqual(s.check([]), ())


class Due(unittest.TestCase):
    started = T(2026, 12, 19, 22, 0)

    def test_a_time_on_its_minute(self):
        t = job_task("07:30")
        self.assertEqual(s.due(t, T(2026, 12, 20, 7, 30, 1), T(2026, 12, 20, 7, 29, 1), None, self.started), "due")
        self.assertIsNone(s.due(t, T(2026, 12, 20, 7, 31, 1), T(2026, 12, 20, 7, 30, 1), T(2026, 12, 20, 7, 30, 1), self.started))
        self.assertIsNone(s.due(t, T(2026, 12, 20, 7, 29, 1), T(2026, 12, 20, 7, 28, 1), None, self.started))

    def test_only_on_its_days(self):
        t = job_task("Mon,Thu 07:30")  # 2026-12-21 is a Monday
        self.assertIsNone(s.due(t, T(2026, 12, 20, 7, 30, 1), T(2026, 12, 20, 7, 29, 1), None, self.started))
        self.assertEqual(s.due(t, T(2026, 12, 21, 7, 30, 1), T(2026, 12, 21, 7, 29, 1), None, self.started), "due")

    def test_missed_while_down_runs_once_when_back(self):
        t = job_task("02:00")
        back = T(2026, 12, 20, 9, 0, 1)
        self.assertEqual(s.due(t, back, T(2026, 12, 20, 1, 0), T(2026, 12, 19, 2, 0), back), "missed")
        # It ran (last_run now): not again.
        self.assertIsNone(s.due(t, back + D(minutes=1), back, back, back))

    def test_several_missed_times_run_once(self):
        t = job_task("02:00")  # asleep five nights, and twice a day too: one run
        back = T(2026, 12, 25, 9, 0, 1)
        self.assertEqual(s.due(t, back, T(2026, 12, 20, 1, 0), None, back), "missed")
        self.assertIsNone(s.due(t, back + D(minutes=1), back, back, back))
        twice = job_task("07:00", "19:00")
        self.assertEqual(s.due(twice, back, T(2026, 12, 20, 1, 0), None, back), "missed")
        self.assertIsNone(s.due(twice, back + D(minutes=1), back, back, back))

    def test_a_weekly_job_missed_during_a_week_away_still_runs(self):
        t = job_task("Mon 08:00")  # 2026-12-21 is a Monday
        back = T(2026, 12, 27, 20, 0)
        self.assertEqual(s.due(t, back, T(2026, 12, 20, 23, 0), T(2026, 12, 14, 8, 0, 1), back), "missed")

    def test_away_for_weeks_still_one_run(self):
        t = job_task("02:00")  # only the last week counts, and every schedule has a time in it: once
        back = T(2027, 1, 20, 9, 0)
        self.assertEqual(s.due(t, back, T(2026, 12, 20, 23, 0), None, back), "missed")

    def test_not_the_first_time_ever(self):
        t = job_task("02:00")
        self.assertIsNone(s.due(t, T(2026, 12, 20, 9, 0, 1), None, None, T(2026, 12, 20, 9, 0, 1)))

    def test_a_time_already_run_isnt_missed(self):
        t = job_task("02:00")
        back = T(2026, 12, 20, 9, 0, 1)
        self.assertIsNone(s.due(t, back, T(2026, 12, 20, 1, 0), T(2026, 12, 20, 2, 0, 1), back))

    def test_every_few_minutes(self):
        sync = s.TASKS[0]  # every 2 min, the first 1 min after starting
        st = self.started
        self.assertIsNone(s.due(sync, st, None, None, st))
        self.assertEqual(s.due(sync, st + D(minutes=1), st, None, st), "due")
        self.assertIsNone(s.due(sync, st + D(minutes=2), st + D(minutes=1), st + D(minutes=1), st))
        self.assertEqual(s.due(sync, st + D(minutes=3), st + D(minutes=2), st + D(minutes=1), st), "due")
        # A run from before this scheduler started counts as none.
        self.assertIsNone(s.due(sync, st, None, st - D(minutes=1), st))
        # The clock went back an hour (summer time ends): due now, not in an hour.
        self.assertEqual(s.due(sync, st + D(minutes=10), st + D(minutes=70), st + D(minutes=70), st), "due")


class Jobs(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOCHA / "jobs", ignore_errors=True)
        (NOCHA / "jobs").mkdir()

    def test_jobs_and_refused_schedules(self):
        make_job("weather", JOB.format('["07:00"]'), {"prompt.md": "x"})
        make_job("bad", JOB.format('["*-*-* 07:00"]'), {"prompt.md": "x"})
        make_job("off", JOB.format("[]"), {"prompt.md": "x"})
        found, bad = s.job_tasks()
        self.assertEqual([(t.name, t.command) for t in found], [("weather", ["bin/job-run", "weather"])])
        self.assertEqual(list(bad), ["bad"])


class Usage(unittest.TestCase):
    def test_needs_a_mode(self):
        self.assertEqual(subprocess.run([TOOL], capture_output=True, text=True).returncode, 2)
        self.assertEqual(subprocess.run([TOOL, "--shadow"], capture_output=True, text=True).returncode, 2)


class Loop(unittest.TestCase):
    """nocha-scheduler --run goes on while nocha.toml can't be read."""

    def test_a_signed_out_provider_holds_up_no_other(self):
        tool = script("nocha-scheduler")
        now = T(2026, 12, 16, 9, 0)
        lim = {"until": now.timestamp() - 60, "jobs": ["in", "out"], "told": True}
        box = {"limit": lim}
        names = {n: s.Task(n, ["bin/job-run", n], (), job=n) for n in ("in", "out")}
        began = []
        with mock.patch.object(tool.limits, "load", lambda _: lim), mock.patch.object(tool.limits, "changing") as changing, \
                mock.patch.object(tool, "tell"), mock.patch.object(tool, "start", lambda t: began.append(t.name) or True):
            changing.return_value.__enter__.return_value = box
            tool.at_limit(now, names, lambda n: n == "in", "openai")
        self.assertEqual(began, ["in"])
        self.assertEqual(box["limit"]["jobs"], ["out"])

    def test_a_typo_in_the_settings_doesnt_end_it(self):
        tool = script("nocha-scheduler")
        looks = []

        def look(*_):
            looks.append(1)
            if len(looks) == 1:
                raise SystemExit("nocha.toml: bad")
            os.kill(os.getpid(), signal.SIGTERM)
            return {}
        was = signal.getsignal(signal.SIGTERM)
        self.addCleanup(signal.signal, signal.SIGTERM, was)
        with mock.patch.object(tool, "look", look), mock.patch.object(tool.time, "sleep"), \
                mock.patch.object(tool, "tell") as tell, mock.patch.object(tool, "say") as say, \
                mock.patch.dict(os.environ, {"RUN_ALERT": "1"}):
            self.assertEqual(tool.loop(), 0)
        self.assertEqual(len(looks), 2)
        self.assertEqual(tell.call_count, 1)
        self.assertIn(mock.call("nothing is started: nocha.toml: bad"), say.call_args_list)


if __name__ == "__main__":
    unittest.main()
