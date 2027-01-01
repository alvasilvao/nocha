"""One question, one answer of a given shape, with no tools (bin/ai-models), on whichever engine is the default."""
import json
import shutil
import subprocess

import jobs
import landlock
import netproxy
import pi_run
import runner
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
    # Confined like a run, though it has no tools: pi runs a stored key that starts with "!" as a command, and a run
    # with a shell can write the file they're in.
    if landlock.abi() < 1:
        raise Failed("This needs Landlock (Linux 5.13 or later)")
    if not landlock.holds(jobs.ROOT):
        raise Failed(landlock.REFUSED)
    pi = pi_run.Pi(model)
    if pi.local():
        timeout = LOCAL_TIMEOUT
    asked = f"{prompt}\n\nAnswer with one JSON object and nothing else, matching this schema:\n{json.dumps(schema)}"
    cwd = jobs.STATE / "draft"  # always the same empty folder: each has a sessions folder of its own
    cwd.mkdir(parents=True, exist_ok=True)
    proxy, tmp = netproxy.Proxy(False, service=pi.hosts(), model=pi.server()), None
    try:
        port = proxy.start()
        env = {**runner.run_env(), **pi.environment(), **proxy.env(port)}
        for k in ("NO_PROXY", "no_proxy"):
            env.pop(k, None)
        cmd, tmp = runner.landlocked([*pi.base([]), "--no-session"], cwd, env, [],
                                     read=runner.read_places(cwd, pi=pi), port=port, own=[pi.folder()])
        r = subprocess.run(cmd, cwd=cwd, env=env, input=asked, capture_output=True, text=True, timeout=timeout)
    finally:
        proxy.close()
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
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
