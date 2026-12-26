"""The rules Nocha's pages have too (web/src/), on the cases they share: tests/same-rules.json."""
import ipaddress
import json
import pathlib
import sys
import unittest

CODE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(CODE / "lib"))
import checkboxes  # noqa: E402
import jobs  # noqa: E402
import netproxy  # noqa: E402
import scheduler  # noqa: E402
import tags  # noqa: E402

CASES = json.loads((CODE / "tests" / "same-rules.json").read_text())


class SameRules(unittest.TestCase):
    def test_todos(self):
        text, found = CASES["todos"]["text"], CASES["todos"]["found"]
        self.assertEqual([[done, words] for done, words, _ in checkboxes.scan(text)], [f[:2] for f in found])
        self.assertEqual([due for _, due in checkboxes.open_todos(text)], [f[2] for f in found if not f[0]])

    def test_tags(self):
        for text, found in CASES["tags"]:
            self.assertEqual(tags.tags_of(text), found, text)

    def test_schedules(self):
        for entry, days, time, date in CASES["schedules"]["same"]:
            at = scheduler.parse(entry)
            self.assertEqual((sorted(at.days), f"{at.hour:02}:{at.minute:02}", at.date), (days, time, date), entry)
        for entry in CASES["schedules"]["refused"]:
            with self.assertRaises(scheduler.BadSchedule, msg=entry):
                scheduler.parse(entry)

    def test_addresses(self):
        for public in (True, False):
            for a in CASES["addresses"]["public" if public else "private"]:
                self.assertEqual(netproxy.is_public(ipaddress.ip_address(a)), public, a)

    def test_a_schedule_over_several_lines_is_replaced_whole(self):
        text = 'icon = "x"\nschedule = [\n  "07:00", # early\n  "09:00",\n]\npaused = true\n\n[rules]\nweb = true\n'
        self.assertEqual(jobs.with_key(text, "schedule", '["08:00"]'), 'icon = "x"\nschedule = ["08:00"]\npaused = true\n\n[rules]\nweb = true\n')
        self.assertEqual(jobs.with_key(text, "schedule", None), 'icon = "x"\npaused = true\n\n[rules]\nweb = true\n')


if __name__ == "__main__":
    unittest.main()
