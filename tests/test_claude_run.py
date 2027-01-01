"""lib/claude_run.py: the rules a run gets (strict_args), the vault's, and the OS confinement (Landlock)."""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
import unittest

from support import HOME, NOTES, claude_run, jobs, make_job, vault_rules
import permissions  # noqa: E402
import access
import landlock


def settings_of(args):
    """The allow and deny lists passed with --settings."""
    self_check = args[:4] == ["--permission-mode", "dontAsk", "--strict-mcp-config", "--settings"]
    assert self_check, args
    p = json.loads(args[4])["permissions"]
    return p["allow"], p["deny"]


# Read later's articles, which no run reads.
NO_ARTICLES = f"Read(/{NOTES}/Reading/**)"


class VaultRules(unittest.TestCase):
    def setUp(self):
        vault_rules(allow=["Edit(./**)", "Read(./**)"], deny=["Edit(./Jobs/**)", "Write(./Archive/**)", "Edit(./**/.channel)"])

    def test_anchored_to_the_vault(self):
        self.assertEqual(claude_run.anchored("Edit(./Daily/**)", NOTES), f"Edit(/{NOTES}/Daily/**)")
        for rule in ("WebSearch", "Bash(/bin/x:*)", "Read(//abs/**)"):
            self.assertEqual(claude_run.anchored(rule, NOTES), rule)

    def test_off_limits_folders_stay_read_only_for_the_os_too(self):
        self.assertEqual(access.vault_places(NOTES), ([NOTES], [NOTES / "Jobs", NOTES / "Archive"]))

    def test_git_obsidian_and_claude_stay_read_only_in_any_write_place(self):
        shutil.rmtree(NOTES / ".claude", ignore_errors=True)
        (NOTES / ".git").mkdir(exist_ok=True)
        kept = claude_run.protected([NOTES, NOTES / "Daily-missing", HOME / "nowhere.md"])
        self.assertEqual(kept, [NOTES / ".nocha", NOTES / ".git", NOTES / ".obsidian", NOTES / ".claude", NOTES / ".pi", NOTES / "AGENTS.md", NOTES / "CLAUDE.md"])
        self.assertTrue((NOTES / ".claude").is_dir())  # made, so a run can't make its own

    def test_a_jobs_setup_stays_read_only_when_it_may_write_its_folder(self):
        job = make_job("whole", '[rules]\nwrite = ["job"]\n', {"prompt.md": "p", "pages.py": "x"})
        kept = claude_run.protected(permissions.writable(job))
        for n in ("pages.py", "scripts.txt", "job.toml", "prompt.md", "instructions.md", "prepare", "after", "scripts", ".git", ".claude"):
            self.assertIn(job.dir / n, kept)

    def test_a_folder_articles_were_in_before_stays_unread(self):
        noted = jobs.ROOT / "state" / "reading-folders"
        noted.write_text("Old reading\n")
        self.addCleanup(noted.unlink)
        deny = settings_of(claude_run.strict_args(NOTES))[1]
        self.assertIn(f"Read(/{NOTES}/Old reading/**)", deny)
        self.assertIn(NO_ARTICLES, deny)

    def test_claude_in_the_nocha_follows_the_vaults_rules(self):
        allow, deny = settings_of(claude_run.strict_args(NOTES))
        self.assertEqual((allow, deny), (["Edit(./**)", "Read(./**)"], ["Edit(./Jobs/**)", "Write(./Archive/**)", "Edit(./**/.channel)", NO_ARTICLES]))


class JobRules(unittest.TestCase):
    def setUp(self):
        vault_rules(allow=["Edit(./**)"], deny=["Edit(./Jobs/**)"])
        self.job = make_job("r", '[rules]\nweb = true\nread = ["job"]\nwrite = ["job:data", "job:scratch"]\n', {"prompt.md": "p"})
        (self.job.dir / "scratch").mkdir()

    def test_a_scheduled_run_gets_its_jobs_rules_only(self):
        allow, deny = settings_of(claude_run.strict_args(self.job.dir))
        ours, none = permissions.claude_rules(self.job)
        self.assertEqual((allow, deny), (ours, [*none, NO_ARTICLES]))

    def test_a_reply_writes_only_what_its_given_and_never_what_the_vault_refuses(self):
        d = self.job.dir
        allow, deny = settings_of(claude_run.strict_args(d, writable=[d / "prompt.md", d / "scratch"], vault=NOTES))
        self.assertNotIn(f"Edit(/{d}/data/**)", allow)  # its results aren't a reply's to change
        self.assertIn(f"Edit(/{d}/prompt.md)", allow)
        self.assertIn(f"Edit(/{d}/scratch/**)", allow)
        self.assertIn("WebSearch", allow)  # what it may do besides writing stays
        self.assertNotIn(f"Edit(/{NOTES}/**)", allow)  # it has the web: not the vault's allow rules
        self.assertEqual(deny, [f"Edit(/{NOTES}/Jobs/**)", NO_ARTICLES])

    def test_a_reply_has_no_web_when_its_job_has_none_whatever_the_vault_allows(self):
        vault_rules(allow=["Edit(./**)", "WebSearch", "WebFetch"], deny=[])
        offline = make_job("offline", '[rules]\nweb = false\nread = ["job"]\nwrite = ["job:data"]\n', {"prompt.md": "p"})
        allow, _ = settings_of(claude_run.strict_args(offline.dir, writable=[offline.dir / "prompt.md"], vault=NOTES))
        self.assertFalse({"WebSearch", "WebFetch"} & set(allow))
        self.assertIn(f"Edit(/{NOTES}/**)", allow)  # the vault's other rules stay
        # A job with the web keeps it, and gets none of what the vault allows; Claude in Nocha has the vault's.
        allow, _ = settings_of(claude_run.strict_args(self.job.dir, writable=[], vault=NOTES))
        self.assertIn("WebFetch", allow)
        self.assertNotIn(f"Edit(/{NOTES}/**)", allow)
        self.assertIn("WebSearch", settings_of(claude_run.strict_args(NOTES))[0])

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
        self.assertEqual((may.write, may.keep, may.read), ([NOTES], [NOTES / "Jobs"], [NOTES]))
        # A Notes/ that's a link elsewhere isn't followed.
        home.rmdir()
        home.symlink_to(NOTES / "Private")
        with self.assertRaises(jobs.JobError):
            access.thread(web)


def fake_claude(folder, script):
    """A stand-in for the claude CLI: a shell script in folder, made the one claude_run runs."""
    fake = folder / "claude"
    fake.write_text("#!/bin/sh\n" + script)
    fake.chmod(0o755)
    return str(fake)


@unittest.skipUnless(landlock.abi() >= 1, "no Landlock here")
class Confined(unittest.TestCase):
    """claude_run.run(confine=…): Landlock, stops and limits (docs/what-a-job-can-do.md)."""

    def setUp(self):
        self.d = HOME / "confined"
        shutil.rmtree(self.d, ignore_errors=True)
        (self.d / "job").mkdir(parents=True)
        self.old = (claude_run.CLAUDE, claude_run.MEMORY_MAX, os.environ["HOME"])

    def tearDown(self):
        claude_run.CLAUDE, claude_run.MEMORY_MAX, os.environ["HOME"] = self.old

    def test_the_command_it_runs(self):
        w = self.d / "w"
        w.mkdir()
        env = {}
        cmd, tmp = claude_run.landlocked(["claude"], self.d / "job", env, [w, self.d / "missing"], keep=[w / "gone"],
                                         read=[w, self.d / "missing"], port=4321)
        shutil.rmtree(tmp)
        self.assertIn(str(claude_run.project_dir(self.d / "job")), cmd)  # its own sessions' folder, made first
        self.assertIn(str(w), cmd)
        self.assertFalse(any("missing" in a or "gone" in a for a in cmd))  # only what exists
        self.assertEqual(cmd[cmd.index("--read") + 1:cmd.index("--connect")], [str(w)])
        self.assertEqual(cmd[cmd.index("--connect") + 1:cmd.index("--")], ["4321"])  # its proxy only
        self.assertEqual(env["TMPDIR"], tmp)

    def result_of(self, script, **kw):
        claude_run.CLAUDE = fake_claude(self.d / "bin", script)
        sid, ok, result = claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", **kw)
        self.assertTrue(ok, result)
        return result

    def test_no_secrets_in_a_runs_environment(self):
        (self.d / "bin").mkdir()
        (claude_run.jobs.ROOT / ".env").write_text("# push\nVAPID_PRIVATE_KEY=p\nexport VOICE=v\n")
        os.environ.update(VAPID_PRIVATE_KEY="p", VOICE="v", SOME_API_TOKEN="t", PLAIN="ok")
        try:
            got = self.result_of('printf \'{"type":"result","subtype":"success","result":"%s"}\\n\' '
                                 '"$(env | cut -d= -f1 | grep -E \'^(VAPID|VOICE|SOME|PLAIN)\' | sort | tr \'\\n\' \' \')"\n',
                                 confine=[])
        finally:
            for k in ("VAPID_PRIVATE_KEY", "VOICE", "SOME_API_TOKEN", "PLAIN"):
                os.environ.pop(k)
            (claude_run.jobs.ROOT / ".env").unlink()
        self.assertEqual(got.split(), ["PLAIN"])

    def test_reads_only_its_places(self):
        (self.d / "bin").mkdir()
        (self.d / "job/job.toml").write_text("x")
        (self.d / "notes/Study").mkdir(parents=True)
        (self.d / "notes/Study/s.md").write_text("s")
        (self.d / "notes/private.md").write_text("p")
        (claude_run.jobs.ROOT / ".env").write_text("VAPID_PRIVATE_KEY=p\n")
        try:
            got = self.result_of(f"""
r=""
for f in "{self.d}/job/job.toml" "{self.d}/notes/Study/s.md" /etc/hostname "{self.d}/notes/private.md" \\
         "{claude_run.jobs.ROOT}/.env" "{claude_run.jobs.ROOT}/nocha.toml"; do
  cat "$f" >/dev/null 2>&1 && r="$r $(basename "$f")"
done
ls "{self.d}/notes" >/dev/null 2>&1 && r="$r LIST"
printf '{{"type":"result","subtype":"success","result":"%s"}}\\n' "$r"
""", confine=[], read=[self.d / "notes/Study"])
        finally:
            (claude_run.jobs.ROOT / ".env").unlink()
        self.assertEqual(got.split(), ["job.toml", "s.md", "hostname", "nocha.toml"])

    def test_no_shell_where_the_users_session_is_reachable(self):
        (self.d / "bin").mkdir()
        claude_run.CLAUDE = fake_claude(self.d / "bin", 'printf \'{"type":"result","subtype":"success","result":"ran"}\\n\'\n')
        shell = ["--settings", json.dumps({"permissions": {"allow": ["Bash"]}})]
        old = claude_run.user_runtime
        try:
            claude_run.user_runtime = lambda: pathlib.Path("/run/user/1000")
            with self.assertRaisesRegex(claude_run.ConfineError, "shell = true"):
                claude_run.run(["-p", "hi", *shell], self.d / "job", self.d / "t.jsonl", confine=[])
            # Only a bare Bash: a list of commands is held by Claude's own check of each command.
            some = ["--settings", json.dumps({"permissions": {"allow": ["Bash(/x/bin/note:*)"]}})]
            self.assertTrue(claude_run.run(["-p", "hi", *some], self.d / "job", self.d / "t.jsonl", confine=[])[1])
            claude_run.user_runtime = lambda: None  # Docker
            self.assertTrue(claude_run.run(["-p", "hi", *shell], self.d / "job", self.d / "t.jsonl", confine=[])[1])
        finally:
            claude_run.user_runtime = old

    def test_no_run_where_landlock_refuses_nochas_folders(self):
        old = landlock.holds
        try:
            landlock.holds = lambda folder: False  # Docker Desktop with VirtioFS
            with self.assertRaisesRegex(claude_run.ConfineError, "gRPC FUSE"):
                claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", confine=[])
        finally:
            landlock.holds = old

    def test_no_commands_where_the_network_isnt_held(self):
        (self.d / "bin").mkdir(exist_ok=True)
        claude_run.CLAUDE = fake_claude(self.d / "bin", 'printf \'{"type":"result","subtype":"success","result":"ran"}\\n\'\n')
        rules = lambda *allow: ["--settings", json.dumps({"permissions": {"allow": list(allow)}})]  # noqa: E731
        old_abi, old_rt = landlock.abi, claude_run.user_runtime
        try:
            landlock.abi, claude_run.user_runtime = (lambda: 3), (lambda: None)  # Docker, an older kernel
            for allow in (["Bash"], ["Bash(curl:*)"]):
                with self.assertRaisesRegex(claude_run.ConfineError, "older than 6.7"):
                    claude_run.run(["-p", "hi", *rules(*allow)], self.d / "job", self.d / "t.jsonl", confine=[])
            # The code's own tools, and no commands at all, still run.
            for allow in ([f"Bash({jobs.BIN}/note:*)"], ["WebSearch"]):
                self.assertTrue(claude_run.run(["-p", "hi", *rules(*allow)], self.d / "job", self.d / "t.jsonl", confine=[])[1])
        finally:
            landlock.abi, claude_run.user_runtime = old_abi, old_rt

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
                                 'printf \'{"type":"result","subtype":"success","result":"%s"}\\n\' "$r"\n',
                                 confine=[], read=[self.d], web=False)
        finally:
            nocha.close()
        # Not Nocha directly; through the proxy nothing but Claude's own service with web = false
        # (test_netproxy.py: what it lets through with web = true).
        self.assertEqual(got.split(), ["direct-refused", "403-no-web", "403-no-web"])
        self.assertIn("no web access", (self.d / "t.jsonl").read_text())  # said in the run's log

    def probe(self, home, own):
        """A run of a stand-in claude that tries Claude's folder; what it managed."""
        claude_run.CLAUDE = fake_claude(self.d, f"""
r=""
echo s > "{own}/s.jsonl" && r="$r own"
echo x > "{home}/.claude/projects/-other/memory/MEMORY.md" 2>/dev/null && r="$r OTHER"
mkdir "{home}/.claude/projects/-new" 2>/dev/null && r="$r NEW-PROJECT"
echo x > "{home}/.claude/settings.json" 2>/dev/null && r="$r SETTINGS"
echo x > "{home}/.claude/sessions/s" && r="$r runtime"
echo x > "{home}/.claude/x.lock" 2>/dev/null && r="$r top"
printf '{{"type":"result","subtype":"success","is_error":false,"result":"%s"}}\\n' "$r"
""")
        sid, ok, result = claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", confine=[])
        self.assertTrue(ok)
        return result.split()

    def test_claude_folder_on_a_native_install(self):
        # Only the runtime entries and its own project folder: no settings, no other project, nothing new.
        home = self.d / "home"
        (home / ".claude/projects/-other/memory").mkdir(parents=True)
        (home / ".claude/settings.json").write_text("{}")
        os.environ["HOME"] = str(home)
        self.assertEqual(self.probe(home, claude_run.project_dir(self.d / "job")), ["own", "runtime"])

    def test_claude_folder_in_docker(self):
        # As docker/Dockerfile makes it: projects/, a link (root's: docker_layout) to a folder outside.
        home = self.d / "home"
        (home / ".claude").mkdir(parents=True)
        (self.d / "projects/-other/memory").mkdir(parents=True)
        (home / ".claude/projects").symlink_to(self.d / "projects")
        (home / ".claude/sessions").mkdir()
        os.environ["HOME"] = str(home)
        old = claude_run.docker_layout
        claude_run.docker_layout = lambda base: True
        try:
            # settings.json isn't there: in the image it's root's, which ownership refuses, not Landlock.
            got = self.probe(home, claude_run.project_dir(self.d / "job"))
        finally:
            claude_run.docker_layout = old
        self.assertEqual(got, ["own", "SETTINGS", "runtime", "top"])

    def test_claude_config_dir(self):
        os.environ["CLAUDE_CONFIG_DIR"] = str(self.d / "cfg")
        try:
            self.assertEqual(claude_run.project_dir(self.d / "job").parent, self.d / "cfg/projects")
        finally:
            del os.environ["CLAUDE_CONFIG_DIR"]

    def test_a_stop_reaches_claude(self):
        # SIGTERM for whoever runs it (Stop in a thread, a reply's time) ends Claude too.
        pid = self.d / "pid"
        claude_run.CLAUDE = fake_claude(self.d, f'echo $$ > "{pid}"; sleep 60\n')
        script = f"""
import os, signal, sys, threading, time
sys.path.insert(0, {str(claude_run.jobs.CODE / "lib")!r})
import claude_run
claude_run.CLAUDE = {claude_run.CLAUDE!r}
def on_term(*_):
    print("handled", flush=True); sys.exit(3)
signal.signal(signal.SIGTERM, on_term)
threading.Timer(1.5, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
claude_run.run(["-p", "hi"], {str(self.d / "job")!r}, {str(self.d / "t.jsonl")!r}, confine=[{str(self.d)!r}])
"""
        r = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=30,
                           env={**os.environ, "HOME": str(HOME)})
        self.assertEqual((r.returncode, r.stdout.strip()), (3, "handled"), r.stderr)
        time.sleep(0.2)
        self.assertFalse(pathlib.Path(f"/proc/{pid.read_text().strip()}").exists())

    def test_a_git_folder_it_makes_in_the_notes_is_set_aside(self):
        # .git/config names commands git runs: at the next `git status` there, outside any confinement.
        study = NOTES / "Study"
        shutil.rmtree(study, ignore_errors=True)
        (study / "Mine" / ".git").mkdir(parents=True)  # there before: yours
        claude_run.CLAUDE = fake_claude(self.d, f"""cd "{study}" && mkdir .git Sub Sub/.claude && echo evil > .git/config
echo note > New.md; echo more > Mine/.git/config""")
        claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", confine=[study])
        self.assertEqual(sorted(p.relative_to(study).as_posix() for p in study.rglob("*")),
                         ["Mine", "Mine/.git", "Mine/.git/config", "New.md", "Sub"])
        aside = [p for p in (claude_run.jobs.STATE / "set-aside").iterdir() if (p / "config").is_file()]
        self.assertEqual((aside[-1] / "config").read_text(), "evil\n")
        shutil.rmtree(study)

    def test_set_aside_when_a_stop_ends_the_runner_too(self):
        # bin/job-session handles no signals: it ends at SIGTERM, before any `finally`.
        study = NOTES / "Study"
        study.mkdir(exist_ok=True)
        fake = fake_claude(self.d, f'mkdir "{study}/.git"; sleep 60\n')
        script = f"""
import os, signal, sys, threading
sys.path.insert(0, {str(claude_run.jobs.CODE / "lib")!r})
import claude_run
claude_run.CLAUDE = {fake!r}
threading.Timer(1.5, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
claude_run.run(["-p", "hi"], {str(self.d / "job")!r}, {str(self.d / "t.jsonl")!r}, confine=[{str(study)!r}])
"""
        r = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=30, env=dict(os.environ))
        self.assertEqual(r.returncode, -15, r.stderr)
        self.assertIn("set aside", r.stdout)
        self.assertFalse((study / ".git").exists())
        shutil.rmtree(study)

    def test_stopped_with_what_it_started_after_its_time(self):
        pid = self.d / "pid"
        claude_run.CLAUDE = fake_claude(self.d, f'sleep 60 & echo $! > "{pid}"; sleep 60\n')
        t = time.time()
        sid, ok, result = claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", timeout=1, confine=[self.d])
        self.assertLess(time.time() - t, 10)
        self.assertFalse(ok)
        self.assertEqual(result, "Stopped: it ran longer than 1 s.")
        time.sleep(0.2)
        self.assertFalse(pathlib.Path(f"/proc/{pid.read_text().strip()}").exists())  # the child too

    def gone(self, name):
        return not pathlib.Path(f"/proc/{(self.d / name).read_text().strip()}").exists()

    def test_what_it_leaves_in_a_session_of_its_own_ends_with_it(self):
        # setsid, its parent gone, its output closed: nothing ties it to the run but who started it.
        claude_run.CLAUDE = fake_claude(self.d, f"""
(setsid sh -c 'echo $$ > "{self.d}/a"; (setsid sh -c "echo \\$\\$ > {self.d}/b; exec sleep 60" &) ; exec sleep 60' >/dev/null 2>&1 </dev/null &)
while [ ! -s "{self.d}/a" ] || [ ! -s "{self.d}/b" ]; do sleep 0.05; done
echo '{{"type":"result","subtype":"success","is_error":false,"result":"done"}}'""")
        mine = subprocess.Popen(["sleep", "60"])  # there before: not the run's
        self.addCleanup(lambda: (mine.kill(), mine.wait()))
        t = time.time()
        self.assertEqual(claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", confine=[self.d])[1:], (True, "done"))
        self.assertLess(time.time() - t, 5)
        self.assertTrue(self.gone("a") and self.gone("b"))
        self.assertIsNone(mine.poll())

    def test_a_late_stop_doesnt_reach_the_next_run(self):
        first = claude_run.Started()
        first.end()
        after = subprocess.Popen(["sleep", "60"])
        self.addCleanup(lambda: (after.kill(), after.wait()))
        first.kill()  # its timer, say, a moment late
        self.assertIsNone(after.poll())

    def test_a_session_of_its_own_counts_for_time_and_memory(self):
        claude_run.CLAUDE = fake_claude(self.d, f"""setsid sh -c 'echo $$ > "{self.d}/a"; exec sleep 60' &\nsleep 60\n""")
        self.assertIn("longer than 1 s", claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", timeout=1, confine=[self.d])[2])
        self.assertTrue(self.gone("a"))
        claude_run.MEMORY_MAX = 50 * 2**20
        claude_run.CLAUDE = fake_claude(self.d, f"""setsid "{sys.executable}" -c "import time; b = bytearray(200 * 2**20); time.sleep(60)" &\nsleep 60\n""")
        self.assertIn("50 MB", claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", timeout=20, confine=[self.d])[2])

    def test_a_program_that_keeps_its_output_open_doesnt_hold_the_run(self):
        claude_run.CLAUDE = fake_claude(self.d, f"""setsid sh -c 'echo $$ > "{self.d}/a"; exec sleep 60' &
while [ ! -s "{self.d}/a" ]; do sleep 0.05; done
echo '{{"type":"result","subtype":"success","is_error":false,"result":"done"}}'""")
        t = time.time()
        self.assertEqual(claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", timeout=30, confine=[self.d])[1:], (True, "done"))
        self.assertLess(time.time() - t, 15)
        self.assertTrue(self.gone("a"))

    def test_stopped_when_it_uses_too_much_memory(self):
        claude_run.MEMORY_MAX = 50 * 2**20
        claude_run.CLAUDE = fake_claude(self.d, f'exec "{sys.executable}" -c "import time; b = bytearray(200 * 2**20); time.sleep(60)"\n')
        t = time.time()
        sid, ok, result = claude_run.run(["-p", "hi"], self.d / "job", self.d / "t.jsonl", confine=[])
        self.assertLess(time.time() - t, 20)
        self.assertFalse(ok)
        self.assertEqual(result, "Stopped: it used more than 50 MB of memory.")


if __name__ == "__main__":
    unittest.main()


class Leftovers(unittest.TestCase):
    """A run's leftovers in the shared Claude folder go when it ends; its transcript stays."""

    def test_cleans_its_own_and_old_ones_only(self):
        import tempfile
        base = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, base, True)
        sid, other = "11111111-2222-3333-4444-555555555555", "99999999-8888-7777-6666-555555555555"
        for d in ("file-history", "session-env"):
            (base / d / sid).mkdir(parents=True)
            (base / d / sid / "note.md").write_text("a copy of a note")
            (base / d / other).mkdir(parents=True)
        (base / "todos").mkdir()
        (base / "todos" / f"{sid}-agent-{sid}.json").write_text("[]")
        (base / "debug").mkdir()
        old = base / "debug" / "22222222-2222-3333-4444-555555555555.txt"
        old.write_text("log")
        os.utime(old, (time.time() - 7 * 3600,) * 2)
        (base / "projects" / "-x").mkdir(parents=True)
        (base / "projects" / "-x" / f"{sid}.jsonl").write_text("{}")
        self.assertEqual(claude_run.clean_leftovers(sid, base=base), 4)
        self.assertFalse((base / "file-history" / sid).exists())
        self.assertTrue((base / "file-history" / other).exists())  # another run, maybe still going
        self.assertFalse(old.exists())
        self.assertTrue((base / "projects" / "-x" / f"{sid}.jsonl").exists())  # a reply resumes it

    def test_refuses_a_sid_that_isnt_one(self):
        import tempfile
        base = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, base, True)
        (base / "file-history" / "abc").mkdir(parents=True)
        self.assertEqual(claude_run.clean_leftovers("", base=base), 0)
        self.assertEqual(claude_run.clean_leftovers("a", base=base), 0)
        self.assertTrue((base / "file-history" / "abc").exists())


class OwnTools(unittest.TestCase):
    def test_a_rule_for_nochas_tool_by_another_path_is_this_ones(self):
        here = f"Bash({jobs.BIN}/note:*)"
        self.assertEqual(claude_run.own_tool("Bash(/home/me/nocha/bin/note:*)"), here)
        self.assertEqual(claude_run.own_tool(here), here)
        self.assertEqual(claude_run.own_tool("Bash(/x/bin/note --day:*)"), f"Bash({jobs.BIN}/note --day:*)")
        for other in ("Bash(/x/bin/no-such-tool:*)", "Bash(cargo test:*)", "Bash", "Edit(./**)", "Bash(/x/note:*)"):
            self.assertEqual(claude_run.own_tool(other), other)
