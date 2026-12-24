"""Jobs that post in General (`post = "general"`): one channel for several, each post still its job's."""
import shutil
import unittest

from support import NOTES, make_job
import jobs
import nocha_client

TOML = 'label = "{}"\nicon = "📚"\npost = "general"\n[rules]\nread = ["job"]\nwrite = ["job:data"]\n'


class General(unittest.TestCase):
    def setUp(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", True)
        shutil.rmtree(NOTES / "Jobs", ignore_errors=True)

    def test_two_jobs_one_channel_their_own_notes(self):
        sent = []
        for name, label in (("picks", "Picks"), ("morning", "Morning")):
            job = make_job(name, TOML.format(label), {"data/2026-12-24.md": "Hello\n"})
            self.assertEqual(job.channel_name, "general")
            self.assertEqual(nocha_client.result_files(name), [job.dir / "data" / "2026-12-24.md"])
            sent.append(nocha_client.result_message(name, job.dir / "data" / "2026-12-24.md", {"claudeSession": "s"}))
        self.assertEqual({m["channel"] for m in sent}, {"general"})
        self.assertEqual([m["note"] for m in sent], ["2026-12-24 picks", "2026-12-24 morning"])
        self.assertEqual([m["authorName"] for m in sent], ["Picks", "Morning"])
        self.assertEqual(sent[0]["meta"], {"job": "picks", "claudeSession": "s"})
        self.assertEqual(sent[0]["channelInfo"]["label"], "General")

    def test_its_notes_folder(self):
        job = make_job("picks", TOML.format("Picks"))
        jobs.make_home_notes(job)
        self.assertEqual(jobs.home_notes(job), NOTES / "Jobs" / "General" / "Notes" / "picks")
        self.assertIn("channel: general", (NOTES / "Jobs" / "General" / ".channel").read_text())
        # One that had a channel keeps the notes it has.
        old = NOTES / "Jobs" / "Picks"
        old.mkdir()
        (old / ".channel").write_text("channel: picks\n")
        self.assertEqual(jobs.home_notes(job), old / "Notes")


if __name__ == "__main__":
    unittest.main()
