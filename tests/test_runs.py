"""lib/runs.py: starting a job now takes only a job's name. Listing, times and real runs: test_builtin.py."""
import unittest
from unittest import mock

from support import make_job
import runs


class Start(unittest.TestCase):
    def test_only_a_job(self):
        make_job("weather", 'label = "Weather"\nicon = "🌦"\nschedule = []\n[rules]\nread = ["job"]\nwrite = ["job:data"]\n',
                 {"prompt.md": "x"})
        with mock.patch.object(runs, "spawn") as spawn:
            runs.start("weather")
            self.assertEqual(spawn.call_args.args[0], "weather")
            self.assertTrue(spawn.call_args.args[1][0].endswith("bin/claude-job"))
            for bad in ("nope", "../weather", ".git"):
                with self.assertRaises(runs.RunsError):
                    runs.start(bad)
            self.assertEqual(spawn.call_count, 1)


if __name__ == "__main__":
    unittest.main()
