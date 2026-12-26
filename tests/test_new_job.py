"""New job's command-line half: job-new --when (days and several times, checked by the scheduler),
job-info (a template's access in plain words) and lib/permissions.py's access."""
import json
import os
import shutil
import subprocess
import unittest

from support import CODE, NOCHA, NOTES
import jobs
import permissions

ENV = dict(os.environ)


def sh(*cmd):
    return subprocess.run([str(c) for c in cmd], capture_output=True, text=True, env=ENV)


class NewJob(unittest.TestCase):
    def tearDown(self):
        for n in ("brief-a", "brief-b"):
            shutil.rmtree(NOCHA / "jobs" / n, ignore_errors=True)

    def test_a_job_of_my_own_gets_its_rules_and_prompt(self):
        (NOCHA / "agents" / "assistant").mkdir(parents=True, exist_ok=True)  # Assistant narrowed: no notes
        (NOCHA / "agents" / "assistant" / "limits.toml").write_text('web = true\nread = ["job"]\nwrite = ["job"]\n')
        label = 'Flats\nmax_minutes = 55'
        r = sh(CODE / "bin/job-new", "--blank", "brief-a", "--label", label, "--no-timer", "--rules",
               '{"web": true, "read": ["notes:Housing"], "write": ["job"]}', "--prompt", "Check flat prices.")
        self.assertNotEqual(r.returncode, 0)  # past Assistant's limits: notes
        self.assertIn("needs more than Assistant allows: reading your notes in Housing/", r.stderr)
        self.assertFalse((NOCHA / "jobs" / "brief-a").exists())
        r = sh(CODE / "bin/job-new", "--blank", "brief-a", "--label", label, "--no-timer", "--rules", '{"web": true}',
               "--prompt", "Check flat prices.")
        self.assertEqual(r.returncode, 0, r.stderr)
        j = jobs.load(NOCHA / "jobs" / "brief-a")
        self.assertEqual((j.label, j.max_minutes, j.rules.web, j.rules.read, j.rules.write), (label, jobs.MAX_MINUTES, True, ["job"], ["job:data"]))
        self.assertTrue((NOCHA / "jobs" / "brief-a" / "prompt.md").read_text().startswith("Check flat prices."))
        self.assertFalse((NOCHA / "jobs" / "brief-a" / "prepare").exists())
        self.assertNotEqual(sh(CODE / "bin/job-new", "brief", "brief-b", "--no-timer", "--rules", "{}").returncode, 0)  # not for a template

    def test_when_sets_the_schedule(self):
        r = sh(CODE / "bin/job-new", "brief", "brief-a", "--when", "Mon..Fri  07:00", "--when", "Sat,Sun 09:30", "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(jobs.load(NOCHA / "jobs" / "brief-a").schedule, ["Mon..Fri 07:00", "Sat,Sun 09:30"])

    def test_a_job_gets_its_own_copy_of_the_template(self):
        r = sh(CODE / "bin/job-new", "daily-review", "brief-a", "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        d = NOCHA / "jobs" / "brief-a"
        self.assertEqual({p.name for p in d.iterdir()}, {"job.toml", "instructions.md", "data", "prompt.md", "prepare", "after", "pages.py", "scripts.txt"})
        self.assertIn("rewrites that daily note", " ".join(a["text"] for a in permissions.access(jobs.load(d))))

    def test_a_label_is_only_a_label(self):
        label = 'a\\"\nmax_minutes = 55\n#'
        r = sh(CODE / "bin/job-new", "brief", "brief-b", "--label", label, "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        j = jobs.load(NOCHA / "jobs" / "brief-b")
        self.assertEqual((j.label, j.max_minutes), (label, jobs.MAX_MINUTES))

    def test_no_web_narrows_the_template_and_there_is_no_way_to_widen_it(self):
        r = sh(CODE / "bin/job-new", "brief", "brief-a", "--no-web", "--no-timer")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(jobs.load(NOCHA / "jobs" / "brief-a").rules.web)
        self.assertNotEqual(sh(CODE / "bin/job-new", "check-in", "brief-b", "--web", "--no-timer").returncode, 0)

    def draft(self, template, web, **more):
        """job-draft with a stand-in for Claude that picks `template` and says whether it needs the web."""
        fake = NOCHA / "fake-claude"
        out = {"structured_output": {"template": template, "label": "L", "icon": "📰", "schedule": [],
                                     "instructions": "i", "web": web, "why": "w", **more}}
        fake.write_text(f"#!/bin/sh\ncat <<'EOF'\n{json.dumps(out)}\nEOF\n")
        fake.chmod(0o755)
        self.addCleanup(fake.unlink, missing_ok=True)
        r = subprocess.run([str(CODE / "bin/job-draft"), "a request"], capture_output=True, text=True,
                           env={**ENV, "CLAUDE_BIN": str(fake)})
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        return out if more else out["web"]

    def test_a_draft_drops_the_web_a_job_doesnt_need_and_never_adds_it(self):
        self.assertTrue(self.draft("brief", True))
        self.assertFalse(self.draft("brief", False))
        self.assertFalse(self.draft("check-in", True))  # check-in has no web: a draft can't give it one

    def test_a_draft_gets_what_the_request_needs_and_says_the_risk(self):
        if not (NOTES / "People").exists():
            (NOTES / "People").mkdir()
            self.addCleanup((NOTES / "People").rmdir)
        custom = {"prompt": "p", "notes_read": ["People", "Nowhere"], "notes_write": [], "commands": []}
        out = self.draft("custom", True, **custom)["custom"]
        self.assertEqual((out["rules"]["web"], out["rules"]["read"]), (True, ["job", "notes:People"]))
        self.assertIn("People/", " ".join(a["text"] for a in out["access"] if a["wide"]))
        self.assertFalse([a for a in self.draft("custom", False, **custom)["custom"]["access"] if a["wide"]])
        out = self.draft("custom", True, **{**custom, "notes_read": ["*"], "calendar": True})["custom"]
        self.assertEqual((out["rules"]["read"], out["rules"]["calendar"]), (["job", "notes"], True))
        self.assertIn("all your notes and your calendar", out["access"][-1]["text"])

    def test_when_refuses_what_the_scheduler_would(self):
        for when in (["07:00", "07:30"], ["soon"], [*(f"{h}:00" for h in range(24)), "12:00"]):
            r = sh(CODE / "bin/job-new", "brief", "brief-b", *[a for w in when for a in ("--when", w)], "--no-timer")
            self.assertNotEqual(r.returncode, 0, when)
            self.assertIn("--when", r.stderr)
            self.assertFalse((NOCHA / "jobs" / "brief-b").exists())

    def test_access_says_what_the_templates_scripts_do(self):
        j = jobs.load(jobs.TEMPLATES / "daily-review")
        self.assertIn("rewrites that daily note", " ".join(a["text"] for a in permissions.access(j) if a["wide"]))

    def test_access_in_plain_words(self):
        out = {t["name"]: t for t in json.loads(sh(CODE / "bin/job-info", "--templates").stdout)}
        self.assertEqual([a["text"] for a in out["brief"]["access"]],
                         ["Can read: its own folder", "Can write: its results", "Can search and read the web", "Runs no commands", "Can keep notes of its own, in its channel’s folder"])
        self.assertFalse(out["brief"]["wide"])
        self.assertFalse(out["study"]["wide"])  # only Study/
        self.assertTrue(out["check-in"]["wide"])  # reads all your notes

    def test_shell_is_wide(self):
        j = jobs.load(jobs.TEMPLATES / "brief")
        j.rules.shell = True
        wide = [a for a in permissions.access(j) if a["wide"]]
        self.assertEqual(len(wide), 1)
        self.assertIn("any command", wide[0]["text"])


if __name__ == "__main__":
    unittest.main()
