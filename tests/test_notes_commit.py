"""bin/notes-commit: the vault's history, only once it's been chosen (state/notes-history)."""
import os
import shutil
import subprocess
import time
import unittest

from support import CODE, NOCHA, NOTES

CHOICE = NOCHA / "state" / "notes-history"
COPY = NOCHA / "history" / "notes.git"
# The container's git has a name (docker/start); the tests' fake home doesn't.
ENV = {**os.environ, **{f"GIT_{w}_{k}": v for w in ("AUTHOR", "COMMITTER") for k, v in (("NAME", "Nocha"), ("EMAIL", "nocha@localhost"))}}


def commit():
    return subprocess.run([str(CODE / "bin/notes-commit")], capture_output=True, text=True, env=ENV)


def git(*args):
    return subprocess.run(["git", "-C", str(NOTES), *args], capture_output=True, text=True, env=ENV)


class NotesCommit(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(NOTES / ".git", ignore_errors=True)
        CHOICE.unlink(missing_ok=True)
        shutil.rmtree(COPY.parent, ignore_errors=True)
        (NOTES / "a.md").write_text("a\n")

    def tearDown(self):
        shutil.rmtree(NOTES / ".git", ignore_errors=True)
        CHOICE.unlink(missing_ok=True)

    def test_not_before_its_chosen(self):
        self.assertEqual(commit().returncode, 0)
        self.assertFalse((NOTES / ".git").exists())

    def test_a_gitignore_without_a_last_line_break_keeps_its_rules(self):
        CHOICE.parent.mkdir(parents=True, exist_ok=True)
        CHOICE.write_text("on\n")
        (NOTES / "Private").mkdir(exist_ok=True)
        (NOTES / "Private/secret.md").write_text("s\n")
        (NOTES / ".gitignore").write_text("Private/")
        self.addCleanup(shutil.rmtree, NOTES / "Private", True)
        self.addCleanup((NOTES / ".gitignore").unlink, missing_ok=True)
        r = commit()
        self.assertEqual((NOTES / ".gitignore").read_text(), "Private/\n.*.tmp\n", r.stderr)
        self.assertNotIn("secret", git("ls-files").stdout)

    def test_a_stale_lock_or_a_note_it_cant_read_doesnt_stop_it(self):
        CHOICE.parent.mkdir(parents=True, exist_ok=True)
        CHOICE.write_text("on\n")
        self.assertEqual(commit().returncode, 0)
        lock = NOTES / ".git/HEAD.lock"
        lock.write_text("")
        os.utime(lock, (1e9, 1e9))
        shut = NOTES / "shut.md"
        shut.write_text("x\n")
        shut.chmod(0)
        self.addCleanup(shut.unlink)
        (NOTES / "a.md").write_text("a, later\n")
        r = commit()
        self.assertEqual(r.returncode, 1, r.stderr)  # said, not passed over
        self.assertEqual(git("show", "HEAD:a.md").stdout, "a, later\n", r.stderr)
        self.assertNotIn("shut", git("ls-files").stdout)

    def test_a_repo_of_yours_is_left_alone(self):
        git("init", "-q")
        git("-c", "user.name=me", "-c", "user.email=me@x", "commit", "-q", "--allow-empty", "-m", "mine")
        commit()
        self.assertEqual(git("log", "--format=%s").stdout.split("\n")[0], "mine")
        self.assertFalse(CHOICE.exists())

    def test_on(self):
        CHOICE.write_text("on\n")
        r = commit()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertRegex(git("log", "-1", "--format=%s").stdout, r"^Notes: \d+ file\(s\) changed")

    def test_no_program_in_the_repo_is_run(self):
        CHOICE.write_text("on\n")
        git("init", "-q")
        ran = NOTES.parent / "ran"
        ran.unlink(missing_ok=True)
        hook = NOTES / ".git/hooks/pre-commit"
        hook.write_text(f"#!/bin/sh\ntouch {ran}\n")
        hook.chmod(0o755)
        git("config", "core.fsmonitor", f"touch {ran}; true")
        r = commit()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertRegex(git("log", "-1", "--format=%s").stdout, r"^Notes: ")
        self.assertFalse(ran.exists())

    def test_a_repo_inside_is_left_out_and_runs_nothing(self):
        CHOICE.write_text("on\n")
        inner, ran = NOTES / "Jobs" / "x [1]", NOTES.parent / "ran-inside"
        self.addCleanup(shutil.rmtree, NOTES / "Jobs", True)
        ran.unlink(missing_ok=True)
        inner.mkdir(parents=True)
        (inner / "n.md").write_text("n\n")
        self.assertEqual(commit().returncode, 0)
        subprocess.run(["git", "init", "-q", str(inner)], check=True, env=ENV)
        for args in (["add", "n.md"], ["commit", "-q", "-m", "inner"],
                     ["config", "core.fsmonitor", f"touch {ran}; true"],
                     ["config", "filter.x.clean", f"touch {ran}; cat"]):
            subprocess.run(["git", "-C", str(inner), *args], check=True, env=ENV)
        (inner / ".gitattributes").write_text("* filter=x\n")
        ran.unlink(missing_ok=True)
        for text in ("one\n", "two\n"):
            (inner / "n.md").write_text(text)
            (NOTES / "a.md").write_text(text)
            r = commit()
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("a git repository of its own", r.stderr)
            self.assertEqual(git("show", "HEAD:a.md").stdout, text)
        self.assertFalse(ran.exists())

    def test_a_stale_lock_is_removed_a_fresh_one_kept(self):
        CHOICE.write_text("on\n")
        git("init", "-q")
        lock = NOTES / ".git/index.lock"
        lock.write_text("")
        self.assertNotEqual(commit().returncode, 0)  # a git may be running: left alone
        old = time.time() - 3600
        os.utime(lock, (old, old))
        r = commit()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(lock.exists())
        self.assertRegex(git("log", "-1", "--format=%s").stdout, r"^Notes: ")

    def test_the_copy_outlives_the_notes_history(self):
        def copied(*args):
            return subprocess.run(["git", "--git-dir", str(COPY), *args], capture_output=True, text=True).stdout

        CHOICE.write_text("on\n")
        (NOTES / "kept.md").write_text("kept\n")
        commit()
        self.assertEqual(copied("show", "main:kept.md"), "kept\n")
        shutil.rmtree(NOTES / ".git")
        (NOTES / "kept.md").unlink()
        r = commit()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("was replaced", r.stderr)
        before = copied("branch", "--list", "before-*", "--format=%(refname:short)").strip()
        self.assertEqual(copied("show", f"{before}:kept.md"), "kept\n")
        status = subprocess.run(["git", "-C", str(NOCHA), "status", "--porcelain", "-uall"], capture_output=True, text=True)
        self.assertNotIn("history/", status.stdout)

    def test_off(self):
        CHOICE.write_text("off\n")
        commit()
        self.assertFalse((NOTES / ".git").exists())

    def test_a_vault_with_nochas_commits_chose_on(self):
        CHOICE.write_text("on\n")
        commit()
        CHOICE.unlink()
        (NOTES / "b.md").write_text("b\n")
        commit()
        self.assertEqual(CHOICE.read_text().strip(), "on")
        self.assertIn("b.md", git("show", "--name-only", "--format=").stdout)


if __name__ == "__main__":
    unittest.main()
