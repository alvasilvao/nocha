"""lib/permissions.py's notes folder of each job: Notes/ in its channel's folder."""
import shutil
import unittest

from support import NOTES, make_job
import jobs
import permissions


class HomeNotes(unittest.TestCase):
    def test_in_the_channels_folder_which_is_tagged_before_the_first_post(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", ignore_errors=True)
        (NOTES / "Jobs" / "Home").mkdir(parents=True)  # someone's: not this job's
        job = make_job("home-job", 'label = "Home"\n[rules]\nread = ["job"]\n')
        permissions.make_home_notes(job)
        home = NOTES / "Jobs" / "Home 2" / "Notes"
        self.assertTrue(home.is_dir())
        self.assertIn("channel: home-job", (home.parent / ".channel").read_text())
        self.assertIn(home, permissions.writable(job))
        self.assertIn(f"Edit(/{home}/**)", permissions.claude_rules(job)[0])
        # Moved by hand: the tag says where it is.
        home.parent.rename(NOTES / "Jobs" / "Elsewhere")
        self.assertEqual(permissions.home_notes(job), NOTES / "Jobs" / "Elsewhere" / "Notes")

    def test_another_jobs_tag_doesnt_take_its_notes(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", ignore_errors=True)
        self.addCleanup(shutil.rmtree, NOTES / "Area", ignore_errors=True)
        rules = '[rules]\nread = ["job"]\n'
        victim, web = make_job("victim", 'label = "Victim"\n' + rules), make_job("a-web", 'label = "A web"\n' + rules)
        permissions.make_home_notes(web)
        # In its own Notes/, before the other has a folder (and first by name).
        planted = permissions.home_notes(web) / "x"
        planted.mkdir()
        (planted / ".channel").write_text("channel: victim\n")
        self.assertEqual(permissions.home_notes(victim), NOTES / "Jobs" / "Victim" / "Notes")
        permissions.make_home_notes(victim)
        self.assertEqual(permissions.home_notes(victim), NOTES / "Jobs" / "Victim" / "Notes")
        # In a folder it may write that's in no channel: that job is refused, no other.
        (NOTES / "Area").mkdir()
        (NOTES / "Area" / ".channel").write_text("channel: victim\n")
        with self.assertRaisesRegex(jobs.JobError, "Area and Jobs/Victim"):
            permissions.home_notes(victim)
        self.assertEqual(permissions.home_notes(web), NOTES / "Jobs" / "A web" / "Notes")

    def test_a_link_is_refused(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", ignore_errors=True)
        job = make_job("linked", 'label = "Linked"\n[rules]\nread = ["job"]\n')
        folder = NOTES / "Jobs" / "Linked"
        folder.mkdir(parents=True)
        (folder / ".channel").write_text("channel: linked\n")
        (folder / "Notes").symlink_to("/tmp")
        with self.assertRaisesRegex(jobs.JobError, "is a link"):
            permissions.make_home_notes(job)


if __name__ == "__main__":
    unittest.main()
