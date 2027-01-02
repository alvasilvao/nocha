"""Agents (lib/agents.py, bin/agent): every job belongs to one, the default agent without `agent`; their
standing instructions come before a job's own; the Agents page's changes are checked and committed."""
import json
import shutil
import sqlite3
import subprocess
import unittest

from support import CODE, NOCHA, NOTES, git, jobs, make_job, nocha_client, script
import access  # noqa: E402
import agents  # noqa: E402
import permissions  # noqa: E402
import reply_prompt  # noqa: E402

AGENT = CODE / "bin" / "agent"


def agent(*args):
    return subprocess.run([str(AGENT), *args], capture_output=True, text=True)


def make_agent(agent_id, toml='label = "Tutor"\nicon = "🎓"\nabout = "Teaches me"\n', instructions=None, load=True):
    d = NOCHA / "agents" / agent_id
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    (d / "agent.toml").write_text(toml)
    if instructions is not None:
        (d / "instructions.md").write_text(instructions)
    return agents.load_agent(agent_id) if load else d


def clean():
    shutil.rmtree(NOCHA / "agents", ignore_errors=True)
    shutil.rmtree(NOCHA / "state/dm", ignore_errors=True)
    for d in (NOCHA / "jobs").iterdir():
        shutil.rmtree(d)


def limits(agent_id, text):
    d = NOCHA / "agents" / agent_id
    d.mkdir(parents=True, exist_ok=True)
    (d / "limits.toml").write_text(text)


class EditAndDelete(unittest.TestCase):
    def tearDown(self):
        clean()
        shutil.rmtree(NOCHA / "state" / "deleted-jobs", ignore_errors=True)

    def test_a_job_is_renamed_and_told_what_to_do_without_touching_its_rules(self):
        make_job("weather", 'label = "Weather"\nicon = "🌦"\n[rules]\nweb = true\n',
                 {"prompt.md": "Old.\n", "instructions.md": "<!-- mine -->\n"})
        r = agent("job-edit", "weather", "--label", "Sky", "--icon", "☀️", "--instructions", "Short.", "--prompt", "New.")
        self.assertEqual(r.returncode, 0, r.stderr)
        job = jobs.load("weather")
        self.assertEqual((job.label, job.icon, job.rules.web, jobs.instructions(job)), ("Sky", "☀️", True, "Short."))
        d = NOCHA / "jobs" / "weather"
        self.assertEqual((d / "prompt.md").read_text(), "New.\n")
        self.assertTrue((d / "instructions.md").read_text().startswith("<!-- mine -->\n"))

    def test_a_refused_edit_writes_nothing(self):
        make_job("weather", 'label = "Weather"\n', {"prompt.md": "Old.\n"})
        r = agent("job-edit", "weather", "--label", "Sky", "--prompt", "  ")
        self.assertEqual(r.returncode, 1)
        self.assertEqual(jobs.load("weather").label, "Weather")

    def test_a_study_topic_is_renamed_only_with_its_notes(self):
        make_job("study-rust", 'label = "Rust"\ntemplate = "study"\n')
        r = agent("job-edit", "study-rust", "--label", "Ferris")
        self.assertEqual(r.returncode, 1)
        self.assertIn("Agents page", r.stderr)
        r = agent("job-edit", "study-rust", "--label", "Ferris", "--check")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(jobs.load("study-rust").label, "Rust")
        self.assertEqual(agent("job-edit", "study-rust", "--label", "a/b", "--check").returncode, 1)
        note = jobs.NOTES / "Study" / "Go.md"
        note.parent.mkdir(parents=True, exist_ok=True)
        note.write_text("Mine.\n")
        self.addCleanup(note.unlink)
        r = agent("job-edit", "study-rust", "--label", "go", "--check")
        self.assertIn("already has notes", r.stderr)
        r = agent("job-edit", "study-rust", "--label", "Ferris", "--moves-notes")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(jobs.load("study-rust").label, "Ferris")

    def test_a_deleted_job_is_gone_but_kept(self):
        make_job("weather", 'label = "Weather"\n', {"prompt.md": "Do.\n"})
        r = agent("job-delete", "weather")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse((NOCHA / "jobs" / "weather").exists())
        kept = NOCHA / json.loads(r.stdout)["kept"]
        self.assertEqual((kept / "prompt.md").read_text(), "Do.\n")
        self.assertEqual(agent("job-delete", "weather").returncode, 1)
        self.assertEqual(agent("job-delete", "../agents").returncode, 1)


class Limits(unittest.TestCase):
    """What an agent can reach is its jobs' too; one with [rules] may have less, never more."""

    def tearDown(self):
        clean()

    def test_without_limits_a_new_agent_has_the_web_and_its_jobs_folders(self):
        make_agent("tutor")
        lim = agents.limits(agents.load_agent("tutor"))
        self.assertEqual((lim.web, lim.read, lim.write, lim.commands, lim.shell), (True, ["job"], ["job"], [], False))
        make_job("brief", 'agent = "tutor"\n[rules]\nweb = true\nread = ["job"]\nwrite = ["job:data"]\n', fit=False)

    def test_a_job_without_rules_can_do_what_its_agent_can(self):
        make_agent("tutor")
        limits("tutor", 'web = true\nread = ["job", "notes:Study"]\nwrite = ["job", "notes:Study"]\ncommands = ["cargo"]\n')
        j = make_job("rust", 'agent = "tutor"\n', fit=False)
        self.assertEqual((j.rules.web, j.rules.read, j.rules.write, j.rules.commands),
                         (True, ["job", "notes:Study"], ["job:data", "notes:Study"], ["cargo"]))  # never its whole folder: prepare imports from it
        limits("tutor", 'read = ["job"]\nwrite = ["job"]\n')
        self.assertFalse(jobs.load("rust").rules.web)  # read fresh

    def test_a_job_goes_without_what_its_agent_doesnt_have(self):
        make_agent("tutor")
        j = make_job("diary", 'agent = "tutor"\n[rules]\nweb = true\nread = ["job", "notes:Daily"]\n', fit=False)
        self.assertEqual((j.rules.web, j.rules.read, j.held), (True, ["job"], ("reading your notes in Daily/",)))
        self.assertIn("Goes without what its agent doesn’t have: reading your notes in Daily/", [x["text"] for x in permissions.access(j)])

    def test_a_script_that_needs_the_web_doesnt_run_without_it(self):
        make_agent("tutor")
        limits("tutor", 'read = ["job"]\nwrite = ["job"]\n')
        make_job("w", 'agent = "tutor"\ngather = "web"\n[rules]\nweb = true\n', {"gather.py": "print(1)\n"}, load=False, fit=False)
        with self.assertRaisesRegex(jobs.JobError, "uses the web, which tutor doesn't have"):
            jobs.load("w")

    def test_within_is_what_both_have(self):
        R = permissions.Rules
        lim = R(web=True, read=["job", "notes:Study"], write=["job", "notes:Study"], commands=["cargo"])
        fits = R(web=True, read=["notes:Study/Rust"], write=["job:scratch", "notes:Study"], commands=["cargo test"])
        self.assertEqual((permissions.beyond(fits, lim), permissions.within(fits, lim)), ([], fits))
        for rules, says, left in ((R(read=["notes"]), "reading all your notes", R(read=["notes:Study"])),
                                  (R(write=["notes:Daily"]), "writing your notes in Daily/", R()),
                                  (R(write=["notes"]), "writing all your notes", R(write=["notes:Study"])),
                                  (R(commands=["rustc", "cargo"]), "running rustc", R(commands=["cargo"])),
                                  (R(shell=True), "any command", R(commands=["cargo"])),
                                  (R(agents=True, calendar=True, connectors=["x"]), "helper agents", R())):
            self.assertIn(says, permissions.beyond(rules, lim))
            self.assertEqual(permissions.within(rules, lim), left)
            self.assertEqual(permissions.beyond(left, lim), [])

    def test_a_job_with_the_web_may_read_all_the_notes_if_its_agent_may(self):
        limits("nocha", 'web = true\nread = ["notes"]\nwrite = ["job", "notes"]\n')
        make_job("x", '[rules]\nweb = true\nread = ["notes"]\n', load=False, fit=False)
        jobs.load("x")

    def test_a_moved_job_has_what_its_new_agent_can_reach(self):
        make_agent("tutor")
        make_job("diary", '[rules]\nread = ["job", "notes:Daily"]\n')
        r = agent("move", "diary", "tutor")
        self.assertEqual(json.loads(r.stdout), {"held": ["reading your notes in Daily/"]}, r.stderr)
        self.assertEqual(jobs.load("diary").rules.read, ["job"])

    def test_narrowing_an_agent_says_what_its_jobs_lose(self):
        make_agent("tutor")
        make_job("rust", 'agent = "tutor"\n[rules]\nread = ["job", "notes:Study"]\n')
        make_job("go", 'agent = "tutor"\n')
        less = '{"web": true, "read": ["job"], "write": ["job"]}'
        self.assertEqual(json.loads(agent("loses", "tutor", "--limits", less).stdout),
                         {"loses": [{"job": "rust", "label": "rust", "what": ["reading your notes in Study/"]}]})
        self.assertEqual(agent("edit", "tutor", "--limits", less).returncode, 0)
        self.assertEqual(jobs.load("rust").rules.read, ["job"])
        self.assertEqual(json.loads(agent("loses", "tutor", "--limits", less).stdout), {"loses": []})  # gone already

    def test_the_upgrade_gives_nothing_by_itself_and_runs_once(self):
        done = jobs.STATE / "access-upgraded"
        done.unlink(missing_ok=True)
        self.addCleanup(done.unlink, missing_ok=True)
        make_agent("tutor")
        limits("tutor", 'web = true\nread = ["job", "notes"]\nwrite = ["job"]\n')
        make_job("old", 'agent = "tutor"\nschedule = []', load=False, fit=False)
        ruled = make_job("ruled", 'agent = "tutor"\n[rules]\nweb = true\n', fit=False).dir / "job.toml"
        before = ruled.read_text()
        self.assertEqual(agent("upgrade-access").returncode, 0)
        self.assertEqual(jobs.load("old").rules, permissions.Rules())
        self.assertEqual(ruled.read_text(), before)
        may = access.dm(agents.load_agent("tutor"))
        self.assertEqual((may.web, may.all_notes), (False, True))  # as it was
        self.assertEqual(agent("edit", "tutor", "--dm", "").returncode, 0)
        make_job("new", 'agent = "tutor"\n', fit=False)
        self.assertEqual(agent("upgrade-access").returncode, 0)
        self.assertTrue(jobs.load("new").rules.web)
        self.assertTrue(access.dm(agents.load_agent("tutor")).web)

    def test_needs_and_widen(self):
        make_agent("tutor")
        rules = '{"web": true, "read": ["job", "notes:Study"], "commands": ["cargo"]}'
        self.assertEqual(json.loads(agent("needs", "tutor", "--rules", rules).stdout)["beyond"],
                         ["reading your notes in Study/", "running cargo"])
        self.assertEqual(agent("widen", "tutor", "--rules", rules).returncode, 0)
        self.assertEqual(json.loads(agent("needs", "tutor", "--rules", rules).stdout)["beyond"], [])
        lim = agents.limits(agents.load_agent("tutor"))
        self.assertEqual((lim.read, lim.commands), (["job", "notes:Study"], ["cargo"]))
        self.assertIn("limits widened", git("log", "-1", "--format=%s"))
        r = agent("widen", "tutor", "--rules", '{"web": true, "read": ["notes"]}')
        self.assertEqual(r.returncode, 0, r.stderr)  # I said so: the web with all the notes too
        self.assertIn("notes", agents.limits(agents.load_agent("tutor")).read)

    def test_assistant_is_capable_from_the_start_but_never_any_command(self):
        (NOCHA / "agents" / "nocha" / "limits.toml").unlink(missing_ok=True)
        make_job("eve", '[rules]\nweb = false\nread = ["job", "notes"]\nwrite = ["job:data", "notes:Daily"]\n'
                        'commands = ["note --day", "video-search"]\nagents = true\n', fit=False)
        x = make_job("x", "[rules]\nshell = true\n", fit=False)
        self.assertEqual((x.rules.shell, x.held), (False, ("any command",)))

    def test_a_new_agent_gets_the_narrow_limits_and_a_soul(self):
        out = agent("new", "--label", "Coach", "--soul", "A calm coach.")
        self.assertEqual(out.returncode, 0, out.stderr)
        a = agents.load_agent(json.loads(out.stdout)["id"])
        self.assertEqual(agents.soul(a), "A calm coach.")
        self.assertEqual(agents.limits(a).read, ["job"])
        d = agents.describe_agent(a)
        self.assertEqual(d["soul"], "A calm coach.")
        self.assertIn("Can search and read the web", [x["text"] for x in d["limitsAccess"]])


class Reading(unittest.TestCase):
    def tearDown(self):
        clean()

    def test_a_job_without_one_is_the_default_agents(self):
        j = make_job("lone", "")
        self.assertEqual((j.agent, j.paused), ("nocha", False))
        a = agents.agent_of(j)
        self.assertEqual((a.id, a.label, a.default), ("nocha", "nocha", True))

    def test_a_job_of_an_agent(self):
        make_agent("tutor")
        j = make_job("rust", 'agent = "tutor"\n')
        self.assertEqual(agents.agent_of(j).label, "tutor")
        self.assertEqual(jobs.describe(j)["agent"], "tutor")
        self.assertEqual([a.id for a in agents.all_agents()], ["nocha", "tutor"])

    def test_an_unknown_agent_is_refused(self):
        make_job("lost", 'agent = "nobody"\n', load=False)
        with self.assertRaisesRegex(jobs.JobError, "no agent `nobody`"):
            jobs.load("lost")

    def test_paused_is_true_or_false(self):
        self.assertTrue(make_job("p", "paused = true\n").paused)
        make_job("p2", 'paused = "yes"\n', load=False)
        with self.assertRaisesRegex(jobs.JobError, "paused is true or false"):
            jobs.load("p2")

    def test_an_agent_file_with_other_keys_is_refused(self):
        make_agent("odd", 'label = "Odd"\ncolour = "red"\n', load=False)
        with self.assertRaisesRegex(jobs.JobError, "label, icon and about"):
            agents.load_agent("odd")
        self.assertNotIn("odd", [a.id for a in agents.all_agents()])
        self.assertIn("odd", agents.agent_errors())

    def test_the_default_agent_has_a_soul_until_i_write_or_empty_it(self):
        soul = lambda: agents.soul(agents.load_agent("nocha"))  # noqa: E731
        f = NOCHA / "agents/nocha/soul.md"
        self.assertEqual(soul(), agents.DEFAULT_SOUL)
        agent("edit", "nocha", "--label", "Nocha", "--soul", agents.DEFAULT_SOUL)  # the form, with only its name changed
        self.assertFalse(f.exists())
        agent("edit", "nocha", "--soul", "Mine.")
        self.assertEqual(soul(), "Mine.")
        agent("edit", "nocha", "--soul", "")
        self.assertEqual(soul(), "")

    def test_the_agents_soul_comes_first(self):
        make_agent("tutor", instructions="<!-- note -->\nSpeak plainly.\n")  # an older agent's: its soul
        j = make_job("rust", 'agent = "tutor"\n', {"instructions.md": "Use Rust 2024.\n"})
        block = jobs.instructions_block(j)
        self.assertIn("Who you are: tutor", block)
        self.assertLess(block.index("Speak plainly."), block.index("Use Rust 2024."))
        self.assertNotIn("note", block)

    def test_only_the_agents_instructions(self):
        make_agent("tutor", instructions="Speak plainly.\n")
        self.assertIn("Speak plainly.", jobs.instructions_block(make_job("rust", 'agent = "tutor"\n')))

    def test_posts_are_by_the_agent(self):
        make_agent("tutor")
        make_job("rust", 'label = "Rust"\nicon = "🦀"\nagent = "tutor"\n')
        info = nocha_client.channel_info("rust")
        self.assertEqual((info["label"], info["icon"]), ("Rust", "🦀"))  # the channel stays the job's
        self.assertEqual(info["bot"], {"label": "tutor", "icon": "🎓"})

    def test_a_thread_can_never_reach_the_agents_files(self):
        """A reply writes only its job's own files (bin/bot-reply: editable, scripts, work places)."""
        a = make_agent("tutor", instructions="x\n")
        j = make_job("rust", 'agent = "tutor"\n[rules]\nshell = true\nwrite = ["job:data"]\n', {"instructions.md": "y\n"})
        reach = [*j.editable(), j.scripts(), *permissions.work_places(j), *permissions.writable(j)]
        self.assertFalse(any(p.resolve().is_relative_to(a.dir.resolve()) for p in reach if p))
        self.assertFalse(a.dir.resolve().is_relative_to(j.dir.resolve()))

    def test_a_paused_job_isnt_scheduled_but_is_listed(self):
        import runs
        import scheduler
        make_job("held", 'schedule = ["07:00"]\npaused = true\n')
        self.assertNotIn("held", [t.job for t in scheduler.job_tasks()[0]])
        row = [r for r in runs.list_runs() if r["job"] == "held"][0]
        self.assertEqual((row["enabled"], row["next"], row["when"]), (False, None, "paused · daily 07:00"))
        shutil.rmtree(NOCHA / "jobs" / "held")


class WithKey(unittest.TestCase):
    def test_set_change_remove(self):
        text = 'label = "A"\nicon = "x"\nschedule = ["07:00"]\n\n[rules]\nweb = true\n'
        added = jobs.with_key(text, "agent", '"tutor"')
        self.assertEqual(added, 'label = "A"\nicon = "x"\nagent = "tutor"\nschedule = ["07:00"]\n\n[rules]\nweb = true\n')
        self.assertIn('agent = "sports"\n', jobs.with_key(added, "agent", '"sports"'))
        self.assertEqual(jobs.with_key(added, "agent", None), text)

    def test_never_inside_a_table(self):
        text = '[rules]\nweb = true\n'
        self.assertEqual(jobs.with_key(text, "paused", "true"), 'paused = true\n[rules]\nweb = true\n')
        self.assertEqual(jobs.with_key("", "paused", "true"), "paused = true\n")


class Tool(unittest.TestCase):
    """bin/agent, what the Agents page calls."""

    def tearDown(self):
        clean()

    def test_new_edit_list_delete(self):
        r = agent("new", "--label", "Tutor", "--icon", "🎓", "--about", "Teaches me", "--instructions", "Be kind.")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout), {"id": "tutor"})
        self.assertEqual(json.loads(agent("new", "--label", "Tutor").stdout), {"id": "tutor-2"})
        self.assertIn("agents/tutor: new agent", git("log", "--format=%s", "-3"))
        make_job("t1", 'agent = "tutor"\n')
        make_job("t2", "")
        self.assertEqual(agent("edit", "tutor", "--label", "Teacher").returncode, 0)
        listed = {a["id"]: a for a in json.loads(agent("list").stdout)["agents"]}
        self.assertEqual(listed["teacher"]["label"], "teacher")
        self.assertEqual(listed["teacher"]["icon"], "🎓")  # kept
        self.assertEqual(listed["teacher"]["instructions"], "Be kind.")
        self.assertEqual(listed["teacher"]["jobs"], ["t1"])
        self.assertIn("t2", listed["nocha"]["jobs"])
        r = agent("delete", "teacher")
        self.assertEqual(json.loads(r.stdout), {"moved": ["t1"]}, r.stderr)
        self.assertEqual(jobs.load("t1").agent, "nocha")
        self.assertNotIn("agent =", (NOCHA / "jobs" / "t1" / "job.toml").read_text())
        self.assertEqual(jobs.load("t1").rules.read, ["job"])  # not all that Nocha has
        self.assertFalse((NOCHA / "agents" / "tutor").exists())

    def test_a_refused_edit_changes_nothing(self):
        make_agent("tutor", instructions="Be kind.")
        make_job("rust", 'agent = "tutor"\n[rules]\nread = ["job", "notes:Study"]\n')
        d = NOCHA / "agents" / "tutor"
        before = {f.name: f.read_text() for f in d.iterdir()}
        for args in (["--limits", '{"read": ["nowhere"]}'], ["--soul", "x" * 6001]):
            r = agent("edit", "tutor", "--label", "Teacher", "--soul", "New.", *args)
            self.assertEqual(r.returncode, 1)
            self.assertEqual({f.name: f.read_text() for f in d.iterdir()}, before)

    def test_deleting_one_whose_job_cant_move_changes_nothing(self):
        make_agent("tutor")
        make_job("a", 'agent = "tutor"\n[rules]\n')
        first = (NOCHA / "jobs" / "a" / "job.toml").read_text()
        for toml, says in (('agent = "tutor"\n[rules]\nshell = true\n', "has more than nocha does: any command"),
                           ('agent = "tutor"\nnonsense = 1\n', "unknown key"),
                           ('agent = "tutor"\nlabel = \n', "job.toml")):
            with self.subTest(toml=toml):
                make_job("b", toml, load=False, fit=False)
                limits("tutor", f'shell = {"true" if "shell" in toml else "false"}\nread = ["job"]\nwrite = ["job"]\n')
                r = agent("delete", "tutor")
                self.assertEqual(r.returncode, 1)
                self.assertIn(says, r.stderr)
                self.assertTrue(agents.agent_exists("tutor"))
                self.assertEqual((NOCHA / "jobs" / "a" / "job.toml").read_text(), first)

    def test_deleting_one_with_a_job_past_its_own_limits(self):
        # What this agent kept from it, the default agent doesn't give it.
        make_agent("tutor")
        limits("nocha", 'read = ["job", "notes:Daily"]\n')
        make_job("diary", 'agent = "tutor"\n[rules]\nread = ["job", "notes:Daily"]\n', load=False, fit=False)
        r = agent("delete", "tutor")
        self.assertEqual(json.loads(r.stdout), {"moved": ["diary"]}, r.stderr)
        self.assertEqual((jobs.load("diary").agent, jobs.load("diary").rules.read), ("nocha", ["job"]))

    def test_the_default_agent_stays(self):
        r = agent("delete", "nocha")
        self.assertEqual(r.returncode, 1)
        self.assertIn("can't be deleted", r.stderr)
        self.assertEqual(agent("edit", "nocha", "--label", "Helper").returncode, 1)
        self.assertEqual(agents.load_agent("nocha").label, "nocha")

    def test_a_deleted_agents_name_is_taken_again_only_when_asked(self):
        self.assertEqual(json.loads(agent("new", "--label", "Pond").stdout), {"id": "pond"})
        self.assertIn("isn't a deleted", agent("new", "--label", "Pond", "--id", "pond").stderr)
        (NOCHA / "state" / "dm" / "pond").mkdir(parents=True)
        self.addCleanup(shutil.rmtree, NOCHA / "state" / "dm" / "pond", ignore_errors=True)
        self.assertEqual(agent("delete", "pond").returncode, 0)
        self.assertEqual(json.loads(agent("new", "--label", "Pond").stdout), {"id": "pond-2"})
        self.assertEqual(json.loads(agent("new", "--label", "Pond", "--id", "pond").stdout), {"id": "pond"})
        for bad in ("nocha", "assistant", "../x"):
            self.assertEqual(agent("new", "--label", "X", "--id", bad).returncode, 1)
        for made in ("pond", "pond-2"):
            agent("delete", made)

    def test_a_name_is_needed(self):
        self.assertIn("needs a name", agent("new", "--label", "  ").stderr)

    def test_move_pause_schedule(self):
        make_agent("sports", 'label = "Sports"\n')
        make_job("t1", 'label = "T"\nicon = "x"\nschedule = ["07:00"]\n\n[rules]\nweb = true\n')
        self.assertEqual(agent("move", "t1", "sports").returncode, 0)
        self.assertEqual(jobs.load("t1").agent, "sports")
        self.assertEqual(agent("pause", "t1").returncode, 0)
        self.assertTrue(jobs.load("t1").paused)
        self.assertEqual(jobs.load("t1").schedule, ["07:00"])  # kept
        self.assertEqual(agent("resume", "t1").returncode, 0)
        self.assertFalse(jobs.load("t1").paused)
        self.assertEqual(agent("timezone", "t1", "Europe/Rome").returncode, 0)
        self.assertEqual(jobs.load("t1").timezone, "Europe/Rome")
        self.assertNotEqual(agent("timezone", "t1", "Mars/Olympus").returncode, 0)
        self.assertEqual(jobs.load("t1").timezone, "Europe/Rome")
        self.assertEqual(agent("timezone", "t1").returncode, 0)
        self.assertEqual(jobs.load("t1").timezone, "")
        r = agent("schedule", "t1", "Mon..Fri 06:30", "Sat 09:00")
        self.assertEqual(json.loads(r.stdout), {"schedule": ["Mon..Fri 06:30", "Sat 09:00"]}, r.stderr)
        self.assertEqual(json.loads(agent("schedule", "t1").stdout), {"schedule": []})  # off
        self.assertTrue(jobs.load("t1").rules.web)  # the rest as it was
        self.assertIn("t1: schedule off (Agents page)", git("log", "--format=%s", "-1"))

    def test_a_bad_schedule_or_agent_changes_nothing(self):
        make_job("t1", 'schedule = ["07:00"]\n')
        before = (NOCHA / "jobs" / "t1" / "job.toml").read_text()
        self.assertEqual(agent("schedule", "t1", "07:00", "07:30").returncode, 1)
        self.assertEqual(agent("move", "t1", "nobody").returncode, 1)
        self.assertEqual((NOCHA / "jobs" / "t1" / "job.toml").read_text(), before)

    def test_job_new_with_an_agent(self):
        make_agent("tutor")
        r = subprocess.run([str(CODE / "bin" / "job-new"), "--blank", "t2", "--agent", "tutor", "--no-timer"],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(jobs.load("t2").agent, "tutor")


class Answers(unittest.TestCase):
    def test_a_jobs_answer_is_its_agents(self):
        bot_reply = script("bot-reply")
        make_agent("tutor")
        make_job("t1", 'agent = "tutor"\n')
        sent = []
        real = bot_reply.nocha_client.post
        bot_reply.nocha_client.post = sent.append
        try:
            bot_reply.post({"channel": "daily", "threadId": 1, "job": "t1"}, "hi", {})
            bot_reply.post({"channel": "dm-nocha", "threadId": 2, "job": "claude", "agent": reply_prompt.AGENT}, "hi", {})
        finally:
            bot_reply.nocha_client.post = real
            shutil.rmtree(NOCHA / "agents", ignore_errors=True)
            shutil.rmtree(NOCHA / "jobs" / "t1", ignore_errors=True)
        self.assertEqual((sent[0]["author"], sent[0]["authorName"], sent[0]["authorIcon"]), ("t1", "tutor", "🎓"))
        self.assertNotIn("author", sent[1])


class MovedFolder(unittest.TestCase):
    def test_its_jobs_places_follow_or_nothing_changes(self):
        clean()
        self.addCleanup(clean)
        make_agent("garden", 'label = "garden"\ndm = "folders"\n')
        limits("garden", 'read = ["job", "notes:P/Old"]\nwrite = ["job"]\n')
        toml = ('# don\'t touch "notes:P/Old"\nagent = "garden"\n[rules]\nweb = false\n'
                'read = ["job", "notes:P/Old", \'notes:P/Old/Beds\']\n')
        make_job("j", toml, fit=False)
        f = NOCHA / "jobs/j/job.toml"
        moved = ("edit", "garden", "--folder", "P/Old", "--folder-to", 'P/N"ew')
        r = agent(*moved, "--limits", '{"read": ["job", "notes:Other"], "write": ["job"]}')
        self.assertEqual(r.returncode, 1)
        self.assertEqual(f.read_text(), toml)
        r = agent(*moved, "--limits", json.dumps({"read": ["job", 'notes:P/N"ew'], "write": ["job"]}))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(jobs.load("j").rules.read, ["job", 'notes:P/N"ew', 'notes:P/N"ew/Beds'])
        self.assertTrue(f.read_text().startswith('# don\'t touch "notes:P/Old"'))
        self.assertEqual(agent("edit", "garden", "--folder", "P/Old").returncode, 1)


class AgentNames(unittest.TestCase):
    def test_move_old_default_with_nocha_taken(self):
        clean()
        self.addCleanup(clean)
        make_agent("assistant", 'label = "Nocha"\n', instructions="Default soul")
        make_agent("nocha", 'label = "Nocha"\ndm = "folders"\n', instructions="Project soul")
        make_agent("nocha-project")
        make_job("first", 'agent = "assistant"\n')
        make_job("second", 'agent = "nocha"\n')
        f = NOCHA / "state/nocha.db"
        self.assertFalse(f.exists())
        self.addCleanup(f.unlink, missing_ok=True)
        mark = NOTES / "DMs/Legacy/.channel"
        mark.parent.mkdir(parents=True, exist_ok=True)
        mark.write_text("channel: dm-assistant\n")
        self.addCleanup(mark.unlink)
        db = sqlite3.connect(f)
        self.addCleanup(db.close)
        db.executescript("""
        CREATE TABLE channels(id TEXT PRIMARY KEY, name TEXT UNIQUE, label TEXT, bot_label TEXT, folder TEXT);
        CREATE TABLE messages(channel_id TEXT REFERENCES channels(id), author TEXT, meta TEXT);
        CREATE TABLE projects(channel TEXT REFERENCES channels(id) ON DELETE CASCADE);
        INSERT INTO channels VALUES ('dm-assistant','dm-assistant','Nocha','Nocha','DMs/Legacy'),
                                    ('dm-nocha','dm-nocha','Nocha','Nocha',NULL);
        INSERT INTO messages VALUES ('dm-assistant','me','{"mention":"nocha"}'),
                                    ('dm-nocha','dm-assistant','{"mention":"assistant"}');
        INSERT INTO projects VALUES ('dm-nocha');
        """)
        for _ in range(2):
            result = agent("upgrade-names")
            self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
        self.assertEqual(db.execute("SELECT channel FROM projects").fetchone(), ("dm-nocha-project-2",))
        rows = db.execute("SELECT channel_id, author, json_extract(meta, '$.mention') FROM messages").fetchall()
        self.assertEqual(rows, [("dm-nocha", "me", "nocha-project-2"), ("dm-nocha-project-2", "dm-nocha", "nocha")])
        self.assertEqual(mark.read_text(), "channel: dm-nocha\n")
        self.assertEqual(agents.soul(agents.load_agent("nocha")), "Default soul")
        self.assertEqual(agents.soul(agents.load_agent("nocha-project-2")), "Project soul")
        self.assertEqual(jobs.load("first").agent, "nocha")
        self.assertEqual(jobs.load("second").agent, "nocha-project-2")


if __name__ == "__main__":
    unittest.main()
