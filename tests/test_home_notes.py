"""lib/jobs.py's notes folder of each job: Notes/ in its channel's folder."""
import shutil
import unittest

from support import NOTES, make_job
import jobs


class HomeNotes(unittest.TestCase):
    def test_in_the_channels_folder_which_is_tagged_before_the_first_post(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", ignore_errors=True)
        (NOTES / "Jobs" / "Home").mkdir(parents=True)  # someone's: not this job's
        job = make_job("home-job", 'label = "Home"\n[rules]\nread = ["job"]\n')
        jobs.make_home_notes(job)
        home = NOTES / "Jobs" / "Home 2" / "Notes"
        self.assertTrue(home.is_dir())
        self.assertIn("channel: home-job", (home.parent / ".channel").read_text())
        self.assertIn(home, jobs.writable(job))
        self.assertIn(f"Edit(/{home}/**)", jobs.permissions(job)[0])
        # Moved by hand: the tag says where it is.
        home.parent.rename(NOTES / "Jobs" / "Elsewhere")
        self.assertEqual(jobs.home_notes(job), NOTES / "Jobs" / "Elsewhere" / "Notes")

    def test_a_link_is_refused(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", ignore_errors=True)
        job = make_job("linked", 'label = "Linked"\n[rules]\nread = ["job"]\n')
        folder = NOTES / "Jobs" / "Linked"
        folder.mkdir(parents=True)
        (folder / ".channel").write_text("channel: linked\n")
        (folder / "Notes").symlink_to("/tmp")
        with self.assertRaisesRegex(jobs.JobError, "is a link"):
            jobs.make_home_notes(job)


if __name__ == "__main__":
    unittest.main()
