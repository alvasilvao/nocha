"""GitHub workflows a public repo can run safely (Later: Nocha security follow-ups, item 9).

A pull request from a fork must never run with secrets or a token that can write. So every workflow in
.github/workflows/:
- has no trigger that runs a fork's code with the repo's rights (pull_request_target, workflow_run);
- says its own `permissions:`, read-only unless it's a release that runs only on main or a tag;
- uses actions pinned to a full commit (GitHub refuses the others too: sha_pinning_required, and only
  GitHub's own actions are allowed, both set on the repo 2026-12-21).
There are no workflows yet: this keeps the first ones honest.
"""
import pathlib
import re
import unittest

WORKFLOWS = pathlib.Path(__file__).resolve().parent.parent / ".github" / "workflows"
RISKY_TRIGGERS = ("pull_request_target", "workflow_run")


def problems(name: str, text: str) -> list[str]:
    out = []
    for t in RISKY_TRIGGERS:
        if re.search(rf"(^|[\s\[,{{]){t}\s*[:,\]\n]", text, re.M) or re.search(rf"^\s*-\s*{t}\s*$", text, re.M):
            out.append(f"{name}: `{t}` runs a fork's pull request with the repo's rights")
    if not re.search(r"^permissions:", text, re.M):
        out.append(f"{name}: no top-level `permissions:` (say `permissions: {{ contents: read }}`)")
    if re.search(r"permissions:\s*write-all", text):
        out.append(f"{name}: `write-all`")
    if "pull_request" in text and re.search(r"\$\{\{\s*secrets\.(?!GITHUB_TOKEN\b)", text):
        out.append(f"{name}: uses secrets in a workflow pull requests can start")
    for use in re.findall(r"^\s*-?\s*uses:\s*([^\s#]+)", text, re.M):
        if use.startswith("./") or use.startswith("docker://"):
            continue
        if not re.search(r"@[0-9a-f]{40}$", use):
            out.append(f"{name}: `{use}` isn't pinned to a full commit")
    return out


class Workflows(unittest.TestCase):
    def test_every_workflow_is_safe_for_forks(self):
        found = []
        for f in sorted(WORKFLOWS.glob("*.y*ml")) if WORKFLOWS.is_dir() else []:
            found += problems(f.name, f.read_text())
        self.assertEqual(found, [])

    def test_the_check_catches_the_risky_ones(self):
        bad = """on:
  pull_request_target:
jobs:
  x:
    steps:
      - uses: actions/checkout@v4
      - run: echo ${{ secrets.DEPLOY_KEY }}
"""
        got = "\n".join(problems("bad.yml", bad))
        self.assertIn("pull_request_target", got)
        self.assertIn("permissions", got)
        self.assertIn("isn't pinned", got)
        self.assertIn("secrets", got)
        good = """on: [push, pull_request]
permissions:
  contents: read
jobs:
  x:
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - run: bin/nocha check
"""
        self.assertEqual(problems("good.yml", good), [])
        self.assertTrue(problems("list.yml", "on: [push, workflow_run]\npermissions: {}\n"))


if __name__ == "__main__":
    unittest.main()
