"""An agent named with @ in a thread (bin/bot-reply, spec.mention): what it's told;
and what the thread's own bot is then told of it."""
import unittest

from support import NOCHA, NOTES, script  # first: it sets where things are
import reply_prompt  # noqa: E402

bot = script("bot-reply")

ASKED = [{"who": "me", "text": "And before?"}, {"who": "bot", "text": "Before that, no.", "name": "Scout"},
         {"who": "me", "text": "@Tutor?", "mention": "Tutor"},
         {"who": "bot", "text": "SECRET", "name": "Tutor", "mention": "Tutor"}]


class Told(unittest.TestCase):
    def test_the_threads_own_agent_is_told_what_it_said(self):
        text = reply_prompt.meanwhile({"text": "hi", "history": ASKED})
        self.assertIn("**Me, to Tutor:** @Tutor?", text)
        self.assertIn("**Tutor:** SECRET", text)
        self.assertNotIn("Before that", text)  # it knows its own answers

    def test_nothing_once_it_has_answered_since(self):
        since = [*ASKED, {"who": "me", "text": "x"}, {"who": "bot", "text": "y"}]
        self.assertEqual(reply_prompt.meanwhile({"history": since}), "")
        self.assertEqual(reply_prompt.meanwhile({"history": ASKED[:2]}), "")

    def test_a_new_conversation_is_told_too(self):
        text = reply_prompt.fresh_context({"job": "t", "text": "hi", "post": {"body": "P"}, "history": ASKED})
        self.assertIn("Before that", text)
        self.assertIn("SECRET", text)

    def test_the_prompt_has_everyone_by_name(self):
        text = reply_prompt.mention_prompt({"mention": "tutor", "dmContext": "You're Tutor.\n", "text": "Why? {{THREAD}}",
                                   "post": {"body": "P {{REPLY}}", "name": "Scout"}, "history": ASKED[:2]})
        self.assertIn("You're Tutor.", text)
        self.assertIn("The post, by Scout on ", text)
        self.assertIn("**Scout:** Before that, no.", text)
        self.assertIn("P {{REPLY}}", text)  # the thread's own text stays as it is
        self.assertTrue(text.rstrip().endswith("Why? {{THREAD}}"))
        self.assertIn("I mentioned you (@)", text)

    def test_by_default_it_isnt_told_it_was_mentioned(self):
        text = reply_prompt.mention_prompt({"mention": "nocha", "byDefault": True, "text": "Hi", "post": {"body": "P"}})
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

    def test_a_projects_overview_is_pointed_to_when_its_there(self):
        file = NOTES / "Study" / "Project overview.md"
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("Secret text")
        self.addCleanup(file.unlink)
        refs = [{"ref": "course", "overview": "Study/Project overview"}, {"ref": "away", "overview": "../nocha/x"},
                {"ref": "missing", "overview": "Study/Unknown"}]
        text = reply_prompt.project_context({"projects": refs})
        self.assertIn(str(file), text)
        self.assertIn("/:away → overview unavailable", text)
        self.assertIn("/:missing → overview unavailable", text)
        self.assertNotIn("Secret text", text)
        self.assertEqual(reply_prompt.project_context({}), "")

    def test_its_told_what_it_has(self):
        text = reply_prompt.mention_prompt({"mention": "tutor", "text": "Look it up"})
        self.assertIn("can read and change all of it", text)
        self.assertIn("You have the web", text)
        self.assertNotIn("{{", text)


if __name__ == "__main__":
    unittest.main()
