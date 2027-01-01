"""templates/morning's prepare: due to-dos, and what it needs to catch a loose end once."""
import datetime as dt
import importlib.util
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

from support import CODE, NOTES, make_job

TODAY = dt.date.today()
_spec = importlib.util.spec_from_file_location("morning_weather", CODE / "templates" / "morning" / "weather.py")
weather = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(weather)


class Morning(unittest.TestCase):
    def setUp(self):
        for folder in ("Daily", "Projects", "DMs"):
            shutil.rmtree(NOTES / folder, ignore_errors=True)
            (NOTES / folder).mkdir()
            self.addCleanup(shutil.rmtree, NOTES / folder)
        self.job = make_job("morning", 'label = "Morning"\n[rules]\nread = ["job", "notes"]\n')
        self.data = self.job.dir / "data"
        shutil.rmtree(self.data, ignore_errors=True)
        self.data.mkdir()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = os.path.join(tmp.name, "nocha.db")

    def prepare(self):
        r = subprocess.run([sys.executable, str(CODE / "templates" / "morning" / "prepare")], capture_output=True, text=True,
                           cwd=self.job.dir, env={**os.environ, "JOB_DIR": str(self.job.dir), "NOCHA_DB": self.db})
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_no_city_no_weather(self):
        (self.job.dir / "instructions.md").write_text("<!-- City: Berlin -->\n- Be brief.\n")
        self.assertNotIn("Weather", self.prepare())

    def test_due_todos_from_every_note_but_dms(self):
        (NOTES / "Projects" / "Shed.md").write_text(f"- [ ] order the wood 📅 {TODAY}\n- [ ] paint 📅 {TODAY + dt.timedelta(days=3)}\n")
        (NOTES / "DMs" / "Chat.md").write_text(f"- [ ] a secret 📅 {TODAY}\n")
        out = self.prepare()
        self.assertIn(f"- [ ] order the wood 📅 {TODAY}  (in [[Projects/Shed]])", out)
        self.assertNotIn("paint", out)
        self.assertNotIn("a secret", out)
        self.assertNotIn("DMs/Chat", out)

    def test_only_notes_changed_since_the_watch_list(self):
        old, new = NOTES / "Projects" / "Old.md", NOTES / "Projects" / "New.md"
        for f in (old, new):
            f.write_text("Call the bank\n")
        loops = self.data / "loops.txt"
        loops.write_text("2026-01-02 | call the bank | Projects/Old | said on Monday\n")
        os.utime(loops, (1_800_000_000, 1_800_000_000))
        os.utime(old, (1_799_999_000, 1_799_999_000))
        os.utime(new, (1_800_001_000, 1_800_001_000))
        out = self.prepare()
        self.assertIn("call the bank | Projects/Old | said on Monday", out)
        self.assertIn("- [[Projects/New]]", out)
        self.assertNotIn("- [[Projects/Old]]", out)

    def test_what_it_asked_comes_with_my_answer(self):
        (self.data / "2026-01-02.md").write_text("# ☀️ Friday\n\n🧵 Did you call the bank?\n")
        (self.data / "2026-01-03.md").write_text("# ☀️ Saturday\n\nNothing asked.\n")
        db = sqlite3.connect(self.db)
        db.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, thread_id INTEGER, author TEXT, body TEXT, source TEXT)")
        db.execute("INSERT INTO messages VALUES (1, NULL, 'morning', 'x', 'file:morning/data/2026-01-02.md')")
        db.execute("INSERT INTO messages VALUES (2, 1, 'me', 'Done, drop it', NULL)")
        db.commit()
        db.close()
        out = self.prepare()
        self.assertIn("- 2026-01-02: 🧵 Did you call the bank?\n  I answered: Done, drop it", out)
        self.assertNotIn("Nothing asked", out)


BERLIN = {"name": "Berlin", "country": "Germany", "country_code": "DE", "latitude": 52.5, "longitude": 13.4}
DAILY = {"weather_code": [61], "temperature_2m_min": [1.6], "temperature_2m_max": [6.2], "precipitation_probability_max": [80]}


class Weather(unittest.TestCase):
    """templates/morning/weather.py, without the network."""

    def line(self, name, places, daily=DAILY):
        """What the brief gets; places: what the lookup finds for each name."""
        self.asked = []

        def get(url, **params):
            self.asked.append(params)
            return {"results": places.get(params["name"], [])} if url == weather.GEOCODE else {"daily": daily}

        with mock.patch.object(weather, "get", get):
            return weather.line(name, dt.date(2026, 1, 2))

    def test_the_city_line(self):
        for text, city in (("- City: Santiago, Chile\n- Brief.", "Santiago, Chile"), ("**City:** Berlin", "Berlin"), ("city : Rome.", "Rome"),
                           ("- City:\n- Be brief.", ""), ("- Name the city: always", ""), ("<!-- - City: Berlin -->", "")):
            self.assertEqual(weather.city(text), city, text)

    def test_a_line_for_the_day(self):
        self.assertEqual(self.line("Berlin", {"Berlin": [BERLIN]}), "Berlin, Germany: light rain, 2 to 6°C, 80% chance of rain or snow")
        self.assertEqual((self.asked[1]["start_date"], self.asked[1]["end_date"]), ("2026-01-02", "2026-01-02"))

    def test_the_right_one_of_several(self):
        ontario = {**BERLIN, "name": "London", "country": "Canada", "country_code": "CA"}
        uk = {**BERLIN, "name": "London", "country": "United Kingdom", "country_code": "GB"}
        self.assertTrue(self.line("London, UK", {"London": [ontario, uk]}).startswith("London, United Kingdom: "))
        self.assertIn("No place called", self.line("London, France", {"London": [ontario, uk]}))

    def test_fahrenheit_in_the_united_states(self):
        self.assertIn("°F", self.line("Boston", {"Boston": [{**BERLIN, "country_code": "US"}]}))
        self.assertEqual(self.asked[1]["temperature_unit"], "fahrenheit")

    def test_no_network_or_an_odd_answer_never_stops_the_brief(self):
        with mock.patch.object(weather, "get", side_effect=OSError("down")):
            self.assertIn("leave it out", weather.line("Berlin"))
        self.assertIn("leave it out", self.line("Berlin", {"Berlin": [BERLIN]}, {**DAILY, "temperature_2m_min": [None]}))
        self.assertIn("leave it out", self.line("Berlin", {"Berlin": [BERLIN]}, {}))


if __name__ == "__main__":
    unittest.main()
