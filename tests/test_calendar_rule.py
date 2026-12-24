"""The calendar rule: within an agent's limits, shown with the rest, and a risk said with the web."""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "lib"))
import jobs  # noqa: E402


class CalendarRule(unittest.TestCase):
    def test_past_limits_and_widened(self):
        rules = jobs.Rules(calendar=True)
        self.assertEqual(jobs.beyond(rules, jobs.Rules()), ["your calendar"])
        self.assertTrue(jobs.widened(jobs.Rules(), rules).calendar)
        self.assertIn("calendar = true", jobs.limits_toml(rules))
        self.assertNotIn("calendar", jobs.limits_toml(jobs.Rules()))
        self.assertTrue(any("calendar" in a["text"] for a in jobs.access_of(rules)))

    def test_with_the_web_the_risk_is_said(self):
        job = jobs.from_manifest(jobs.JOBS / "x", 'label = "X"\nicon = "x"\nschedule = []\n[rules]\nweb = true\ncalendar = true\n')
        self.assertIn("your calendar", jobs.risk(job.rules))


if __name__ == "__main__":
    unittest.main()
