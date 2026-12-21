"""bin/bot-reply in a DM: the agent may change its own jobs as a thread under their posts may (their
editable files, checked and committed the same way), and nothing of any other agent's jobs."""
import json
import shutil
import unittest

from support import NOCHA, git, make_job, script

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
        self.assertEqual(bot.dm_agent({"channel": "claude"}), "assistant")
        self.assertEqual(bot.dm_agent({"channel": "dm-tutor"}), "tutor")
        self.assertIsNone(bot.dm_agent({"channel": "dm-gone"}))
        self.assertIsNone(bot.dm_agent({"channel": "dm-assistant"}))
        self.assertIsNone(bot.dm_agent({"channel": "daily"}))

    def test_only_its_own_jobs(self):
        self.assertEqual([n for n, *_ in bot.agent_jobs("tutor")], ["rust", "swedish"])
        self.assertEqual([n for n, *_ in bot.agent_jobs("assistant")], ["news"])
        self.assertEqual(bot.agent_jobs(None), [])
        names = sorted(f.name for f in bot.agent_jobs("tutor")[0][2])
        self.assertEqual(names, ["instructions.md", "job.toml", "prompt.md"])  # never prepare

    def test_the_prompt_lists_what_it_may_change(self):
        text = bot.prompt_for({"agent": "claude", "channel": "dm-tutor", "text": "hi", "dmContext": "You're Tutor.\n"},
                              False, dm_jobs=bot.agent_jobs("tutor"))
        self.assertIn("Job `rust`", text)
        self.assertIn(str(NOCHA / "jobs" / "rust" / "instructions.md"), text)
        self.assertNotIn("news", text)
        self.assertNotIn("{{EDITABLE}}", text)
        none = bot.prompt_for({"agent": "claude", "channel": "dm-tutor", "text": "hi"}, False)
        self.assertNotIn("{{EDITABLE}}", none)
        self.assertNotIn("you may edit these files", none)

    def test_it_may_read_and_write_just_those_files(self):
        files = [f for *_, ed, _w in bot.agent_jobs("tutor") for f in ed]
        args = bot.claude_run.strict_args(bot.NOTES, also=files)
        allow = json.loads(args[args.index("--settings") + 1])["permissions"]["allow"]
        rust = (NOCHA / "jobs" / "rust").resolve()
        self.assertIn(f"Edit(/{rust}/instructions.md)", allow)
        self.assertIn(f"Read(/{rust}/job.toml)", allow)
        self.assertFalse(any("prepare" in r or "/news/" in r for r in allow))

    def settle(self, name):
        _n, d, editable, work = next(j for j in bot.agent_jobs("tutor") if j[0] == name)
        return d, editable, work

    def test_a_change_is_committed_as_from_a_dm(self):
        d, editable, work = self.settle("rust")
        before = bot.snapshot(d, work, editable)
        (d / "instructions.md").write_text("Short, with one exercise.\n")
        report = "\n".join(bot.settle("rust", d, before, editable, 7, work, None, where="a Nocha DM", only=editable))
        self.assertIn("Changed `instructions.md`", report)
        self.assertEqual(git("log", "-1", "--format=%s").strip(), "rust: instructions.md changed from a Nocha DM (#7)")

    def test_it_never_undoes_what_else_changed_in_the_job_meanwhile(self):
        d, editable, work = self.settle("rust")
        before = bot.snapshot(d, work, editable)
        (d / "prepare").write_text("#!/bin/sh\necho changed elsewhere\n")  # not the DM's: it can't write there
        self.assertEqual(bot.settle("rust", d, before, editable, 7, work, None, where="a Nocha DM", only=editable), [])
        self.assertIn("changed elsewhere", (d / "prepare").read_text())

    def test_only_the_schedule_of_job_toml(self):
        d, editable, work = self.settle("swedish")
        before = bot.snapshot(d, work, editable)
        (d / "job.toml").write_text(toml("Swedish", "tutor").replace('write = ["job:data"]', 'write = ["job:data"]\nshell = true'))
        report = "\n".join(bot.settle("swedish", d, before, editable, 7, work, None, where="a Nocha DM", only=editable))
        self.assertIn("only its `schedule` may change", report)
        self.assertNotIn("shell", (d / "job.toml").read_text())


if __name__ == "__main__":
    unittest.main()
