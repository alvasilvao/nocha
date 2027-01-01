"""One question, one answer of a given shape, with no tools (bin/ai-models), on whichever engine is the default."""
import json
import os
import subprocess
import tempfile

import jobs
import netproxy
import pi_run
import usage


class Failed(Exception):
    pass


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
    model = jobs.default_model()
    if not model:
        raise Failed(pi_run.NEEDS_MODEL)
    pi, proxy = pi_run.Pi(model), None
    env = dict(os.environ)
    cmd = [*pi.base([]), "--no-session"]
    env.update(pi.environment())
    if pi.local():  # its server is only reached through a proxy of ours
        timeout = LOCAL_TIMEOUT
        proxy = netproxy.Proxy(False, service=pi.hosts(), model=pi.server())
        env.update(proxy.env(proxy.start()))
        for k in ("NO_PROXY", "no_proxy"):
            env.pop(k, None)
    else:
        env.pop("NODE_USE_ENV_PROXY", None)  # not confined: no proxy of ours
    asked = f"{prompt}\n\nAnswer with one JSON object and nothing else, matching this schema:\n{json.dumps(schema)}"
    try:
        with tempfile.TemporaryDirectory(prefix="draft-") as cwd:
            r = subprocess.run(cmd, cwd=cwd, env=env, input=asked, capture_output=True, text=True, timeout=timeout)
    finally:
        if proxy:
            proxy.close()
    meter = usage.Meter("pi")
    for line in r.stdout.splitlines():
        meter.feed(as_object(line))
    usage.record(meter, {"kind": "draft"})
    ends = [pi.end(ev) for line in r.stdout.splitlines() if (ev := as_object(line)) and pi.end(ev)]
    ok, said = ends[-1] if ends else (False, (r.stderr or r.stdout).strip())
    d = as_object(said) if ok else None
    if not ok:
        raise Failed(said[:300] or "Pi failed")
    if not isinstance(d, dict):
        raise Failed("The draft wasn't in the expected shape")
    return d
