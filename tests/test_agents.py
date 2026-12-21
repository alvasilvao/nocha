"""Agents (lib/jobs.py, bin/agent): every job belongs to one, the default agent without `agent`; their
standing instructions come before a job's own; the Agents page's changes are checked and committed."""
import json
import shutil
import subprocess
import unittest

from support import CODE, NOCHA, git, jobs, make_job, nocha_client, script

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
    return jobs.load_agent(agent_id) if load else d


def clean():
    shutil.rmtree(NOCHA / "agents", ignore_errors=True)
    for d in (NOCHA / "jobs").iterdir():
        shutil.rmtree(d)


class Reading(unittest.TestCase):
    def tearDown(self):
        clean()

    def test_a_job_without_one_is_the_default_agents(self):
        j = make_job("lone", "")
        self.assertEqual((j.agent, j.paused), ("assistant", False))
        a = jobs.agent_of(j)
        self.assertEqual((a.id, a.label, a.default), ("assistant", "Assistant", True))

    def test_a_job_of_an_agent(self):
        make_agent("tutor")
        j = make_job("rust", 'agent = "tutor"\n')
        self.assertEqual(jobs.agent_of(j).label, "Tutor")
        self.assertEqual(jobs.describe(j)["agent"], "tutor")
        self.assertEqual([a.id for a in jobs.all_agents()], ["assistant", "tutor"])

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
            jobs.load_agent("odd")
        self.assertNotIn("odd", [a.id for a in jobs.all_agents()])
        self.assertIn("odd", jobs.agent_errors())

    def test_the_agents_instructions_come_first(self):
        make_agent("tutor", instructions="<!-- note -->\nSpeak plainly.\n")
        j = make_job("rust", 'agent = "tutor"\n', {"instructions.md": "Use Rust 2024.\n"})
        block = jobs.instructions_block(j)
        self.assertIn("every job of Tutor", block)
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
        self.assertEqual(info["bot"], {"label": "Tutor", "icon": "🎓"})

    def test_a_thread_can_never_reach_the_agents_files(self):
        """A reply writes only its job's own files (bin/bot-reply: editable, scripts, work places)."""
        a = make_agent("tutor", instructions="x\n")
        j = make_job("rust", 'agent = "tutor"\n[rules]\nshell = true\nwrite = ["job:data"]\n', {"instructions.md": "y\n"})
        reach = [*j.editable(), j.scripts(), *jobs.work_places(j), *jobs.writable(j)]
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
        self.assertEqual(listed["tutor"]["label"], "Teacher")
        self.assertEqual(listed["tutor"]["icon"], "🎓")  # kept
        self.assertEqual(listed["tutor"]["instructions"], "Be kind.")
        self.assertEqual(listed["tutor"]["jobs"], ["t1"])
        self.assertIn("t2", listed["assistant"]["jobs"])
        r = agent("delete", "tutor")
        self.assertEqual(json.loads(r.stdout), {"moved": ["t1"]}, r.stderr)
        self.assertEqual(jobs.load("t1").agent, "assistant")
        self.assertNotIn("agent", (NOCHA / "jobs" / "t1" / "job.toml").read_text())
        self.assertFalse((NOCHA / "agents" / "tutor").exists())

    def test_the_default_agent_stays(self):
        r = agent("delete", "assistant")
        self.assertEqual(r.returncode, 1)
        self.assertIn("can't be deleted", r.stderr)
        self.assertEqual(agent("edit", "assistant", "--label", "Helper").returncode, 0)
        self.assertEqual(jobs.load_agent("assistant").label, "Helper")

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
            bot_reply.post({"channel": "claude", "threadId": 2, "job": "claude", "agent": bot_reply.AGENT}, "hi", {})
        finally:
            bot_reply.nocha_client.post = real
            shutil.rmtree(NOCHA / "agents", ignore_errors=True)
            shutil.rmtree(NOCHA / "jobs" / "t1", ignore_errors=True)
        self.assertEqual((sent[0]["author"], sent[0]["authorName"], sent[0]["authorIcon"]), ("t1", "Tutor", "🎓"))
        self.assertNotIn("author", sent[1])


if __name__ == "__main__":
    unittest.main()
