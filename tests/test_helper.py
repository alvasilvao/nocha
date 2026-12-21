"""bin/nocha-helper: finding a new version and putting it in when the page asks. On a repo and a data
folder of its own, with a stand-in for bin/nocha (no Docker)."""
import os
import pathlib
import shutil
import signal
import subprocess
import tempfile
import time
import unittest

from support import CODE

FAKE = """#!/usr/bin/env bash
echo ran >>"$(dirname "$0")/../ran"
printf '\\033[1mBuilding x\\033[0m\\n'
[[ ! -f "$(dirname "$0")/../slow" ]] || sleep 30
[[ ! -f "$(dirname "$0")/../broken" ]] || { printf '\\033[31mnocha: it broke\\033[0m\\n' >&2; exit 1; }
sed -i "s/^NOCHA_IMAGE=.*/NOCHA_IMAGE=nocha:20260101-000000-$(git -C "$(dirname "$0")/.." rev-parse --short HEAD)/" "$NOCHA_ENV_FILE"
"""


class Helper(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="nocha-helper-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.origin, self.src, self.data = self.tmp / "origin", self.tmp / "my code", self.tmp / "data"
        self.dir = self.data / "state" / "update"
        self.dir.mkdir(parents=True)
        (self.tmp / "notes").mkdir()
        self.origin.mkdir()
        self.git("init", "-q", "-b", "main", at=self.origin)
        (self.origin / "bin").mkdir()
        shutil.copy(CODE / "bin/nocha-helper", self.origin / "bin/nocha-helper")
        (self.origin / "bin/nocha").write_text(FAKE)
        (self.origin / "bin/nocha").chmod(0o755)
        self.commit("First")
        subprocess.run(["git", "clone", "-q", str(self.origin), str(self.src)], check=True)
        self.env_file = self.tmp / "env"
        self.env_file.write_text(f'NOCHA_DATA={self.data}\nNOCHA_NOTES={self.tmp / "notes"}\n'
                                 f"NOCHA_IMAGE=nocha:20260101-000000-{self.head(self.src)[:7]}\n")

    def git(self, *args, at):
        return subprocess.run(["git", "-C", str(at), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                              check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, subject, at=None):
        self.git("add", "-A", at=at or self.origin)
        self.git("commit", "-q", "--allow-empty", "-m", subject, at=at or self.origin)

    def head(self, at):
        return self.git("rev-parse", "HEAD", at=at)

    def env(self):
        return {**os.environ, "NOCHA_ENV_FILE": str(self.env_file), "NOCHA_HELPER_POLL": "0.1"}

    def once(self, ask=None, at=None):
        if ask:
            (self.dir / ask).write_text(str(int(at or time.time())))
        subprocess.run([str(self.src / "bin/nocha-helper"), "--once"], check=True, env=self.env(), timeout=60)

    def read(self, name):
        out = {"commit": []}
        for line in (self.dir / name).read_text().splitlines():
            k, _, v = line.partition("=")
            out["commit"].append(v.split(" ", 1)[1]) if k == "commit" else out.__setitem__(k, v)
        return out

    def test_nothing_new_then_new(self):
        self.once()
        self.assertEqual(self.read("status")["count"], "0")
        self.commit("Second = better")
        self.once()
        s = self.read("status")
        self.assertEqual((s["count"], s["commit"], s["blocked"], s["problem"]), ("1", ["Second = better"], "", ""))
        self.assertEqual(s["target"], self.head(self.origin))
        self.assertFalse((self.src / "ran").exists())  # looking never updates

    def test_pulled_but_not_live_is_still_new(self):
        self.commit("Second")
        self.git("pull", "-q", at=self.src)
        self.once()
        self.assertEqual(self.read("status")["commit"], ["Second"])

    def test_update(self):
        self.commit("Second")
        self.once("update")
        self.assertEqual(self.head(self.src), self.head(self.origin))
        self.assertEqual(self.read("run")["state"], "done")
        self.assertEqual(self.read("status")["count"], "0")
        self.assertFalse((self.dir / "update").exists())
        self.once("update")  # nothing new: nothing built
        self.assertEqual((self.src / "ran").read_text(), "ran\n")

    def test_update_that_fails_says_why_and_can_be_tried_again(self):
        self.commit("Second")
        (self.src / "broken").touch()
        self.once("update")
        r = self.read("run")
        self.assertEqual((r["state"], r["problem"]), ("failed", "it broke"))
        self.assertEqual(self.read("status")["count"], "1")
        (self.src / "broken").unlink()
        self.once("update")
        self.assertEqual(self.read("run")["state"], "done")

    def test_old_or_odd_requests_do_nothing(self):
        self.commit("Second")
        self.once("update", at=time.time() - 3600)
        (self.dir / "update").write_text("$(touch /tmp/x)")
        self.once()
        self.assertFalse((self.src / "ran").exists())
        self.assertFalse((self.dir / "update").exists())

    def test_changes_of_its_own_are_left_alone(self):
        self.commit("Second")
        (self.src / "bin/nocha").write_text(FAKE + "# mine\n")
        self.once("update")
        self.assertIn("aren't committed", self.read("run")["problem"])
        self.commit("Mine", at=self.src)
        mine = self.head(self.src)
        self.once("update")
        self.assertIn("commits of its own", self.read("run")["problem"])
        self.assertEqual(self.head(self.src), mine)
        self.assertFalse((self.src / "ran").exists())

    def test_with_releases_only_they_are_new(self):
        self.commit("Second")
        for v in ("v0.9.0", "v0.10.0"):
            self.git("tag", v, at=self.origin)
        release = self.head(self.origin)
        self.commit("After the release")
        self.git("tag", "v0.11.0-rc1", at=self.origin)
        self.once("update")
        self.assertEqual(self.head(self.src), release)
        s = self.read("status")
        self.assertEqual((s["release"], s["count"]), ("v0.10.0", "0"))

    def test_a_repo_out_of_reach(self):
        self.origin.rename(self.tmp / "gone")
        self.once()
        self.assertTrue(self.read("status")["problem"])

    def test_the_loop_and_stopping_it(self):
        self.commit("Second")
        (self.src / "slow").touch()
        p = subprocess.Popen([str(self.src / "bin/nocha-helper")], env=self.env())
        self.addCleanup(p.kill)

        def until(f):
            for _ in range(200):
                if f():
                    return
                time.sleep(0.05)
            self.fail("waited too long")

        until(lambda: (self.dir / "status").exists() and self.read("status")["count"] == "1")
        self.assertTrue((self.dir / "alive").exists())
        (self.dir / "check").write_text(str(int(time.time())))
        until(lambda: not (self.dir / "check").exists())
        (self.dir / "update").write_text(str(int(time.time())))
        until(lambda: (self.src / "ran").exists())
        self.assertEqual(self.read("run")["state"], "updating")
        p.send_signal(signal.SIGTERM)
        self.assertEqual(p.wait(timeout=45), 0)
        self.assertEqual(self.read("run")["state"], "failed")
        self.assertFalse((self.dir / "alive").exists())


if __name__ == "__main__":
    unittest.main()
