"""An agent named with @ in a thread (bin/bot-reply, spec.mention): it reads the notes and answers, and
nothing else whatever its limits say; and what the thread's own bot is then told of it."""
import json
import unittest

from support import CODE, NOCHA, NOTES, script, vault_rules  # first: it sets where things are

bot = script("bot-reply")

ASKED = [{"who": "me", "text": "And before?"}, {"who": "bot", "text": "Before that, no.", "name": "Scout"},
         {"who": "me", "text": "@Tutor?", "mention": "Tutor"},
         {"who": "bot", "text": "SECRET", "name": "Tutor", "mention": "Tutor"}]


class Told(unittest.TestCase):
    def test_a_job_with_the_web_isnt_told_what_it_said(self):
        for web in (True, False):
            spec = {"text": "hi", "history": ASKED}
            text = bot.meanwhile({**spec, "history": bot.seen_history(spec, web)})
            self.assertIn("**Me, to Tutor:** @Tutor?", text)
            self.assertIn("**Tutor:**", text)
            self.assertEqual("SECRET" in text, not web)
            self.assertNotIn("Before that", text)  # it knows its own answers

    def test_nothing_once_it_has_answered_since(self):
        since = [*ASKED, {"who": "me", "text": "x"}, {"who": "bot", "text": "y"}]
        self.assertEqual(bot.meanwhile({"history": since}), "")
        self.assertEqual(bot.meanwhile({"history": ASKED[:2]}), "")

    def test_a_new_conversation_isnt_told_either(self):
        spec = {"job": "t", "text": "hi", "post": {"body": "P"}, "history": ASKED}
        text = bot.fresh_context({**spec, "history": bot.seen_history(spec, True)})
        self.assertIn("Before that", text)
        self.assertNotIn("SECRET", text)

    def test_the_prompt_has_everyone_by_name(self):
        text = bot.mention_prompt({"mention": "tutor", "dmContext": "You're Tutor.\n", "text": "Why? {{THREAD}}",
                                   "post": {"body": "P {{REPLY}}", "name": "Scout"}, "history": ASKED[:2]})
        self.assertIn("You're Tutor.", text)
        self.assertIn("The post, by Scout on ", text)
        self.assertIn("**Scout:** Before that, no.", text)
        self.assertIn("P {{REPLY}}", text)  # the thread's own text stays as it is
        self.assertTrue(text.rstrip().endswith("Why? {{THREAD}}"))


class Rules(unittest.TestCase):
    def test_only_an_agent_that_exists(self):
        a = NOCHA / "agents" / "tutor"
        a.mkdir(parents=True, exist_ok=True)
        (a / "agent.toml").write_text('label = "Tutor"\nicon = "🎓"\n')
        self.assertEqual(bot.dm_agent({"channel": "scout", "mention": "tutor"}), "tutor")
        self.assertEqual(bot.dm_agent({"channel": "dm-assistant", "mention": "tutor"}), "tutor")
        for bad in ("gone", "../tutor", "", 3):
            self.assertIsNone(bot.dm_agent({"channel": "dm-assistant", "mention": bad}))

    def test_its_rules_only_read(self):
        vault_rules(["Read(./**)", "Edit(./**)", f"Bash({CODE}/bin/note:*)", "WebSearch", "WebFetch"], ["Edit(./Jobs/**)"])
        self.addCleanup(vault_rules)
        args = bot.claude_run.strict_args(NOTES, limit=bot.jobs.Rules(read=["notes"]))
        self.assertEqual(json.loads(args[args.index("--settings") + 1])["permissions"]["allow"], ["Read(./**)"])


if __name__ == "__main__":
    unittest.main()
