"""An agent named with @ in a thread (bin/bot-reply, spec.mention): it answers with its own
limits; and what the thread's own bot is then told of it."""
import json
import unittest

from support import CODE, NOCHA, NOTES, script, vault_rules  # first: it sets where things are
import reply_prompt  # noqa: E402

bot = script("bot-reply")

ASKED = [{"who": "me", "text": "And before?"}, {"who": "bot", "text": "Before that, no.", "name": "Scout"},
         {"who": "me", "text": "@Tutor?", "mention": "Tutor"},
         {"who": "bot", "text": "SECRET", "name": "Tutor", "mention": "Tutor"}]


class Told(unittest.TestCase):
    def test_a_job_with_the_web_isnt_told_what_it_said(self):
        for web in (True, False):
            spec = {"text": "hi", "history": ASKED}
            text = reply_prompt.meanwhile({**spec, "history": reply_prompt.seen_history(spec, web)})
            self.assertIn("**Me, to Tutor:** @Tutor?", text)
            self.assertIn("**Tutor:**", text)
            self.assertEqual("SECRET" in text, not web)
            self.assertNotIn("Before that", text)  # it knows its own answers

    def test_nothing_once_it_has_answered_since(self):
        since = [*ASKED, {"who": "me", "text": "x"}, {"who": "bot", "text": "y"}]
        self.assertEqual(reply_prompt.meanwhile({"history": since}), "")
        self.assertEqual(reply_prompt.meanwhile({"history": ASKED[:2]}), "")

    def test_a_new_conversation_isnt_told_either(self):
        spec = {"job": "t", "text": "hi", "post": {"body": "P"}, "history": ASKED}
        text = reply_prompt.fresh_context({**spec, "history": reply_prompt.seen_history(spec, True)})
        self.assertIn("Before that", text)
        self.assertNotIn("SECRET", text)

    def test_the_prompt_has_everyone_by_name(self):
        text = reply_prompt.mention_prompt({"mention": "tutor", "dmContext": "You're Tutor.\n", "text": "Why? {{THREAD}}",
                                   "post": {"body": "P {{REPLY}}", "name": "Scout"}, "history": ASKED[:2]},
                                  bot.access.dm(bot.jobs.load_agent("nocha")))
        self.assertIn("You're Tutor.", text)
        self.assertIn("The post, by Scout on ", text)
        self.assertIn("**Scout:** Before that, no.", text)
        self.assertIn("P {{REPLY}}", text)  # the thread's own text stays as it is
        self.assertTrue(text.rstrip().endswith("Why? {{THREAD}}"))
        self.assertIn("I mentioned you (@)", text)

    def test_by_default_it_isnt_told_it_was_mentioned(self):
        text = reply_prompt.mention_prompt({"mention": "nocha", "byDefault": True, "text": "Hi", "post": {"body": "P"}},
                                           bot.access.dm(bot.jobs.load_agent("nocha")))
        self.assertIn("you're the one who answers", text)
        self.assertNotIn("mention you again", text)
        self.assertNotIn("{{", text)


class Rules(unittest.TestCase):
    def test_only_an_agent_that_exists(self):
        a = NOCHA / "agents" / "tutor"
        a.mkdir(parents=True, exist_ok=True)
        (a / "agent.toml").write_text('label = "Tutor"\nicon = "🎓"\n')
        self.assertEqual(reply_prompt.dm_agent({"channel": "scout", "mention": "tutor"}), "tutor")
        self.assertEqual(reply_prompt.dm_agent({"channel": "dm-nocha", "mention": "tutor"}), "tutor")
        for bad in ("gone", "../tutor", "", 3):
            self.assertIsNone(reply_prompt.dm_agent({"channel": "dm-nocha", "mention": bad}))

    def rules(self, limits):
        vault_rules(["Read(./**)", "Edit(./**)", f"Bash({CODE}/bin/note:*)", "WebSearch", "WebFetch"], ["Edit(./Jobs/**)"])
        self.addCleanup(vault_rules)
        a = NOCHA / "agents" / "tutor"
        a.mkdir(parents=True, exist_ok=True)
        (a / "agent.toml").write_text('label = "Tutor"\nicon = "🎓"\n')
        (a / "limits.toml").write_text(limits)
        self.addCleanup((a / "limits.toml").unlink, missing_ok=True)
        may = bot.dm_access({"channel": "scout", "mention": "tutor", "dmFolder": "DMs/Tutor"})
        args = bot.claude_run.strict_args(NOTES, may=may)
        return may, json.loads(args[args.index("--settings") + 1])["permissions"]["allow"]

    def test_project_context_respects_the_actual_read_grants(self):
        may, _ = self.rules('web = true\nread = ["job", "notes:Study"]\nwrite = ["job"]\n')
        for folder in ("Study", "Study-private"):
            file = NOTES / folder / "Project overview.md"
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text("Secret text")
            self.addCleanup(file.unlink)
        refs = [{"ref": "course", "overview": "Study/Project overview"},
                {"ref": "private", "overview": "Study-private/Project overview"},
                {"ref": "missing", "overview": "Study/Unknown"}]
        text = reply_prompt.project_context({"projects": refs}, may)
        self.assertIn(str(NOTES / "Study/Project overview.md"), text)
        self.assertIn("/:private → overview unavailable", text)
        self.assertIn("/:missing → overview unavailable", text)
        self.assertNotIn("Study-private", text)
        self.assertNotIn("Secret text", text)
        self.assertEqual(reply_prompt.project_context({}, may), "")

    def test_it_has_its_own_limits(self):
        may, allow = self.rules('web = true\nread = ["job", "notes:Study"]\nwrite = ["job", "notes:Topics"]\n')
        self.assertIn("WebSearch", allow)
        self.assertEqual([r for r in allow if r.startswith("Edit")], [f"Edit(/{NOTES.resolve()}/Topics/**)"])
        text = reply_prompt.mention_prompt({"mention": "tutor", "text": "Look it up"}, may)
        self.assertIn("You have the web", text)
        self.assertIn("write notes only in: `Topics/`", text)
        self.assertNotIn("{{", text)
        may, allow = self.rules('web = false\nread = ["job"]\nwrite = ["job"]\n')
        self.assertEqual(allow, ["Read(./**)"])
        text = reply_prompt.mention_prompt({"mention": "tutor", "text": "Save it"}, may)
        self.assertIn("You have no web here", text)
        self.assertIn("let you write no notes", text)


if __name__ == "__main__":
    unittest.main()
