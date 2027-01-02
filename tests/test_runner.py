"""lib/runner.py: the rules a run gets (run_rules), the vault's, and the OS confinement (Landlock)."""
import os
import pathlib
import shutil
import subprocess
import sys
import time
import unittest

from support import HOME, NOTES, runner, jobs, make_job, vault_rules
import permissions  # noqa: E402
import access
import landlock
import pi_run
from nocha_home import KEPT


def settings_of(p):
    return p["allow"], p["deny"]


# Read later's articles, which no run reads.
NO_ARTICLES = f"Read(/{NOTES}/Reading/**)"


class VaultRules(unittest.TestCase):
    def setUp(self):
        vault_rules("Jobs", "Archive")

    def test_anchored_to_the_vault(self):
        self.assertEqual(runner.anchored("Edit(./Daily/**)", NOTES), f"Edit(/{NOTES}/Daily/**)")
        for rule in ("WebSearch", "Bash(/bin/x:*)", "Read(//abs/**)"):
            self.assertEqual(runner.anchored(rule, NOTES), rule)

    def test_off_limits_folders_stay_read_only_for_the_os_too(self):
        self.assertEqual(access.vault_places(NOTES), ([NOTES], [NOTES / n for n in ("Jobs", "Archive", ".claude", ".git", ".obsidian")]))

    def test_git_obsidian_and_claude_stay_read_only_in_any_write_place(self):
        for n in runner.PROTECTED:  # what other tests left: with any of them there, no .claude is made
            shutil.rmtree(NOTES / n, ignore_errors=True)
            if (NOTES / n).is_file():
                (NOTES / n).unlink()
        kept = runner.protected([NOTES, NOTES / "Daily-missing", HOME / "nowhere.md"])
        self.assertEqual(kept, [NOTES / ".nocha", NOTES / ".git", NOTES / ".obsidian", NOTES / ".claude", NOTES / ".pi", NOTES / "AGENTS.md", NOTES / "CLAUDE.md",
                                NOTES / ".gitignore", NOTES / ".gitattributes"])
        self.assertTrue((NOTES / ".claude").is_dir())  # made, so a run can't make its own

    def test_a_jobs_setup_stays_read_only_when_it_may_write_its_folder(self):
        job = make_job("whole", '[rules]\nwrite = ["job"]\n', {"prompt.md": "p", "pages.py": "x"})
        kept = runner.protected(permissions.writable(job))
        for n in ("pages.py", "scripts.txt", "job.toml", "prompt.md", "instructions.md", "prepare", "after", "scripts", ".git", ".claude"):
            self.assertIn(job.dir / n, kept)

    def test_a_folder_articles_were_in_before_stays_unread(self):
        noted = jobs.ROOT / "state" / "reading-folders"
        noted.write_text("Old reading\n")
        self.addCleanup(noted.unlink)
        deny = settings_of(runner.run_rules(NOTES))[1]
        self.assertIn(f"Read(/{NOTES}/Old reading/**)", deny)
        self.assertIn(NO_ARTICLES, deny)

    def test_claude_in_the_nocha_follows_the_vaults_rules(self):
        allow, deny = settings_of(runner.run_rules(NOTES))
        self.assertEqual((allow, deny), (jobs.conversation_rules()[0], [*jobs.conversation_rules()[1], NO_ARTICLES]))


class JobRules(unittest.TestCase):
    def setUp(self):
        vault_rules("Jobs")
        self.job = make_job("r", '[rules]\nweb = true\nread = ["job"]\nwrite = ["job:data", "job:scratch"]\n', {"prompt.md": "p"})
        (self.job.dir / "scratch").mkdir()

    def test_a_scheduled_run_gets_its_jobs_rules_only(self):
        allow, deny = settings_of(runner.run_rules(self.job.dir))
        ours, none = permissions.tool_rules(self.job)
        self.assertEqual((allow, deny), (ours, [*none, NO_ARTICLES]))

    def test_a_reply_writes_only_what_its_given_and_never_what_the_vault_refuses(self):
        d = self.job.dir
        allow, deny = settings_of(runner.run_rules(d, writable=[d / "prompt.md", d / "scratch"], vault=NOTES))
        self.assertNotIn(f"Edit(/{d}/data/**)", allow)  # its results aren't a reply's to change
        self.assertIn(f"Edit(/{d}/prompt.md)", allow)
        self.assertIn(f"Edit(/{d}/scratch/**)", allow)
        self.assertIn("WebSearch", allow)  # what it may do besides writing stays
        self.assertNotIn(f"Edit(/{NOTES}/**)", allow)  # it has the web: not the vault's allow rules
        self.assertEqual(deny, [*(f"Edit(/{NOTES}/{p})" for p in ("Jobs/**", *KEPT)), NO_ARTICLES])

    def test_a_reply_has_no_web_when_its_job_has_none_whatever_the_vault_allows(self):
        vault_rules()
        offline = make_job("offline", '[rules]\nweb = false\nread = ["job"]\nwrite = ["job:data"]\n', {"prompt.md": "p"})
        allow, _ = settings_of(runner.run_rules(offline.dir, writable=[offline.dir / "prompt.md"], vault=NOTES))
        self.assertFalse({"WebSearch", "WebFetch"} & set(allow))
        self.assertIn(f"Edit(/{NOTES}/**)", allow)  # the vault's other rules stay
        # A job with the web keeps it, and gets none of what the vault allows; Claude in Nocha has the vault's.
        allow, _ = settings_of(runner.run_rules(self.job.dir, writable=[], vault=NOTES))
        self.assertIn("WebFetch", allow)
        self.assertNotIn(f"Edit(/{NOTES}/**)", allow)
        self.assertIn("WebSearch", settings_of(runner.run_rules(NOTES))[0])

    def test_a_thread_of_a_web_job_sees_only_its_jobs_notes(self):
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", True)
        for d in ("Study", "Plans", "Private"):
            (NOTES / d).mkdir(exist_ok=True)
            self.addCleanup(shutil.rmtree, NOTES / d, True)
        rules = '[rules]\nweb = {}\nread = ["job", "notes:Study"]\nwrite = ["job:data", "notes:Plans"]\n'
        web = make_job("webby", rules.format("true"), {"prompt.md": "p"})
        may = access.thread(web)
        write, keep, read = may.write, may.keep, may.read
        home = permissions.home_notes(web)
        self.assertTrue(home.is_dir())
        self.assertEqual(write, [NOTES / "Plans"])  # its own Notes/ is in Jobs/, which the vault keeps from edits
        self.assertEqual(keep, [])
        self.assertEqual(sorted(read), sorted([NOTES / "Plans", home, NOTES / "Study"]))
        # Without the web: the vault, by its own rules.
        offline = make_job("offline", rules.format("false"), {"prompt.md": "p"})
        may = access.thread(offline)
        self.assertEqual((may.write, may.keep, may.read), ([NOTES], [NOTES / n for n in ("Jobs", ".claude", ".git", ".obsidian")], [NOTES]))
        # A Notes/ that's a link elsewhere isn't followed.
        home.rmdir()
        home.symlink_to(NOTES / "Private")
        with self.assertRaises(jobs.JobError):
            access.thread(web)


def fake_pi(folder, script):
    """A stand-in for Pi: a shell script in folder, made the one runner runs."""
    fake = folder / "pi"
    fake.write_text("#!/bin/sh\n" + script)
    fake.chmod(0o755)
    return str(fake)


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Confined(unittest.TestCase):
    """runner.run(confine=…): Landlock, stops and limits (docs/what-a-job-can-do.md)."""

    def setUp(self):
        self.d = HOME / "confined"
        shutil.rmtree(self.d, ignore_errors=True)
        (self.d / "job").mkdir(parents=True)
        self.old = (pi_run.Pi.program, runner.MEMORY_MAX, os.environ["HOME"])

    def tearDown(self):
        pi_run.Pi.program, runner.MEMORY_MAX, os.environ["HOME"] = self.old

    def test_the_command_it_runs(self):
        w = self.d / "w"
        w.mkdir()
        env = {}
        cmd, tmp = runner.landlocked(["pi"], self.d / "job", env, [w, self.d / "missing"], keep=[w / "gone"],
                                         read=[w, self.d / "missing"], port=4321, own=[pi_run.Pi("openai/test").sessions(self.d / "job")])
        shutil.rmtree(tmp)
        self.assertIn(str(pi_run.Pi("openai/test").sessions(self.d / "job")), cmd)  # its own sessions' folder, made first
        self.assertIn(str(w), cmd)
        self.assertFalse(any("missing" in a or "gone" in a for a in cmd))  # only what exists
        self.assertEqual(cmd[cmd.index("--read") + 1:cmd.index("--connect")], [str(w)])
        self.assertEqual(cmd[cmd.index("--connect") + 1:cmd.index("--own")], ["4321"])  # its proxy only
        self.assertEqual(env["TMPDIR"], tmp)

    def result_of(self, script, **kw):
        pi_run.Pi.program = fake_pi(self.d / "bin", script)
        sid, ok, result = runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), **kw)
        self.assertTrue(ok, result)
        return result

    def test_a_command_gets_nothing_of_pis(self):
        """What lib/pi-rules.ts puts before each command, inside the run's own confinement."""
        (self.d / "bin").mkdir()
        (self.d / "job/data").mkdir()
        (self.d / "job/secret").mkdir()
        (self.d / "job/secret/s").write_text("s")
        folder = pi_run.Pi("openai/test").folder()
        (folder / "auth.json").write_text("{}")
        self.addCleanup((folder / "auth.json").unlink)
        script = f"""
cat >/dev/null
cat > "$TMPDIR/try.sh" <<'END'
t() {{ n=$1; shift; "$@" >/dev/null 2>&1 && printf '%s ' "$n"; }}
t auth cat {folder}/auth.json
t plant sh -c 'echo x >> {folder}/auth.json'
t sessions ls {jobs.STATE}/pi-sessions/*confined-job
t pi cat /proc/$1/environ
t pitmp sh -c "echo x > $2/x"
t denied cat secret/s
t data sh -c 'echo x > data/r.md && cat data/r.md'
t tmp sh -c "echo x > $2/cmd/x && cat $2/cmd/x"
END
cat {folder}/auth.json >/dev/null || exit 1
got=$(python3 -c 'import json, os, subprocess, sys
c = json.loads(os.environ["NOCHA_PI_COMMANDS"])
subprocess.run([*c["box"], "sh", "-c", open(os.environ["TMPDIR"] + "/try.sh").read(), "sh", sys.argv[1], os.environ["TMPDIR"]])' $$)
""" + 'printf \'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"%s"}]}]}\\n\' "$got"\n'
        got = self.result_of(script, confine=[self.d / "job/data"], read=[], web=False,
                             rules={"allow": [f"Bash({jobs.BIN}/note:*)"], "deny": ["Read(./secret/**)"]})
        self.assertEqual(got.split(), ["data", "tmp"])

    def test_no_secrets_in_a_runs_environment(self):
        (self.d / "bin").mkdir()
        (runner.jobs.ROOT / ".env").write_text("# push\nVAPID_PRIVATE_KEY=p\nexport VOICE=v\n")
        os.environ.update(VAPID_PRIVATE_KEY="p", VOICE="v", SOME_API_TOKEN="t", PLAIN="ok")
        try:
            got = self.result_of('printf \'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"%s"}]}]}\\n\' '
                                 '"$(env | cut -d= -f1 | grep -E \'^(VAPID|VOICE|SOME|PLAIN)\' | sort | tr \'\\n\' \' \')"\n',
                                 confine=[])
        finally:
            for k in ("VAPID_PRIVATE_KEY", "VOICE", "SOME_API_TOKEN", "PLAIN"):
                os.environ.pop(k)
            (runner.jobs.ROOT / ".env").unlink()
        self.assertEqual(got.split(), ["PLAIN"])

    def test_reads_only_its_places(self):
        (self.d / "bin").mkdir()
        (self.d / "job/job.toml").write_text("x")
        (self.d / "notes/Study").mkdir(parents=True)
        (self.d / "notes/Study/s.md").write_text("s")
        (self.d / "notes/private.md").write_text("p")
        (runner.jobs.ROOT / ".env").write_text("VAPID_PRIVATE_KEY=p\n")
        try:
            got = self.result_of(f"""
r=""
for f in "{self.d}/job/job.toml" "{self.d}/notes/Study/s.md" /etc/hostname "{self.d}/notes/private.md" \\
         "{runner.jobs.ROOT}/.env" "{runner.jobs.ROOT}/nocha.toml"; do
  cat "$f" >/dev/null 2>&1 && r="$r $(basename "$f")"
done
ls "{self.d}/notes" >/dev/null 2>&1 && r="$r LIST"
printf '{{"type":"agent_end","messages":[{{"role":"assistant","stopReason":"stop","content":[{{"type":"text","text":"%s"}}]}}]}}\\n' "$r"
""", confine=[], read=[self.d / "notes/Study"])
        finally:
            (runner.jobs.ROOT / ".env").unlink()
        self.assertEqual(got.split(), ["job.toml", "s.md", "hostname", "nocha.toml"])

    def test_no_shell_where_the_users_session_is_reachable(self):
        (self.d / "bin").mkdir()
        pi_run.Pi.program = fake_pi(self.d / "bin", 'printf \'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"ran"}]}]}\\n\'\n')
        shell = {"allow": ["Bash"]}
        old = runner.user_runtime
        try:
            runner.user_runtime = lambda: pathlib.Path("/run/user/1000")
            with self.assertRaisesRegex(runner.ConfineError, "shell = true"):
                runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=shell, confine=[])
            # Only a bare Bash: a list of commands is held by Claude's own check of each command.
            some = {"allow": ["Bash(/x/bin/note:*)"]}
            self.assertTrue(runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=some, confine=[])[1])
            runner.user_runtime = lambda: None  # Docker
            self.assertTrue(runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=shell, confine=[])[1])
        finally:
            runner.user_runtime = old

    def test_no_run_where_landlock_refuses_nochas_folders(self):
        old = landlock.holds
        try:
            landlock.holds = lambda folder: False  # Docker Desktop with VirtioFS
            with self.assertRaisesRegex(runner.ConfineError, "gRPC FUSE"):
                runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), confine=[])
        finally:
            landlock.holds = old

    def test_no_commands_where_the_network_isnt_held(self):
        (self.d / "bin").mkdir(exist_ok=True)
        pi_run.Pi.program = fake_pi(self.d / "bin", 'printf \'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"ran"}]}]}\\n\'\n')
        rules = lambda *allow: {"allow": list(allow)}  # noqa: E731
        old_abi, old_rt = landlock.abi, runner.user_runtime
        try:
            landlock.abi, runner.user_runtime = (lambda: 3), (lambda: None)  # Docker, an older kernel
            for allow in (["Bash"], ["Bash(curl:*)"]):
                with self.assertRaisesRegex(runner.ConfineError, "older than 6.7"):
                    runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=rules(*allow), confine=[])
            # The code's own tools, and no commands at all, still run.
            for allow in ([f"Bash({jobs.BIN}/note:*)"], ["WebSearch"]):
                self.assertTrue(runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=rules(*allow), confine=[])[1])
        finally:
            landlock.abi, runner.user_runtime = old_abi, old_rt

    def test_no_commands_where_files_arent_supervised(self):
        (self.d / "bin").mkdir(exist_ok=True)
        pi_run.Pi.program = fake_pi(self.d / "bin", 'printf \'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"ran"}]}]}\\n\'\n')
        rules = lambda *allow: {"allow": list(allow)}  # noqa: E731
        old_look, old_abi, old_rt = landlock._can_look, landlock.abi, runner.user_runtime
        try:
            landlock._can_look, landlock.abi, runner.user_runtime = (lambda: False), (lambda: 4), (lambda: None)
            for allow in (["Bash"], ["Bash(curl:*)"]):
                with self.assertRaisesRegex(runner.ConfineError, "ptrace_scope"):
                    runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=rules(*allow), confine=[])
            # The code's own tools don't change files outside their places, and no commands at all is fine.
            for allow in ([f"Bash({jobs.BIN}/note:*)"], ["WebSearch"]):
                self.assertTrue(runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), rules=rules(*allow), confine=[])[1])
        finally:
            landlock._can_look, landlock.abi, runner.user_runtime = old_look, old_abi, old_rt

    @unittest.skipUnless(landlock.abi() >= 4, "the network isn't limited here (Linux 6.7 or later)")
    def test_the_network_only_through_its_proxy(self):
        import socket
        nocha = socket.socket()
        nocha.bind(("127.0.0.1", 0))
        nocha.listen(5)
        port = nocha.getsockname()[1]
        (self.d / "bin").mkdir()
        probe = self.d / "probe.py"
        probe.write_text(f"""
import socket, urllib.request, urllib.error
out = []
try:
    socket.create_connection(("127.0.0.1", {port}), timeout=3); out.append("DIRECT")
except OSError:
    out.append("direct-refused")
for url in ("http://127.0.0.1:{port}/", "http://example.com/"):
    try:
        urllib.request.urlopen(url, timeout=10); out.append("GOT")
    except urllib.error.HTTPError as e:
        out.append(str(e.code) + ("-no-web" if "no web access" in e.read().decode() else ""))
    except OSError as e:
        out.append("error")
print(" ".join(out))
""")
        try:
            got = self.result_of(f'r=$("{sys.executable}" "{probe}")\n'
                                 'printf \'{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"%s"}]}]}\\n\' "$r"\n',
                                 confine=[], read=[self.d], web=False)
        finally:
            nocha.close()
        # Not Nocha directly; through the proxy nothing but Claude's own service with web = false
        # (test_netproxy.py: what it lets through with web = true).
        self.assertEqual(got.split(), ["direct-refused", "403-no-web", "403-no-web"])
        self.assertIn("no web access", (self.d / "t.jsonl").read_text())  # said in the run's log

    def test_only_its_own_pi_session_folder_is_writable(self):
        (self.d / "bin").mkdir()
        pi = pi_run.Pi("openai/test")
        own = pi.sessions(self.d / "job")
        other = pi.sessions(self.d / "other")
        self.result_of(f'touch "{own}/allowed"; touch "{other}/blocked" 2>/dev/null || true\n'
                       + 'echo \'{"type":"agent_end","messages":[{"role":"assistant","content":[]}]}\'\n', confine=[])
        self.assertTrue((own / "allowed").exists())
        self.assertFalse((other / "blocked").exists())

    def test_a_stop_reaches_pi(self):
        # SIGTERM for whoever runs it (Stop in a thread, a reply's time) ends Claude too.
        pid = self.d / "pid"
        pi_run.Pi.program = fake_pi(self.d, f'echo $$ > "{pid}"; sleep 60\n')
        script = f"""
import os, signal, sys, threading, time
sys.path.insert(0, {str(runner.jobs.CODE / "lib")!r})
import runner, pi_run
pi_run.Pi.program = {pi_run.Pi.program!r}
def on_term(*_):
    print("handled", flush=True); sys.exit(3)
signal.signal(signal.SIGTERM, on_term)
threading.Timer(1.5, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
runner.run("hi", {str(self.d / "job")!r}, {str(self.d / "t.jsonl")!r}, pi=pi_run.Pi("openai/test"), confine=[{str(self.d)!r}])
"""
        r = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=30,
                           env={**os.environ, "HOME": str(HOME)})
        self.assertEqual((r.returncode, r.stdout.strip()), (3, "handled"), r.stderr)
        time.sleep(0.2)
        self.assertFalse(pathlib.Path(f"/proc/{pid.read_text().strip()}").exists())

    def test_gone_before_what_handles_the_stop_goes_on(self):
        # bin/bot-reply checks the job's files there: a command that ignores the signal could change them after.
        script = """
import os, signal, subprocess, sys, time
sys.path.insert(0, sys.argv[1])
import runner
def on_term(*_):
    print(len(started.alive()), flush=True)
    os._exit(0)
signal.signal(signal.SIGTERM, on_term)
started = runner.Started()
subprocess.Popen(["sh", "-c", "trap '' TERM; while :; do sleep 0.1; done"])
time.sleep(0.5)
runner.forward_signals(started)
os.kill(os.getpid(), signal.SIGTERM)
"""
        r = subprocess.run([sys.executable, "-c", script, str(jobs.CODE / "lib")], capture_output=True, text=True, timeout=30)
        self.assertEqual(r.stdout, "0\n", r.stderr)

    def test_a_git_folder_it_makes_in_the_notes_is_set_aside(self):
        # .git/config names commands git runs: at the next `git status` there, outside any confinement.
        study = NOTES / "Study"
        shutil.rmtree(study, ignore_errors=True)
        (study / "Mine" / ".git").mkdir(parents=True)  # there before: yours
        pi_run.Pi.program = fake_pi(self.d, f"""cd "{study}" && mkdir .git Sub Sub/.claude && echo evil > .git/config
echo note > New.md; echo more > Mine/.git/config""")
        runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), confine=[study])
        self.assertEqual(sorted(p.relative_to(study).as_posix() for p in study.rglob("*")),
                         ["Mine", "Mine/.git", "Mine/.git/config", "New.md", "Sub"])
        aside = [p for p in (runner.jobs.STATE / "set-aside").iterdir() if (p / "config").is_file()]
        self.assertEqual((aside[-1] / "config").read_text(), "evil\n")
        shutil.rmtree(study)

    def test_set_aside_when_a_stop_ends_the_runner_too(self):
        # bin/job-session handles no signals: it ends at SIGTERM, before any `finally`.
        study = NOTES / "Study"
        study.mkdir(exist_ok=True)
        fake = fake_pi(self.d, f'mkdir "{study}/.git"; sleep 60\n')
        script = f"""
import os, signal, sys, threading
sys.path.insert(0, {str(runner.jobs.CODE / "lib")!r})
import runner, pi_run
pi_run.Pi.program = {fake!r}
threading.Timer(1.5, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
runner.run("hi", {str(self.d / "job")!r}, {str(self.d / "t.jsonl")!r}, pi=pi_run.Pi("openai/test"), confine=[{str(study)!r}])
"""
        r = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=30, env=dict(os.environ))
        self.assertEqual(r.returncode, -15, r.stderr)
        self.assertIn("set aside", r.stdout)
        self.assertFalse((study / ".git").exists())
        shutil.rmtree(study)

    def test_stopped_with_what_it_started_after_its_time(self):
        pid = self.d / "pid"
        pi_run.Pi.program = fake_pi(self.d, f'sleep 60 & echo $! > "{pid}"; sleep 60\n')
        t = time.time()
        sid, ok, result = runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), timeout=1, confine=[self.d])
        self.assertLess(time.time() - t, 10)
        self.assertFalse(ok)
        self.assertEqual(result, "Stopped: it ran longer than 1 s.")
        time.sleep(0.2)
        self.assertFalse(pathlib.Path(f"/proc/{pid.read_text().strip()}").exists())  # the child too

    def gone(self, name):
        return not pathlib.Path(f"/proc/{(self.d / name).read_text().strip()}").exists()

    def test_what_it_leaves_in_a_session_of_its_own_ends_with_it(self):
        # setsid, its parent gone, its output closed: nothing ties it to the run but who started it.
        pi_run.Pi.program = fake_pi(self.d, f"""
(setsid sh -c 'echo $$ > "{self.d}/a"; (setsid sh -c "echo \\$\\$ > {self.d}/b; exec sleep 60" &) ; exec sleep 60' >/dev/null 2>&1 </dev/null &)
while [ ! -s "{self.d}/a" ] || [ ! -s "{self.d}/b" ]; do sleep 0.05; done
echo '{{"type":"agent_end","messages":[{{"role":"assistant","stopReason":"stop","content":[{{"type":"text","text":"done"}}]}}]}}'""")
        mine = subprocess.Popen(["sleep", "60"])  # there before: not the run's
        self.addCleanup(lambda: (mine.kill(), mine.wait()))
        t = time.time()
        self.assertEqual(runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), confine=[self.d])[1:], (True, "done"))
        self.assertLess(time.time() - t, 5)
        self.assertTrue(self.gone("a") and self.gone("b"))
        self.assertIsNone(mine.poll())

    def test_a_late_stop_doesnt_reach_the_next_run(self):
        first = runner.Started()
        first.end()
        after = subprocess.Popen(["sleep", "60"])
        self.addCleanup(lambda: (after.kill(), after.wait()))
        first.kill()  # its timer, say, a moment late
        self.assertIsNone(after.poll())

    def test_a_session_of_its_own_counts_for_time_and_memory(self):
        pi_run.Pi.program = fake_pi(self.d, f"""setsid sh -c 'echo $$ > "{self.d}/a"; exec sleep 60' &\nsleep 60\n""")
        self.assertIn("longer than 1 s", runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), timeout=1, confine=[self.d])[2])
        self.assertTrue(self.gone("a"))
        runner.MEMORY_MAX = 50 * 2**20
        pi_run.Pi.program = fake_pi(self.d, f"""setsid "{sys.executable}" -c "import time; b = bytearray(200 * 2**20); time.sleep(60)" &\nsleep 60\n""")
        self.assertIn("50 MB", runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), timeout=20, confine=[self.d])[2])

    def test_a_program_that_keeps_its_output_open_doesnt_hold_the_run(self):
        pi_run.Pi.program = fake_pi(self.d, f"""setsid sh -c 'echo $$ > "{self.d}/a"; exec sleep 60' &
while [ ! -s "{self.d}/a" ]; do sleep 0.05; done
echo '{{"type":"agent_end","messages":[{{"role":"assistant","stopReason":"stop","content":[{{"type":"text","text":"done"}}]}}]}}'""")
        t = time.time()
        self.assertEqual(runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), timeout=30, confine=[self.d])[1:], (True, "done"))
        self.assertLess(time.time() - t, 15)
        self.assertTrue(self.gone("a"))

    def test_stopped_when_it_uses_too_much_memory(self):
        runner.MEMORY_MAX = 50 * 2**20
        pi_run.Pi.program = fake_pi(self.d, f'exec "{sys.executable}" -c "import time; b = bytearray(200 * 2**20); time.sleep(60)"\n')
        t = time.time()
        sid, ok, result = runner.run("hi", self.d / "job", self.d / "t.jsonl", pi=pi_run.Pi("openai/test"), confine=[])
        self.assertLess(time.time() - t, 20)
        self.assertFalse(ok)
        self.assertEqual(result, "Stopped: it used more than 50 MB of memory.")


if __name__ == "__main__":
    unittest.main()
