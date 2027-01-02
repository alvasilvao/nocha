"""A script for a job, proposed by an agent: shown to me whole, made only when I say yes, tried before it counts (lib/gather.py
runs it).

An agent asks in its answer's ```nocha block, for one thing: `propose-job` (Nocha's DM: a new job with a script) or
`propose-script` (a job's own thread, or Nocha's DM: another script for a job there is, or none). bin/bot-reply adds review()
to the answer and keeps the plan with it. My yes in the app (web/src/server/thread-actions.server.ts) comes to accept()
(bin/job-gather) with the message as I saw it: what's made is what it shows, or nothing is.
"""
import dataclasses
import difflib
import json
import re
import unicodedata

import agents
import dm_actions
import gather
import jobs
import permissions
import scheduler
from dm_actions import Refused

# Each: the fields it needs, and those it may have.
PLANS = {
    "propose-job": ({"label", "schedule", "prompt", "script", "uses", "does"}, {"agent", "icon", "instructions", "access", "timezone"}),
    "propose-script": ({"job"}, {"script", "uses", "does", "remove"}),
}
SCRIPT_MAX, LINE_MAX, DOES_MAX = 12_000, 160, 500
SHOWN = 1500  # characters of a test's output under the answer
UNTESTED = "untested"  # jobs/<job>/gather/untested: made by a plan, paused as its script didn't work yet


def take(actions, job=None):
    """The plan among an answer's actions, checked; None if there's none. job: the thread's own, the only one it may
    name. Raises Refused."""
    found = [a for a in actions if isinstance(a, dict) and a.get("do") in PLANS]
    if not found:
        return None
    if len(actions) != 1:
        raise Refused("A script is proposed alone: one plan, and nothing else in the block. Nothing was changed")
    return checked({**found[0], "job": job} if job and found[0]["do"] == "propose-script" else found[0])


def checked(plan):
    """A plan as it's kept and shown, or Refused. It comes back from a message, so it's checked again on my yes."""
    if not isinstance(plan, dict) or plan.get("do") not in PLANS:
        raise Refused("That isn't a plan for a script")
    needs, may = PLANS[plan["do"]]
    remove = plan.get("remove") is True
    if plan["do"] == "propose-script" and not remove:
        needs = needs | {"script", "uses", "does"}
    if missing := sorted(k for k in needs if not plan.get(k)):
        raise Refused(f"The plan needs {', '.join(missing)}")
    if extra := sorted(set(plan) - needs - may - {"do"}):
        raise Refused(f"The plan doesn't take {', '.join(extra)}")
    plan = {k: v for k, v in plan.items() if k != "remove" or remove}
    if plan["do"] == "propose-job":
        # The same checks as a job made at once.
        dm_actions._checked({"do": "new-job", **{k: v for k, v in plan.items() if k not in ("do", "script", "uses", "does")}})
        plan["label"] = plain(plan["label"], 60)
        readable(plan.get("icon", ""), "icon", lines=False)
        for p in [x for k in ("read", "write", "commands") for x in plan.get("access", {}).get(k, []) if isinstance(x, str)]:
            plain(p, 200)
            if "\n" in p:
                raise Refused("A folder's name is one line")
        for k, most in (("prompt", 8000), ("instructions", 4000)):
            if k in plan:
                if len(plan[k].strip()) > most:
                    raise Refused(f"The {k} is at most {most} characters")
                readable(plan[k], k, lines=False)
        plan["schedule"] = [" ".join(t.split()) for t in plan["schedule"]]
        scheduler.check(plan["schedule"])
        if plan.get("timezone") and not jobs.is_time_zone(plan["timezone"]):
            raise Refused(f"{plan['timezone']} isn't a time zone's name, like Europe/Rome")
    else:
        if not isinstance(plan["job"], str):
            raise Refused("job is text")
        plan["job"] = dm_actions._job(plan["job"])
    if remove:
        return {k: plan[k] for k in ("do", "job", "remove")}
    if plan["uses"] not in jobs.GATHER_USES:
        raise Refused('uses is "web" or "notes": a script has one of them, never both')
    for k in ("script", "does"):
        if not isinstance(plan[k], str):
            raise Refused(f"{k} is text")
    plan["does"] = plain(plan["does"], DOES_MAX)
    text = plan["script"].replace("\r\n", "\n").strip("\n") + "\n"
    if len(text) > SCRIPT_MAX:
        raise Refused(f"A script is at most {SCRIPT_MAX} characters")
    readable(text, "script")
    try:
        compile(text, jobs.GATHER, "exec", dont_inherit=True)
    except (SyntaxError, ValueError, RecursionError, MemoryError) as e:
        raise Refused(f"The script isn't Python that reads: {e}") from None
    return {**plan, "script": text}


def readable(text, what, lines=True):
    """Refused when I couldn't see all of it: characters that don't show, or turn the text around them (bidi), and
    lines that go on out of sight."""
    for n, line in enumerate(text.split("\n"), 1):
        if bad := next((c for c in line if c != "\t" and unicodedata.category(c) in ("Cc", "Cf", "Cn", "Co", "Cs", "Zl", "Zp") and (lines or c != "\u200d")), None):
            raise Refused(f"The {what}'s line {n} has a character that doesn't show (U+{ord(bad):04X}): write it as an escape")
        if lines and len(line) > LINE_MAX:
            raise Refused(f"The {what}'s line {n} is longer than {LINE_MAX} characters")


def plain(text, most):
    text = " ".join(text.split())
    if len(text) > most:
        raise Refused(f"“{text[:30]}…” is longer than {most} characters")
    readable(text, "text", lines=False)
    return text


def escaped(text):
    """Words of an agent's as they are, never as Markdown that could hide or dress up the plan."""
    return re.sub(r"([\\`*_{}\[\]()<>!#~|@$:])", r"\\\1", text)


def fenced(text, lang=""):
    longest = max((len(m) for m in re.findall(r"`+", text)), default=0)
    fence = "`" * max(3, longest + 1)
    return f"{fence}{lang}\n{text.rstrip()}\n{fence}"


def current(job):
    return (job.dir / jobs.GATHER).read_text() if job.gather else ""


def place_words(uses, rules):
    if uses == "web":
        return "uses the web. Sees none of your notes, nor this job's results"
    return "no web. Can read: " + escaped(", ".join(permissions.place_words(p) for p in dict.fromkeys([*rules.read, *rules.write])))


def review(plan):
    """What I see under the answer: all that my yes makes."""
    if plan["do"] == "propose-job":
        agent = dm_actions._agent(plan.get("agent") or agents.DEFAULT_AGENT)
        limits = agents.limits(agent)
        rules = dm_actions._rules(plan["access"], "job:data", limits) if "access" in plan else permissions.inherited(limits)
        if plan["uses"] == "web" and not rules.web:
            raise Refused("The script uses the web: the job's access must have it too")
        more = permissions.beyond(rules, limits)
        icon = "".join(list(plan.get("icon", "").strip())[:4]) or "🤖"
        zone = f" (always {escaped(plan['timezone'])} time)" if plan.get("timezone") else ""
        parts = [f"**New job · {escaped(icon)} {escaped(plan['label'])}** · {escaped(agent.label)}'s · {' · '.join(plan['schedule'])}{zone}",
                 escaped(dm_actions._words(rules)),
                 *([f"{escaped(agent.label)}'s other jobs and its DM can then also use: {escaped(', '.join(more))}."] if more else []),
                 "**What it does every run**", fenced(plan["prompt"].strip(), "text"),
                 *(["**Instructions**", fenced(plan["instructions"].strip(), "text")] if plan.get("instructions", "").strip() else []),
                 f"**Its script** · runs first, {place_words(plan['uses'], rules)}", escaped(plan["does"]), fenced(plan["script"], "python"),
                 "Reply **Create job** to confirm, or tell me what to change. I then try the script once: the job starts only if it works."]
    else:
        job = jobs.load(plan["job"])
        old = current(job)
        head = f"**{escaped(job.icon)} {escaped(job.label)}**"
        if plan.get("remove"):
            if not old:
                raise Refused(f"`{job.name}` has no script to remove")
            parts = [f"{head} · remove its script", fenced(old, "python"), "Reply **Remove script** to confirm."]
        else:
            if (job.dir / "prepare").exists():
                raise Refused(f"`{job.name}` has a `prepare` of its own, which you change yourself: it can't have a script of mine too")
            if plan["uses"] == "web" and not job.rules.web:
                raise Refused("The script uses the web, and this job doesn't have it")
            if old == plan["script"] and job.gather == plan["uses"]:
                raise Refused("That's the script it has already")
            change = "\n".join(list(difflib.unified_diff(old.splitlines(), plan["script"].splitlines(), lineterm="", n=3))[2:])
            was = f" (until now: {'the web' if job.gather == 'web' else 'your notes'})" if old and job.gather != plan["uses"] else ""
            parts = [f"{head} · {'change its script' if old else 'a script of its own'} · runs first, {place_words(plan['uses'], job.rules)}{was}",
                     escaped(plan["does"]), fenced(change, "diff") if old and change else fenced(plan["script"], "python"),
                     "Reply **Use script** to confirm, or tell me what to change. I try it once first: "
                     + ("the one it has stays if it doesn't work." if old else "nothing changes if it doesn't work.")]
    return "\n\n---\n\n" + "\n\n".join(parts)


def _commit(job_name, msg, *paths):
    rel = [f"jobs/{job_name}/{p}" if p else f"jobs/{job_name}" for p in paths]
    if dm_actions._git("add", "-A", "--", *rel) == 0:
        dm_actions._git("commit", "-q", "-m", f"{job_name}: {msg}", "--", *rel)


def _resume(name, by):
    dm_actions._tool("agent", "resume", name, "--from", by)


def tried(job, plan):
    """Tries the plan's script: what to say when it worked. Raises gather.Failed."""
    # As the job will be: what its script uses is the plan's to say.
    out = gather.run(dataclasses.replace(job, gather=plan["uses"]), plan["script"], plan["uses"], save=False)
    if out is None:
        return "✅ **Its script works.** It found nothing to do today."
    return "✅ **Its script works.** It gave:\n\n" + fenced(out[:SHOWN] + ("\n…" if len(out) > SHOWN else ""), "text")


def accept(plan, shown, by):
    """My yes. shown: the message's whole text. Returns what was done."""
    plan = checked(plan)
    if not shown.endswith(review(plan)):
        raise Refused("Something changed since I proposed this. Ask me for it again")
    return _new_job(plan, by) if plan["do"] == "propose-job" else _change(plan, by)


def _new_job(plan, by):
    asked = {k: v for k, v in plan.items() if k not in ("do", "script", "uses", "does")}
    # Paused from the start: it never runs before its script is tried.
    made, name = dm_actions.make_job({"do": "new-job", **asked}, by, paused=True)
    d = jobs.JOBS / name
    (d / jobs.GATHER).write_text(plan["script"])
    (d / jobs.MANIFEST).write_text(jobs.with_key((d / jobs.MANIFEST).read_text(), "gather", jobs.toml_text(plan["uses"])))
    (d / "gather").mkdir()
    (d / "gather" / UNTESTED).write_text("Paused until its script works (lib/gather_plan.py).\n")
    _commit(name, f"its script ({by})", "")
    try:
        works = tried(jobs.load(name), plan)
    except gather.Failed as e:
        return f"{made}\n\n" + _failed(e, f"The job is paused. Ask me to fix the script of `{name}`: once it works, the job starts.")
    (d / "gather" / UNTESTED).unlink()
    _resume(name, by)
    return f"{made}\n\n{works}"


def _failed(e, then):
    return f"⚠️ **Its script didn't work.**\n\n{fenced(str(e), 'text')}\n\n{then}"


def _change(plan, by):
    name = plan["job"]
    with dm_actions.job_lock(name):
        job = jobs.load(name)
        script, manifest = job.dir / jobs.GATHER, job.dir / jobs.MANIFEST
        if plan.get("remove"):
            manifest.write_text(jobs.with_key(manifest.read_text(), "gather", None))
            script.unlink()
            _commit(name, f"removed its script ({by})", jobs.MANIFEST, jobs.GATHER)
            return f"🗑 **Removed the script** of `{name}`."
        try:
            works = tried(job, plan)
        except gather.Failed as e:
            return _failed(e, "Nothing was changed. Ask me to fix it.")
        before = (script.read_text() if job.gather else None, manifest.read_text())
        try:
            script.write_text(plan["script"])
            manifest.write_text(jobs.with_key(before[1], "gather", jobs.toml_text(plan["uses"])))
            jobs.load(name)
        except (OSError, jobs.JobError):
            manifest.write_text(before[1])
            script.write_text(before[0]) if before[0] is not None else script.unlink(missing_ok=True)
            raise
        _commit(name, f"{'changed its' if before[0] is not None else 'a'} script ({by})", jobs.MANIFEST, jobs.GATHER)
    untested, resumed = job.dir / "gather" / UNTESTED, ""
    if untested.exists():  # paused only for this
        untested.unlink()
        if job.paused:
            _resume(name, by)
            resumed = "\n\n▶️ The job now runs on its times."
    return f"✏️ **{'Changed the' if before[0] is not None else 'Added a'} script** of `{name}`.\n\n{works}{resumed}"


HOW = (
    "The script is one Python file with only the standard library, at most 12,000 characters, in lines of at most 160. What it "
    "prints goes in the job's prompt, where `{{CONTEXT}}` is alone on a line, or at the end: print little, and only what the run "
    "needs. With nothing new to do it exits 10: the run is skipped, and costs nothing. When something is wrong (a page that "
    "changed, no data) it must fail with a clear error, never print less: I'm told in ~alerts. "
    "One with the web that fails is run again after 1 and 5 minutes, so it needs no retries of its own. It has 60 seconds. `uses` is "
    "`web` (urllib works; it sees none of my notes, nor the job's own folder) or `notes` (reads what the job may, under "
    "the folders in `NOTES_DIR` and `JOB_DIR`; no network): never both. Files it writes in the folder it starts in, with plain "
    "names, are there the next time (what it already gave, say), once the run has worked. Nothing else can be written. "
    "`does`: what it does, in a sentence or two in plain words.")
WHEN = (
    "A script is worth it when a step is the same every run: fetching from an address, comparing with last time, taking out "
    "duplicates, counting, or skipping the run when nothing is new. When a job needs the same data every run (numbers, a feed, "
    "a fixed page) and a stable public address gives it without a key, it should have a script, even if searching could find it. "
    "Search is for when the sources or the question change from run to run. What takes reading, judgement or writing stays "
    "in the job's prompt. Never put a key or password in a script.")


def dm_text():
    """For Nocha's DM, after how it makes jobs (dm_actions.actions_text)."""
    return "\n".join([
        f"A job can have a script that runs before it. {WHEN} You can't make one at once: propose it, as the only action in the block. "
        "The app shows me the plan with all of the script, asks for my yes, then tries it.",
        "- `propose-job`: as `new-job` with a prompt (label, schedule, timezone?, prompt, agent?, icon?, instructions?, access?), and script, uses, does. "
        "For a script that uses the web, its agent, and access if you give it, have the web too.",
        "- `propose-script`: job, script (the whole file), uses, does: a script for a job there is, or a new version of it "
        f"(read its `{jobs.GATHER}` first). Or job and `\"remove\": true`.",
        HOW,
    ]) + "\n"


def thread_text(job):
    """For {{EDITABLE}} in lib/reply-prompt.md, in a job's thread."""
    if (job.dir / "prepare").exists():
        return ""
    has = (f"You have a script, `{jobs.GATHER}`, which runs before you (it uses the {job.gather}): I approved it, and you can't edit it."
           if job.gather else "You can have a script that runs before you.")
    return (f"- {has} {WHEN} When I ask for one, or for a change to it, propose it: say why in a line, and end with one block like this, with the whole "
            "file. The app shows me all of it and asks for my yes, then tries it:\n\n```nocha\n"
            + json.dumps([{"do": "propose-script", "uses": "web" if job.rules.web else "notes", "does": "…", "script": "import json\n…"}], ensure_ascii=False)
            + f"\n```\n\n  To remove it: `[{{\"do\": \"propose-script\", \"remove\": true}}]`. {HOW}"
            + ("" if job.rules.web else " You don't have the web, so yours can only use `notes`."))
