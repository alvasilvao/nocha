"""bin/bot-reply in a DM: the agent may change its own jobs as a thread under their posts may (their
editable files, checked and committed the same way), and nothing of any other agent's jobs."""
import shutil
import unittest

from support import NOCHA, NOTES, git, make_job, script, vault_rules
import reply_changes  # noqa: E402
import reply_prompt  # noqa: E402

bot = script("bot-reply")

TOML = 'label = "{label}"\nschedule = ["07:30"]\n{agent}[rules]\nread = ["job"]\nwrite = ["job:data"]\n'


def toml(label, agent=None):
    return TOML.format(label=label, agent=f'agent = "{agent}"\n' if agent else "")


class DmJobs(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOCHA / "agents", ignore_errors=True)
        for d in (NOCHA / "jobs").iterdir():
            shutil.rmtree(d)
        a = NOCHA / "agents" / "tutor"
        a.mkdir(parents=True)
        (a / "agent.toml").write_text('label = "Tutor"\nicon = "🎓"\n')
        make_job("rust", toml("Rust", "tutor"), {"prompt.md": "Teach Rust.\n", "instructions.md": "Short.\n",
                                                  "prepare": "#!/bin/sh\necho hi\n"})
        make_job("swedish", toml("Swedish", "tutor"), {"prompt.md": "Teach Swedish.\n"})
        make_job("news", toml("News"), {"prompt.md": "The news.\n"})
        git("add", "-A")
        git("commit", "-q", "--allow-empty", "-m", "the jobs")

    def test_which_agent_a_dm_is_with(self):
        self.assertEqual(reply_prompt.dm_agent({"channel": "dm-nocha"}), "nocha")
        self.assertEqual(reply_prompt.dm_agent({"channel": "dm-tutor"}), "tutor")
        self.assertIsNone(reply_prompt.dm_agent({"channel": "dm-gone"}))
        self.assertIsNone(reply_prompt.dm_agent({"channel": "claude"}))
        self.assertIsNone(reply_prompt.dm_agent({"channel": "daily"}))

    def test_only_its_own_jobs(self):
        self.assertEqual([n for n, *_ in bot.agent_jobs("tutor")], ["rust", "swedish"])
        self.assertEqual([n for n, *_ in bot.agent_jobs("nocha")], ["news"])
        self.assertEqual(bot.agent_jobs(None), [])
        names = sorted(f.name for f in bot.agent_jobs("tutor")[0][2])
        self.assertEqual(names, ["instructions.md", "job.toml", "prompt.md"])  # never prepare

    def test_the_prompt_lists_what_it_may_change(self):
        text = reply_prompt.prompt_for({"agent": "claude", "channel": "dm-tutor", "text": "hi", "dmContext": "You're Tutor.\n"},
                              False, dm_jobs=bot.agent_jobs("tutor"))
        self.assertIn("Job `rust`", text)
        self.assertIn(str(NOCHA / "jobs" / "rust" / "instructions.md"), text)
        self.assertNotIn("news", text)
        self.assertNotIn("{{EDITABLE}}", text)
        none = reply_prompt.prompt_for({"agent": "claude", "channel": "dm-tutor", "text": "hi"}, False)
        self.assertNotIn("{{EDITABLE}}", none)
        self.assertNotIn("you may edit these files", none)

    def test_it_may_read_and_write_just_those_files(self):
        files = [f for *_, ed, _w in bot.agent_jobs("tutor") for f in ed]
        args = bot.runner.run_rules(bot.NOTES, also=files)
        allow = args["allow"]
        rust = (NOCHA / "jobs" / "rust").resolve()
        self.assertIn(f"Edit(/{rust}/instructions.md)", allow)
        self.assertIn(f"Read(/{rust}/job.toml)", allow)
        self.assertFalse(any("prepare" in r or "/news/" in r for r in allow))

    def settle(self, name):
        _n, d, editable, work = next(j for j in bot.agent_jobs("tutor") if j[0] == name)
        return d, editable, work

    def test_a_change_is_committed_as_from_a_dm(self):
        d, editable, work = self.settle("rust")
        before = reply_changes.snapshot(d, work, editable)
        (d / "instructions.md").write_text("Short, with one exercise.\n")
        report = "\n".join(reply_changes.settle("rust", d, before, editable, 7, work, None, where="a Nocha DM", only=editable))
        self.assertIn("Changed `instructions.md`", report)
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "rust: instructions.md changed from a Nocha DM (#7)")

    def test_it_never_undoes_what_else_changed_in_the_job_meanwhile(self):
        d, editable, work = self.settle("rust")
        before = reply_changes.snapshot(d, work, editable)
        (d / "prepare").write_text("#!/bin/sh\necho changed elsewhere\n")  # not the DM's: it can't write there
        self.assertEqual(reply_changes.settle("rust", d, before, editable, 7, work, None, where="a Nocha DM", only=editable), [])
        self.assertIn("changed elsewhere", (d / "prepare").read_text())

    def test_its_jobs_are_locked_while_it_answers(self):
        import fcntl
        import time

        (NOCHA / "state" / "replies").mkdir(parents=True, exist_ok=True)
        locks, dm_jobs = bot.lock_jobs("tutor", time.monotonic() + 1)
        self.assertEqual([n for n, *_ in dm_jobs], ["rust", "swedish"])
        agent = script("agent")
        with open(NOCHA / "state/replies/job-rust.lock", "a") as f, self.assertRaises(BlockingIOError):
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with self.assertRaises(bot.TooBusy):  # another DM with the same agent waits
            bot.lock_jobs("tutor", time.monotonic() - 1)
        agent.job_lock("news").close()  # another agent's job isn't held
        for f in locks.values():
            f.close()
        agent.job_lock("rust").close()

    def test_only_the_schedule_of_job_toml(self):
        d, editable, work = self.settle("swedish")
        before = reply_changes.snapshot(d, work, editable)
        (d / "job.toml").write_text(toml("Swedish", "tutor").replace('write = ["job:data"]', 'write = ["job:data"]\nshell = true'))
        report = "\n".join(reply_changes.settle("swedish", d, before, editable, 7, work, None, where="a Nocha DM", only=editable))
        self.assertIn("only its `schedule` and `timezone` may change", report)
        self.assertNotIn("shell", (d / "job.toml").read_text())


    def test_the_default_agent_sees_every_jobs_times(self):
        text = reply_prompt.prompt_for({"agent": "claude", "channel": "dm-nocha", "text": "hi"}, False)
        self.assertIn('Rust (`rust`, tutor\'s): ["07:30"]', text)
        self.assertIn('News (`news`, nocha\'s): ["07:30"]', text)
        self.assertEqual(reply_prompt.all_times_text({"channel": "dm-tutor"}), "")

    def test_the_times_it_asks_for_are_taken_out_of_its_answer(self):
        text, asked = reply_changes.take_times('Closer now.\n\n⏰ rust = ["05:00"]\n`⏰ news = ["Mon,Thu 07:30", "Sat 09:00"]`\n⏰ swedish = []\n✋')
        self.assertEqual(text, "Closer now.\n\n✋")
        self.assertEqual(asked, [("rust", ["05:00"]), ("news", ["Mon,Thu 07:30", "Sat 09:00"]), ("swedish", [])])
        self.assertEqual(reply_changes.take_times("I'd use `⏰ rust = [\"05:00\"]` here."), ("I'd use `⏰ rust = [\"05:00\"]` here.", []))
        self.assertEqual(reply_changes.take_times("⏰ rust = [5]"), ("", [("rust", None)]))

    def test_it_sets_any_jobs_times_and_only_good_ones(self):
        report = "\n".join(reply_changes.set_times([("rust", ["05:00"]), ("swedish", ["07:00", "07:10"]), ("gone", ["05:00"]),
                                          ("news", None)], 7))
        self.assertIn("`rust` · 07:30 → daily 05:00", report)
        self.assertIn("`swedish` · its times didn't change: runs at least an hour apart", report)
        self.assertIn("`gone` · its times didn't change", report)
        self.assertIn("`news` · its times didn't change", report)
        self.assertEqual(bot.jobs.load("rust").schedule, ["05:00"])
        self.assertEqual(bot.jobs.load("swedish").schedule, ["07:30"])
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "rust: schedule 05:00 (a Nocha DM, #7)")
        self.assertEqual(reply_changes.set_times([("rust", ["05:00"])], 7), [])  # as it was


BIN = bot.jobs.BIN


class DefaultRules(unittest.TestCase):
    """What a conversation may do in the notes: nocha.toml's [conversations], and nothing in the vault's .claude/."""

    def setUp(self):
        self.addCleanup(vault_rules)

    def test_without_any_it_may_change_all_but_the_jobs_posts_and_what_is_never_its(self):
        vault_rules()
        allow, deny = bot.jobs.conversation_rules()
        self.assertIn("Edit(./**)", allow)
        self.assertIn(f"Bash({BIN}/note:*)", allow)
        for kept in ("**/Threads/**", "**/.channel", ".claude/**", ".git/**", ".obsidian/**"):
            self.assertIn(f"Edit(./{kept})", deny)

    def test_mine_replace_the_default_but_not_what_is_never_its(self):
        vault_rules("{jobs}", "Archive", "DMs/Assistant/")
        deny = bot.jobs.conversation_rules()[1]
        self.assertEqual(deny[:3], ["Edit(./Jobs/**)", "Edit(./Archive/**)", "Edit(./DMs/Assistant/**)"])
        self.assertIn("Edit(./.git/**)", deny)
        vault_rules("Archive")
        deny = bot.jobs.conversation_rules()[1]
        self.assertNotIn("Edit(./Jobs/**)", deny)
        self.assertIn("Edit(./**/Threads/**)", deny)

    def test_what_isnt_a_folder_in_the_vault_is_refused(self):
        for bad in ("../x", "/", "*.md"):
            vault_rules(bad)
            with self.subTest(bad), self.assertRaises(SystemExit):
                bot.jobs.conversation_rules()

    def test_the_vaults_claude_folder_is_not_read(self):
        vault_rules()
        folder = NOTES / ".claude"
        folder.mkdir(exist_ok=True)
        self.addCleanup(shutil.rmtree, folder, True)
        before = bot.jobs.conversation_rules()
        (folder / "settings.json").write_text('{"permissions": {"allow": ["Bash"], "deny": []}}')
        (folder / "AGENTS.md").write_text("Not Nocha's\n")
        self.assertEqual(bot.jobs.conversation_rules(), before)
        self.assertEqual(bot.jobs.instructions_files(NOTES), [])


class Dm(unittest.TestCase):
    """A DM, with any agent: all the notes but what the vault's rules keep, the web, and Nocha's own tools."""

    def setUp(self):
        shutil.rmtree(NOCHA / "agents", ignore_errors=True)
        vault_rules()
        self.addCleanup(vault_rules)

    def test_every_agent_the_same(self):
        a = NOCHA / "agents" / "tutor"
        a.mkdir(parents=True, exist_ok=True)
        (a / "agent.toml").write_text('label = "Tutor"\nicon = "🎓"\n')
        rules = lambda c: bot.runner.run_rules(NOTES, may=bot.access.dm(bot.agents.load_agent(c)))  # noqa: E731
        tutor = rules("tutor")
        self.assertEqual(tutor, rules("nocha"))
        for rule in ("Read(./**)", "Edit(./**)", "WebSearch", "Agent", f"Bash({BIN}/note:*)"):
            self.assertIn(rule, tutor["allow"])
        vault_rules("Archive")  # what I keep from conversations stays kept
        self.assertIn("Edit(./Archive/**)", rules("tutor")["deny"])

    def test_the_prompt_says_how_to_run_its_commands(self):
        # Nocha's limits allow the vault's `note`: the prompt names it as the rule matches it
        # (a call through a variable, or behind cd or &&, is refused).
        rules = bot.runner.run_rules(bot.NOTES, may=bot.access.dm(bot.agents.load_agent("nocha")))
        note = bot.runner.allowed_commands(rules)
        self.assertTrue(note, "the test vault allows a command")
        text = reply_prompt.prompt_for({"agent": "claude", "channel": "dm-nocha", "text": "hi"}, False,
                              commands=reply_prompt.commands_text(rules))
        self.assertIn("Commands you may run: `" + note[0][len("Bash("):].removesuffix(":*)"), text)
        self.assertIn("never through a variable", text)
        self.assertEqual(reply_prompt.commands_text({"allow": ["Bash"]}), "")
        self.assertEqual(reply_prompt.commands_text({"allow": ["Read"]}), "")

    def test_no_agent_no_answer(self):
        with self.assertRaises(bot.jobs.JobError):
            bot.dm_access({"channel": "dm-gone"})


if __name__ == "__main__":
    unittest.main()
