"""lib/usage.py: what each AI call used, kept in usage.jsonl."""
import json
import os
import time
import unittest

from support import jobs, make_job
import usage


def result(cost, tokens, session="s1", turns=2):
    return {"type": "result", "session_id": session, "num_turns": turns, "total_cost_usd": cost,
            "modelUsage": {"opus": {"inputTokens": tokens, "outputTokens": tokens, "cacheReadInputTokens": 0,
                                    "cacheCreationInputTokens": 0, "costUSD": cost}}}


def meter(*events):
    m = usage.Meter()
    for ev in events:
        m.feed(ev)
    return m


RUN = {"kind": "run", "job": "yoga", "agent": "tutor"}
REPLY = {**RUN, "kind": "reply"}


class Usage(unittest.TestCase):
    def setUp(self):
        self.clean()
        self.addCleanup(self.clean)

    def clean(self):
        usage.FILE.unlink(missing_ok=True)
        for p in jobs.LOGS.glob("*.jsonl"):
            p.unlink()

    def test_helpers_cost_but_the_turns_and_the_main_model_are_the_runs(self):
        used = {"input": 10, "output": 5, "cacheRead": 1, "cacheWrite": 0, "cost": {"total": 0.1}}
        said = {"type": "message_end", "message": {"role": "assistant", "model": "gpt", "usage": used}}

        def helper(model, tool="agent"):
            return {"type": "tool_execution_update", "toolName": tool, "partialResult": {"details": {"helper": {"model": model, "usage": used}}}}
        m = meter(said, helper("gpt"), helper("small"), helper("gpt", "bash"),
                  {"type": "tool_execution_update", "toolName": "agent", "partialResult": {"content": []}})
        d = m.line(RUN, 1)
        self.assertEqual((d["turns"], d["main"], d["cost"]), (1, "gpt", 0.3))
        self.assertEqual((d["models"]["gpt"]["in"], d["models"]["small"]["in"]), (20, 10))

    def test_main_and_supporting_searches_survive_enrichment(self):
        init = {"type": "system", "subtype": "init", "model": "opus"}
        end = result(0.5, 100)
        end["modelUsage"]["opus"]["webSearchRequests"] = 0
        end["modelUsage"]["haiku"] = {"costUSD": 0.02, "webSearchRequests": 2}
        name = "yoga-20261201-050000.jsonl"
        (jobs.LOGS / name).write_text(json.dumps(init) + "\n" + json.dumps(end) + "\n")
        d = meter(init, end).line(RUN, 123, log=name)
        self.assertEqual((d["main"], d["searches"]), ("opus", {"opus": 0, "haiku": 2}))
        old = {k: v for k, v in d.items() if k not in ("main", "searches")}
        usage.FILE.write_text(json.dumps(old) + "\ninvalid\n")
        self.assertEqual(usage.enrich_runs(), 1)
        self.assertEqual(usage.enrich_runs(), 0)
        self.assertEqual(usage.lines(), [d])
        self.assertTrue(usage.FILE.read_text().endswith("invalid\n"))
        self.assertEqual(meter(init, end).line(RUN, 123, resumed=True)["searches"], {})

    def test_pi_run_does_not_invent_searches(self):
        d = meter({"type": "message_end", "message": {"role": "assistant", "model": "gpt",
                  "usage": {"cost": {"total": 0.1}}}}).line(RUN, 123)
        self.assertEqual((d["main"], d["searches"]), ("gpt", {}))

    def test_a_reply_counts_only_what_it_added_to_its_session(self):
        usage.record(meter(result(0.5, 100)), RUN)
        usage.record(meter(result(0.6, 130)), REPLY, resumed=True)
        usage.record(meter(result(0.9, 200)), REPLY, resumed=True)
        self.assertEqual([d["cost"] for d in usage.lines()], [0.5, 0.1, 0.3])
        self.assertEqual([d["models"]["opus"]["in"] for d in usage.lines()], [100, 30, 70])

    def test_totals_that_start_again_are_the_calls_own(self):
        usage.record(meter(result(0.5, 100)), RUN)
        usage.record(meter(result(0.2, 40)), REPLY, resumed=True)
        self.assertEqual(usage.lines()[1]["cost"], 0.2)

    def test_what_isnt_known_is_null_not_zero(self):
        usage.record(meter({"type": "assistant", "message": {"model": "opus"}}), RUN)  # stopped before its result
        usage.record(meter(result(3, 100, "unseen")), REPLY, resumed=True)  # a session's totals, its start unknown
        self.assertEqual([d["cost"] for d in usage.lines()], [None, None])
        usage.record(meter(result(3.5, 120, "unseen")), REPLY, resumed=True)
        self.assertEqual(usage.lines()[2]["cost"], 0.5)

    def test_a_call_that_used_no_model_isnt_kept(self):
        usage.record(meter({"type": "result", "session_id": "x", "total_cost_usd": 0, "modelUsage": {}}), RUN)
        usage.record(meter({"type": "assistant", "message": {"model": "<synthetic>"}}), RUN)  # refused at the limit
        self.assertEqual(usage.lines(), [])

    def test_several_results_in_one_run_are_one_total(self):
        usage.record(meter(result(0.6, 100, turns=12), result(0.6, 100, turns=1)), RUN)
        self.assertEqual([(d["cost"], d["turns"]) for d in usage.lines()], [(0.6, 13)])

    def test_pi_adds_up_its_messages(self):
        def said(cost):
            return {"type": "message_end", "message": {"role": "assistant", "model": "gpt", "usage": {
                "input": 10, "output": 5, "cacheRead": 1, "cacheWrite": 0, "cost": {"total": cost}}}}
        usage.record(meter({"type": "message_end", "message": {"role": "user"}}, said(0.1), said(0.2)), REPLY, resumed=True)
        d = usage.lines()[0]
        self.assertEqual((d["engine"], d["cost"], d["turns"], d["models"]["gpt"]["in"]), ("pi", 0.3, 2, 20))

    def test_a_failure_to_keep_it_never_reaches_the_run(self):
        usage.record(object(), RUN)

    def test_earlier_transcripts_are_counted_once(self):
        make_job("yoga", "", {"prompt.md": "p"})
        for name, ev in (("yoga-20261201-050000", result(0.5, 100)), ("yoga-reply-20261201-060000", result(0.7, 150)),
                         ("gone-20261202-050000", result(0.1, 10, "s2")), ("claude-reply-20261203-050000", result(0.2, 20, "s3")),
                         ("yoga-20261204-050000", {"type": "assistant", "message": {"model": "opus"}})):
            (jobs.LOGS / f"{name}.jsonl").write_text("not json\n" + json.dumps(ev) + "\n")
        going = jobs.LOGS / "yoga-20261204-050000.jsonl"  # no end yet: still going, for all we know
        self.assertEqual(usage.import_logs(), 4)
        self.assertIsNone(usage.import_logs())
        self.assertEqual([(d["job"], d["agent"], d["kind"], d["cost"]) for d in usage.lines()],
                         [("yoga", "nocha", "run", 0.5), ("yoga", "nocha", "reply", 0.2), ("gone", None, "run", 0.1),
                          (None, "nocha", "chat", 0.2)])
        usage.FILE.unlink()
        old = time.time() - 86400
        os.utime(going, (old, old))
        self.assertEqual(usage.import_logs(), 5)

    def test_the_run_that_makes_the_file_is_counted_once(self):
        make_job("yoga", "", {"prompt.md": "p"})
        name = "yoga-20261201-050000.jsonl"
        (jobs.LOGS / name).write_text(json.dumps(result(0.5, 100)) + "\n")
        usage.record(meter(result(0.5, 100)), RUN, log=name)
        usage.record(meter(result(0.5, 100)), RUN, log=name)
        self.assertEqual([d["cost"] for d in usage.lines()], [0.5])


if __name__ == "__main__":
    unittest.main()
