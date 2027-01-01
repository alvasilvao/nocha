"""bin/ai-models: the models to choose again after a change of AI, and bin/agent setting them."""
import json
import shutil
import subprocess
import unittest
from unittest import mock

from support import CODE, make_job, NOCHA, script
import agents
import ask
import jobs

tool = script("ai-models")
OFFERED = {"claude": ["opus", "haiku"], "openai": ["gpt-6", "gpt-6-mini"], "local": ["q"]}


def agent(*args):
    return subprocess.run([str(CODE / "bin/agent"), *args], capture_output=True, text=True)


class Models(unittest.TestCase):
    def setUp(self):
        before = jobs.SETTINGS.read_text()
        self.addCleanup(jobs.SETTINGS.write_text, before)
        self.addCleanup(tool.KEPT.unlink, missing_ok=True)

    def use(self, engine, model=""):
        text = jobs.with_key(jobs.SETTINGS.read_text(), "engine", json.dumps(engine))
        jobs.SETTINGS.write_text(jobs.with_key(text, "model", json.dumps(model) if model else None))

    def job(self, name, toml):
        self.addCleanup(shutil.rmtree, NOCHA / "jobs" / name, True)
        return make_job(name, toml, {"prompt.md": "Do.\n", "instructions.md": "Short.\n"})

    def rows(self):
        return {r["key"]: r for r in tool.review(OFFERED)}

    def test_only_those_that_dont_work_with_the_ai_in_use(self):
        self.job("m-plain", 'label = "Plain"\n')
        self.job("m-opus", 'label = "Opus"\nmodel = "opus"\n')
        self.job("m-own", 'label = "Own"\nmodel = "local/q"\n')
        self.job("m-both", 'label = "Both"\nmodel = ["opus", "openai/gpt-6"]\n')
        self.job("m-pin", 'label = "Pin"\nengine = "claude"\nmodel = "opus"\n')
        self.assertEqual(self.rows(), {})
        self.use("pi", "openai/gpt-6")
        rows = self.rows()
        self.assertEqual(list(rows), ["job:m-opus", "job:m-pin"])
        self.assertFalse(jobs.load("m-pin").model)
        with mock.patch.object(ask, "draft", side_effect=AssertionError("blocked work stays private")):
            self.assertEqual(tool.suggest(OFFERED, {}), {})
        self.assertEqual(agent("job-edit", "m-pin", "--model", "openai/gpt-6").returncode, 0)
        self.assertEqual(jobs.load("m-pin").model, "openai/gpt-6")
        r = rows["job:m-opus"]
        self.assertEqual((r["was"], r["why"], r["provider"], r["default"]), ("opus", "blocked", "openai", True))

    def test_gone(self):
        self.use("pi", "openai/gpt-5")
        self.job("m-old", 'label = "Old"\nmodel = "openai/gpt-5-mini"\n')
        self.job("m-server", 'label = "Server"\nmodel = "local/z"\n')
        rows = self.rows()
        self.assertEqual({k: (r["why"], r["provider"], r["default"]) for k, r in rows.items()},
                         {"default": ("gone", "openai", False), "job:m-old": ("gone", "openai", True), "job:m-server": ("gone", "local", False)})
        with mock.patch.object(ask, "draft", side_effect=AssertionError("nobody is asked")):
            picks = tool.suggest(OFFERED, {})
        self.assertEqual((picks["default"], picks["job:m-old"]), ("openai/gpt-6", "openai/gpt-6-mini"))
        self.assertNotIn("job:m-server", picks)
        self.assertEqual({k for k in {r["key"] for r in tool.review({})}}, set())  # no list says nothing

    def test_suggests_only_what_is_offered(self):
        self.use("pi", "openai/gpt-6")
        self.job("m-a", 'label = "A"\nmodel = "openrouter/small"\n')
        self.job("m-b", 'label = "B"\nmodel = "openrouter/big"\n')
        picks = [{"key": "job:m-a", "model": "gpt-6-mini"}, {"key": "job:m-b", "model": "made-up"}, {"key": "job:x", "model": "gpt-6"}]
        with mock.patch.object(ask, "draft", return_value={"picks": picks}) as draft:
            self.assertEqual(tool.suggest(OFFERED, {"openai": {"gpt-6": [5, 30]}}), {"job:m-a": "openai/gpt-6-mini"})
        self.assertIn("- gpt-6 ($5 in, $30 out)", draft.call_args[0][0])
        with mock.patch.object(ask, "draft", side_effect=ask.Failed("no")), mock.patch("sys.stderr"):
            self.assertEqual(tool.suggest(OFFERED, {}), {})

    def test_a_job_its_agent_keeps_on_your_server_isnt_told_of(self):
        self.assertEqual(agent("new", "--label", "M private", "--model", "local/q").returncode, 0)
        self.addCleanup(agent, "delete", "m-private")
        self.job("m-x", 'label = "X"\nagent = "m-private"\nmodel = "opus"\n')
        self.use("pi", "openai/gpt-6")
        self.assertEqual(jobs.load("m-x").model, "local/q")
        self.assertEqual(self.rows(), {})

    def test_kept_on_the_default_until_chosen_anew(self):
        self.use("pi", "openai/gpt-6")
        self.job("m-a", 'label = "A"\nmodel = "xai/other"\n')
        tool.keep(["job:m-a"])
        self.assertEqual(self.rows(), {})
        self.use("pi", "openrouter/z")
        self.assertIn("job:m-a", self.rows())
        self.use("pi", "openai/gpt-6")
        self.job("m-a", 'label = "A"\nmodel = "haiku"\n')
        self.assertIn("job:m-a", self.rows())

    def test_bin_agent_keeps_the_other_providers_choice(self):
        self.job("m-a", 'label = "A"\nmodel = "xai/m"\n')
        self.use("pi", "openai/gpt-6")
        self.assertEqual(agent("job-edit", "m-a", "--model", "openai/gpt-6-mini").returncode, 0)
        j = jobs.load("m-a")
        self.assertEqual((j.models, j.model), (("xai/m", "openai/gpt-6-mini"), "openai/gpt-6-mini"))
        self.assertEqual(jobs.describe(j)["model"], "openai/gpt-6-mini")
        self.assertEqual(agent("job-edit", "m-a", "--model", "").returncode, 0)
        self.assertEqual((jobs.load("m-a").models, jobs.load("m-a").model), (("xai/m",), "openai/gpt-6"))
        self.assertEqual(jobs.describe(jobs.load("m-a"))["model"], "")
        self.use("pi", "xai/m")
        self.assertEqual(jobs.load("m-a").model, "xai/m")
        self.assertNotEqual(agent("job-edit", "m-a", "--model", "Not A Model").returncode, 0)

    def test_bin_agent_on_an_agent(self):
        self.assertEqual(agent("new", "--label", "M two", "--model", "xai/m").returncode, 0)
        self.addCleanup(agent, "delete", "m-two")
        self.use("pi", "openai/gpt-6")
        self.assertEqual(agent("edit", "m-two", "--model", "openai/gpt-6-mini").returncode, 0)
        self.assertEqual(agents.load_agent("m-two").models, ("xai/m", "openai/gpt-6-mini"))
        self.assertEqual(agent("edit", "m-two", "--label", "M three").returncode, 0)
        self.addCleanup(agent, "delete", "m-three")
        self.assertEqual(agents.load_agent("m-three").models, ("xai/m", "openai/gpt-6-mini"))

    def test_a_providers_words_for_a_model_thats_gone(self):
        gone = script("job-session").MODEL_GONE
        for said in ("The model `gpt-5` does not exist or you do not have access to it", 'Model "x" not found', "Unknown model: x"):
            self.assertTrue(gone.search(said), said)
        self.assertFalse(gone.search("Rate limit reached. Try again in ~42 min."))

    def test_a_pinned_job_only_takes_a_model_of_its_engine(self):
        self.use("pi", "openai/gpt-6")
        self.job("m-p", 'label = "P"\nengine = "pi"\nmodel = "openai/gpt-5"\n')
        self.assertEqual(self.rows()["job:m-p"]["default"], False)
        for bad in ("", "xai/m"):
            self.assertNotEqual(agent("job-edit", "m-p", "--model", bad).returncode, 0)
        self.assertEqual(agent("job-edit", "m-p", "--model", "openai/gpt-6").returncode, 0)
        self.assertEqual(jobs.load("m-p").model, "openai/gpt-6")


if __name__ == "__main__":
    unittest.main()
