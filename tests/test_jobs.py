"""lib/jobs.py: a job's job.toml read and checked, and its rules turned into permissions."""
import os
import pathlib
import tempfile
import re
import subprocess
import sys
import unittest

from support import CODE, NOCHA, NOTES, git, jobs, make_job
import gallery  # noqa: E402
import permissions  # noqa: E402


class Reading(unittest.TestCase):
    def test_a_full_job(self):
        j = make_job("football", '''
label = "Football"
icon = "⚽"
schedule = ["07:30", "Sat 10:00"]
[rules]
web = true
read = ["job", "notes:Sport"]
write = ["job:data"]
commands = ["video-search"]
''')
        self.assertEqual((j.label, j.icon, j.schedule, j.post, j.template), ("Football", "⚽", ["07:30", "Sat 10:00"], {"kind": "channel"}, None))
        self.assertEqual(j.channel_name, "football")
        self.assertEqual(j.rules.commands, ["video-search"])

    def test_defaults(self):
        j = make_job("plain", "")
        self.assertEqual((j.label, j.icon, j.schedule, j.post), ("plain", "🤖", [], {"kind": "channel"}))
        # Empty rules: nothing but the notes folder every job with a channel has (test_home_notes).
        self.assertEqual(permissions.tool_rules(make_job("quiet", 'post = "none"\n[rules]\n')), ([], []))

    def test_one_that_posted_in_general_has_its_own_channel(self):
        j = make_job("recap", 'label = "Weekly recap"\npost = "general"\n')
        self.assertEqual((j.post, j.channel_name), ({"kind": "channel"}, "weekly-recap"))

    def test_a_reply_under_a_note(self):
        j = make_job("review", 'label = "Daily review"\npost = { thread = "daily", under = "Daily/{date}" }\n')
        self.assertEqual(j.post, {"kind": "thread", "channel": "daily", "under": "Daily/{date}"})
        self.assertEqual(j.channel_name, "daily-review")

    def test_daily_in_a_reply_under_is_the_daily_folder(self):
        j = make_job("check", 'label = "Check"\npost = { thread = "daily", under = "{daily}/{date}" }\n')
        self.assertEqual(j.post["under"], f"{jobs.FOLDERS['daily']}/{{date}}")

    def test_refuses_what_it_cant_read(self):
        cases = [
            ('colour = "red"', "unknown key colour"),
            ('schedule = "07:30"', "schedule is a list of times"),
            ('post = "email"', 'post is "channel", "none"'),
            ('template = "../study"', "template is a template's name"),
            ('[rules]\nwrite = ["job:pages.py"]', "the job's own setup"),
            ('[rules]\nweb = "yes"', "rules.web is true or false"),
            ('[rules]\nwrite = "job:data"', "rules.write is a list of text"),
            ('[rules]\nnetwork = true', "[rules] holds only"),
            ('[rules]\nwrite = ["job:../other"]', "isn't a place"),
            ('[rules]\nread = ["home"]', "isn't a place"),
            ('label = ', "job.toml"),
        ]
        for text, says in cases:
            with self.subTest(text=text):
                make_job("bad", text, load=False)
                with self.assertRaisesRegex(jobs.JobError, re.escape(says)):
                    jobs.load("bad")

    def test_only_folders_with_a_job_toml_are_jobs(self):
        (jobs.JOBS / "notes-only").mkdir(exist_ok=True)
        self.assertFalse(jobs.is_job(jobs.JOBS / "notes-only"))
        for name in ("notes-only", "../nocha", "Upper", ""):
            with self.subTest(name=name), self.assertRaises(jobs.JobError):
                jobs.load(name)


class Templates(unittest.TestCase):
    def test_a_job_never_uses_its_templates_files(self):
        self.assertIsNone(make_job("study-x", 'template = "study"\n').file("prompt.md"))
        self.assertEqual(make_job("study-y", 'template = "gone"\n', {"prompt.md": "Mine."}).template, "gone")  # it outlives it

    def test_every_template_is_copied_whole_and_its_scripts_run_from_the_job(self):
        for t in gallery.templates():
            with self.subTest(template=t):
                d = make_job("copied", f'template = "{t}"\n', load=False)
                gallery.copy_template(t, d)
                src = CODE / "templates" / t
                for f in src.iterdir():
                    if f.name not in gallery.NOT_COPIED:
                        self.assertEqual((d / f.name).read_bytes(), f.read_bytes())
                        self.assertFalse((d / f.name).is_symlink())
                for n in ("prepare", "after"):
                    if (d / n).exists():
                        self.assertTrue(os.access(d / n, os.X_OK))
                        # Loaded, not run (its name isn't __main__) unless it has no main: then exit 0 or 10 will do.
                        r = subprocess.run([sys.executable, "-c", "import runpy, sys; sys.path.insert(0, '.'); runpy.run_path(sys.argv[1], run_name='x')",
                                            str(d / n)], cwd=d, capture_output=True, text=True,
                                           env={**os.environ, "NOCHA_CODE": str(CODE), "JOB_DIR": str(d), "JOB_NAME": "copied"})
                        self.assertIn(r.returncode, (0, 10), r.stderr)

    def test_older_jobs_get_their_own_copies_once(self):
        mark = NOCHA / gallery.COPIED_MARK
        self.addCleanup(mark.unlink, missing_ok=True)
        old = make_job("old-review", 'template = "daily-review"\n', {"prompt.md": "Mine.", "prepare": "#!/bin/sh\n"}, load=False)
        gone = make_job("old-gone", 'template = "gone"\n', {"prompt.md": "Mine."}, load=False)
        r = subprocess.run([str(CODE / "bin/job-own-copies")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((old / "prompt.md").read_text(), "Mine.")
        self.assertEqual((old / "prepare").read_text(), "#!/bin/sh\n")
        self.assertTrue((old / "after").is_file() and (old / "pages.py").is_file())
        self.assertFalse((old / "scripts.txt").exists())  # it speaks for the template's prepare, not this one
        self.assertEqual(sorted(p.name for p in gone.iterdir()), ["job.toml", "prompt.md"])
        self.assertIn("jobs/old-review/after", git("ls-files"))
        (old / "after").unlink()
        self.assertEqual(subprocess.run([str(CODE / "bin/job-own-copies")], capture_output=True, text=True).stdout, "")
        self.assertFalse((old / "after").exists())  # taken out by me: it stays out

    def test_a_reply_may_change_only_the_jobs_own_files(self):
        own = make_job("study-x", 'template = "study"\n', {"prompt.md": "x", "instructions.md": "Go slow.", "prepare": "x", "pages.py": "x"})
        self.assertEqual([p.name for p in own.editable()], ["prompt.md", "instructions.md", "job.toml"])  # never its scripts
        linked = make_job("linked", "", {"elsewhere.md": "x"})
        os.symlink(linked.dir / "elsewhere.md", linked.dir / "prompt.md")
        self.assertEqual([p.name for p in jobs.load("linked").editable()], ["job.toml"])

    def test_instructions_leave_out_comments(self):
        j = make_job("ins", "", {"instructions.md": "<!-- how to write these -->\nBe brief.\n"})
        self.assertEqual(jobs.instructions(j), "Be brief.")
        self.assertIn("Be brief.", jobs.instructions_block(j))
        block = jobs.instructions_block(make_job("none", ""))
        self.assertNotIn("standing instructions", block)
        self.assertIn(jobs.soul(jobs.load_agent(jobs.DEFAULT_AGENT)), block)  # Nocha's own soul, with nothing of mine


class Gallery(unittest.TestCase):
    """templates/gallery.toml: good first jobs, each a template with its instructions chosen."""

    def test_every_shipped_idea_is_right(self):
        ideas = gallery.gallery()
        self.assertGreaterEqual(len(ideas), 6)
        for i in ideas:
            self.assertIn(i["template"], gallery.templates())
            if i["ask"]:
                self.assertTrue(i["example"], i["id"])  # the field's placeholder
                made = gallery.from_idea(i, i["example"])
                self.assertNotIn("{answer}", made["label"] + made["instructions"])
                self.assertLessEqual(len(made["label"]), 60)

    def test_an_answer_fills_the_label_and_instructions(self):
        idea = next(i for i in gallery.gallery() if i["id"] == "your-team")
        made = gallery.from_idea(idea, "  Arsenal \n")
        self.assertEqual(made["label"], "Arsenal")
        self.assertTrue(made["instructions"].startswith("- Arsenal: the last result"))
        with self.assertRaisesRegex(jobs.JobError, "Your team"):
            gallery.from_idea(idea, " ")

    def test_a_wrong_idea_is_refused(self):
        old = gallery.GALLERY
        bad = {
            "no template": 'template = "nope"',
            "isn't a time": 'schedule = ["7am"]',
            "go together": 'ask = ""',
        }
        try:
            for why, line in bad.items():
                key = line.split(" =")[0]
                good = {"id": '"x"', "title": '"X"', "template": '"brief"', "icon": '"x"', "label": '"{answer}"', "line": '"x"',
                        "schedule": '["07:00"]', "ask": '"City"', "instructions": '"{answer}"'}
                good[key] = line.split("= ", 1)[1]
                f = pathlib.Path(tempfile.mkdtemp()) / "gallery.toml"
                f.write_text("[[idea]]\n" + "\n".join(f"{k} = {v}" for k, v in good.items()) + "\n")
                gallery.GALLERY = f
                with self.assertRaisesRegex(jobs.JobError, why):
                    gallery.gallery()
        finally:
            gallery.GALLERY = old


class Rules(unittest.TestCase):
    def test_rules_become_permissions_with_full_paths(self):
        j = make_job("p", '''[rules]
web = true
agents = true
read = ["job", "notes:Topics"]
write = ["job:data", "notes:Study"]
commands = ["note", "git log"]
''')
        allow, deny = permissions.tool_rules(j)
        self.assertEqual(deny, [])
        for rule in ["WebSearch", "WebFetch", "Agent", "Glob", "Grep",
                     f"Read(/{j.dir}/**)", f"Read(/{NOTES}/Topics/**)",
                     f"Edit(/{j.dir}/data/**)", f"Edit(/{NOTES}/Study/**)",
                     f"Bash({CODE}/bin/note:*)", "Bash(git log:*)"]:
            self.assertIn(rule, allow)
        self.assertNotIn("Bash", allow)

    def test_shell_allows_any_command(self):
        allow, _ = permissions.tool_rules(make_job("sh", '[rules]\nshell = true\ncommands = ["x"]\n'))
        self.assertIn("Bash", allow)
        self.assertFalse(any(r.startswith("Bash(") for r in allow))

    def test_write_places(self):
        j = make_job("w", 'post = "none"\n[rules]\nwrite = ["job:data", "job:scratch", "notes:Study", "job"]\n')
        self.assertEqual(permissions.writable(j), [j.dir / "data", j.dir / "scratch", NOTES / "Study", j.dir])
        self.assertEqual(permissions.notes_places(j), [NOTES / "Study"])  # where its changes are its own (Nocha's note Changes)
        self.assertEqual(permissions.work_places(j), [j.dir / "scratch"])  # a reply may use these; not data/, not the folder

    def test_a_run_cant_be_given_its_own_setup_to_write(self):
        for place in ("job:prepare", "job:after", "job:scripts", "job:scripts/x", "job:prompt.md", "job:job.toml"):
            d = make_job("own", f'[rules]\nwrite = ["{place}"]\n', load=False)
            with self.assertRaisesRegex(jobs.JobError, "the job's own setup"):
                jobs.load(d.name)

    def test_a_place_in_the_daily_notes_folder_whatever_its_called(self):
        old = dict(jobs.FOLDERS)
        try:
            jobs.FOLDERS["daily"] = "Journal/Days"
            j = make_job("days", 'post = "none"\n[rules]\nwrite = ["notes:{daily}"]\n')
            self.assertEqual(permissions.writable(j), [NOTES / "Journal" / "Days"])
            self.assertEqual(permissions.place_words("notes:{daily}"), "your notes in Journal/Days/")
        finally:
            jobs.FOLDERS.clear()
            jobs.FOLDERS.update(old)

    def test_journal_names_the_daily_channel(self):
        j = make_job("jour", 'post = { thread = "journal", under = "{daily}/{date}" }\n')
        self.assertEqual(j.post["channel"], "daily")

    def test_a_place_a_link_takes_elsewhere_is_refused(self):
        import shutil
        j = make_job("linked", 'post = "none"\n[rules]\nwrite = ["job:data", "notes:Linked"]\nread = ["notes:Linked"]\n')
        (j.dir / "data").mkdir(exist_ok=True)
        (NOTES / "Linked").symlink_to(j.dir.parent)
        try:
            for f in (permissions.writable, permissions.readable):
                with self.assertRaisesRegex(jobs.JobError, "is a link"):
                    f(j)
            (NOTES / "Linked").unlink()
            (NOTES / "Linked").mkdir()
            self.assertEqual(permissions.writable(j), [j.dir / "data", NOTES / "Linked"])
        finally:
            if (NOTES / "Linked").is_symlink():
                (NOTES / "Linked").unlink()
            shutil.rmtree(NOTES / "Linked", ignore_errors=True)

    def test_a_reply_may_change_only_the_schedule_of_job_toml(self):
        a = '[rules]\nweb = true\n'
        self.assertEqual(jobs.without_schedule('schedule = ["07:30"]\n' + a), jobs.without_schedule('schedule = ["09:00"]\n' + a))
        self.assertNotEqual(jobs.without_schedule(a), jobs.without_schedule('[rules]\nweb = false\n'))


class Folders(unittest.TestCase):
    """nocha.toml's [folders]: the vault's folders with a meaning, checked, with the defaults for the rest."""

    def setUp(self):
        self.before = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, self.before)

    def folders(self, toml):
        jobs.SETTINGS.write_text(self.before.split("[folders]")[0] + "[folders]\n" + toml)
        return {**jobs.DEFAULT_FOLDERS, **jobs.settings().get("folders", {})}

    def test_defaults(self):
        self.assertEqual(jobs.FOLDERS, {"daily": "Daily", "daily_template": "Templates/Daily", "jobs": "Jobs",
                                       "dms": "DMs", "attachments": "Attachments", "reading": "Reading"})

    def test_the_daily_folder_when_the_settings_dont_say(self):
        def folder_of(vault):
            os.environ.pop("NOCHA_DAILY", None)  # what was found before
            return jobs.daily_setup(vault, {})["folder"]
        with tempfile.TemporaryDirectory() as d:
            vault = pathlib.Path(d)
            self.assertEqual(folder_of(vault), "Journal")
            (vault / "Daily").mkdir()
            self.assertEqual(folder_of(vault), "Journal")  # no daily notes in it
            (vault / "Daily" / "2026-12-23.md").write_text("x")
            self.assertEqual(folder_of(vault), "Daily")
            obsidian = vault / ".obsidian" / "daily-notes.json"
            obsidian.parent.mkdir()
            for text, folder in (('{"folder": "Notes/Days/"}', "Notes/Days"), ('{"folder": ""}', "Daily"),
                                 ('{"folder": "../out"}', "Daily"), ('[]', "Daily"), ('not json', "Daily")):
                obsidian.write_text(text)
                self.assertEqual(folder_of(vault), folder, text)

    def test_an_install_that_doesnt_say_where_daily_notes_go(self):
        with tempfile.TemporaryDirectory() as d:
            (pathlib.Path(d) / "nocha.toml").write_text(f'notes = "{d}/vault"\n')
            out = subprocess.run([CODE / "bin" / "nocha-config", "folders"], env={**os.environ, "NOCHA_HOME": d},
                                 capture_output=True, text=True, check=True).stdout
            self.assertIn('"daily": "Journal"', out)

    def test_some_set(self):
        self.assertEqual(self.folders('daily = "Journal/Days"\n'),
                         {**jobs.DEFAULT_FOLDERS, "daily": "Journal/Days"})

    def test_refuses_what_isnt_a_folder_in_the_vault(self):
        for toml in ('daily = "/abs"\n', 'daily = "../out"\n', 'jobs = ""\n', 'jobs = ".hidden"\n',
                     'daily = 3\n', 'inbox = "In"\n'):
            with self.subTest(toml=toml), self.assertRaises(SystemExit):
                self.folders(toml)

    def test_dms_not_in_a_channels_folder(self):
        for toml in ('dms = "Journal/DMs"\n', 'dms = "journal"\n', 'daily = "Log"\ndms = "Log/DMs"\n'):
            with self.subTest(toml=toml), self.assertRaises(SystemExit):
                self.folders(toml)
        self.assertEqual(self.folders('dms = "Agents/DMs"\n')["dms"], "Agents/DMs")
        self.assertEqual(self.folders('dms = "ClaudeDMs"\n')["dms"], "ClaudeDMs")



class Reply(unittest.TestCase):
    """nocha.toml's `reply`: what answers replies in threads (bin/nocha-reply unless it says otherwise)."""

    def test_default_is_this_repos_nocha_reply(self):
        self.assertEqual(jobs.REPLY, str(CODE / "bin" / "nocha-reply"))

    def test_must_be_text(self):
        before = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, before)
        jobs.SETTINGS.write_text(before + "reply = false\n")
        with self.assertRaises(SystemExit):
            jobs.settings()



class Voice(unittest.TestCase):
    """nocha.toml's [voice]: to-do words, price and keywords note, checked, with the defaults for the rest."""

    def setUp(self):
        self.before = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, self.before)

    def test_defaults(self):
        self.assertEqual(jobs.VOICE, {"task_words": ["task"], "price_per_hour": 0.18, "keywords": "Voice/Keywords", "languages": ["English"], "provider": ""})

    def test_some_set(self):
        jobs.SETTINGS.write_text(self.before + '[voice]\ntask_words = ["task", "todo"]\nprice_per_hour = 0\n')
        self.assertEqual(jobs.settings()["voice"], {"task_words": ["task", "todo"], "price_per_hour": 0})

    def test_refuses_what_it_cant_use(self):
        for toml in ('task_words = "task"\n', 'task_words = [""]\n', 'price_per_hour = -1\n',
                     'price_per_hour = "free"\n', 'keywords = 3\n', 'language = "es"\n', 'provider = 3\n', 'languages = []\n', 'languages = "English"\n'):
            with self.subTest(toml=toml), self.assertRaises(SystemExit):
                jobs.SETTINGS.write_text(self.before + "[voice]\n" + toml)
                jobs.settings()

if __name__ == "__main__":
    unittest.main()
