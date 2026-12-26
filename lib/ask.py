"""One question, one answer of a given shape, with no tools: the drafts of a new job or agent
(bin/job-draft, bin/agent-draft), on whichever engine is the default."""
import json
import os
import subprocess
import tempfile

import claude_run
import jobs
import netproxy
import pi_run
import usage


class Failed(Exception):
    pass


def conversation(argv, max_len=2000, max_turns=20):
    """A draft's arguments, as (messages, last draft): one sentence, or --chat JSON ({"messages":
    [{"role", "text"}], "draft"}). None when the last message isn't the person's, or says nothing."""
    try:
        if len(argv) == 2 and argv[0] == "--chat":
            d = json.loads(argv[1])
            messages, draft = d.get("messages") or [], d.get("draft")
        elif len(argv) == 1:
            messages, draft = [{"role": "user", "text": argv[0]}], None
        else:
            return None
        messages = [{"role": m["role"], "text": str(m["text"]).strip()[:max_len]} for m in messages][-max_turns:]
    except (ValueError, KeyError, TypeError, AttributeError):
        return None
    if not messages or messages[-1]["role"] != "user" or not messages[-1]["text"]:
        return None
    return messages, draft


def transcript(messages, draft):
    """The conversation and the draft so far, to end a draft's prompt with."""
    before = ""
    if draft:
        before = f"# Your draft so far\n\nKeep what they didn't ask to change.\n\n{json.dumps(draft, ensure_ascii=False)}\n\n"
    said = "\n".join(f"{'Them' if m['role'] == 'user' else 'You'}: {m['text']}" for m in messages)
    return f"{before}# The conversation\n\n{said}"


def as_object(text):
    """The JSON object in an answer (a model may fence it or talk around it), else None."""
    start, end = text.find("{"), text.rfind("}")
    try:
        d = json.loads(text[start:end + 1]) if start >= 0 else None
    except ValueError:
        return None
    return d if isinstance(d, dict) else None


LOCAL_TIMEOUT = 900  # a model on your own computer may be slow


def draft(prompt, schema, timeout=180):
    pi, proxy = pi_run.engine_of(None), None
    env = dict(os.environ)
    if pi:
        cmd = [*pi.base([]), "--no-session"]
        env.update(pi.environment())
        if pi.local():  # its server is only reached through a proxy of ours
            timeout = LOCAL_TIMEOUT
            proxy = netproxy.Proxy(False, service=pi.hosts(), model=pi.server())
            env.update(proxy.env(proxy.start()))
            for k in ("NO_PROXY", "no_proxy"):
                env.pop(k, None)
        else:
            env.pop("NODE_USE_ENV_PROXY")  # not confined: no proxy of ours
        asked = f"{prompt}\n\nAnswer with one JSON object and nothing else, matching this schema:\n{json.dumps(schema)}"
    else:
        cmd = [claude_run.CLAUDE, "-p", "--tools", "", "--strict-mcp-config", "--permission-mode", "dontAsk",
               "--output-format", "json", "--json-schema", json.dumps(schema),
               "--model", os.environ.get("JOB_DRAFT_MODEL") or jobs.model_for("claude", jobs.default_engine()[1]) or "sonnet"]
        asked = prompt
    try:
        with tempfile.TemporaryDirectory(prefix="draft-") as cwd:
            r = subprocess.run(cmd, cwd=cwd, env=env, input=asked, capture_output=True, text=True, timeout=timeout)
    finally:
        if proxy:
            proxy.close()
    meter = usage.Meter()
    for line in r.stdout.splitlines():
        meter.feed(as_object(line))
    usage.record(meter, {"kind": "draft"})
    if pi:
        ends = [pi.end(ev) for line in r.stdout.splitlines() if (ev := as_object(line)) and pi.end(ev)]
        ok, said = ends[-1] if ends else (False, (r.stderr or r.stdout).strip())
        d = as_object(said) if ok else None
    else:
        out = as_object(r.stdout)
        if out is None:
            raise Failed(f"Claude didn't answer: {(r.stderr or r.stdout).strip()[:300]}")
        ok, said = not out.get("is_error"), str(out.get("result") or "Claude failed")
        d = out.get("structured_output") or (as_object(said) if ok else None)
    if not ok:
        raise Failed(said[:300] or f"{'pi' if pi else 'Claude'} failed")
    if not isinstance(d, dict):
        raise Failed("The draft wasn't in the expected shape")
    return d
