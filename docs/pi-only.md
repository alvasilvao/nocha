# Make Pi Nocha’s only harness

Migration plan • 2027-01-01. Most of it is in; what's left is under Progress.

Keep one choice in Settings → AI — the provider and model Pi uses. Remove Claude Code installation, login, execution and engine selection. Keep Pi’s existing providers, local servers and model overrides. A model served through Pi is independent of the harness.

## Progress

Everything runs on Pi, and the image, the launcher and Settings → AI no longer have Claude Code. Pi gets its permissions, prompts and session IDs directly. Scheduled and manual runs use `bin/job-run`, and the DM prompt lives in `lib/dm-prompt.md`. The old `claude-job@` timer ID still works for open pages. A job or agent still set to Claude Code is held until a replacement is chosen.

The docs, the Help page and Finish setting up describe Pi only, and [Install](install.md#coming-from-a-version-with-claude-code) says what changes for an older install. Left to do: the release checks below, and publishing the website's matching text with the release.

The sections below are the plan as written before the work, so they describe Claude Code as still there.

## Starting point

- The published Docker `app` stage already contains Pi. The `build()` function in `bin/nocha` adds Claude Code locally, even for an all-Pi installation.
- Jobs and replies already run through Pi, but `lib/permissions.py` and `lib/claude_run.py` build Claude permissions and CLI arguments that `lib/pi_run.py` parses back into rules. The same runner owns confinement, process cleanup and cancellation. Deleting it outright would lose those controls.
- `lib/ask.py` has a separate tool-free invocation for model suggestions. The scheduler and manual runs both use `bin/claude-job`, including for Pi.
- Pi replies already write `meta.claudeSession`. The web app uses it both to find conversations and to decide whether a post takes replies. A global rename would strand existing Pi conversations.

## Implementation order

Ship the following changes together after testing upgrades. Keep each step reviewable.

### 1. Capture current Pi behavior

Use throwaway homes and fake Pi events. Extend `tests/test_pi.py`, `test_claude_run.py`, `test_jobs.py` and web thread tests before changing behavior. Record expected permissions for a scheduled job, a reply with vault access, a restricted DM and a helper agent. Include denied reads, writes, command arguments, search and web access. Cover resume, missing sessions, timeout, Stop, usage and job results. Keep the existing confinement tests when renaming the runner.

### 2. Give Pi a direct execution path

- Move the shared runtime into `lib/runner.py`. Pass resolved access, command restrictions, instructions, resume ID and model directly from `bin/job-session` and `bin/bot-reply`. Build the rules consumed by `lib/pi-rules.ts` directly. Compare with step 1 before deleting `strict_args`, flag parsing and Claude event handling. Keep Pi extensions, helper limits, Landlock, resource limits, signal forwarding and progress reporting.
- Make service hosts explicit in `lib/netproxy.py`. Remove the Claude host default. Check provider-only access with web disabled and the local server proxy separately. Preserve the tool-free, session-free Pi path in `lib/ask.py`.
- Rename `bin/claude-job` to `bin/job-run` and update its self-invocation, scheduler, manual runs, logs, prompts and examples together. Check `lib/runs.py`, `lib/scheduler.py` and `bin/nocha-scheduler`. Keep concurrency locks consistent across all entry points.
- Separate vault rules from CLI removal. Preserve existing settings, local overrides, AGENTS.md imports and rules under `.claude/` through a read-only compatibility reader. For new vaults use Nocha-owned defaults with equivalent protections. Update `lib/nocha_home.py`, `lib/reply_prompt.py` and the instructions editor together. Never discard denies or rewrite user files silently. Keep sensitive config paths protected.

### 3. Remove engine selection and Claude login

Simplify `lib/nocha_home.py`, `lib/jobs.py`, `bin/ai-config`, `bin/ai-models` and agent/job editors to resolve a Pi model. Preserve provider-specific job → agent → default precedence, explicit Pi pins and local-only choices. Never send local work to a hosted provider as a fallback.

| Existing configuration | Upgrade behavior |
| --- | --- |
| Valid Pi default, including legacy `engine = "pi"` | Keep model and credentials. Accept the old key on read. New defaults only need `model`. |
| Explicit Pi job pin | Preserve its existing resolution across provider changes. Test before removing any pin representation. |
| No valid default or Claude Code default | Start the app with notes available. Prompt for Pi setup. Block runs needing a default until one is selected. |
| Claude-pinned job or active bare alias such as `sonnet` | Identify the affected job or agent and require an explicit replacement. Keep unrelated work available. |
| Mixed provider list | Keep valid Pi choices. Report obsolete aliases without silently changing the selected provider. |

Separate loading settings from run readiness so an old config cannot break startup or job listing. Show affected items before saving changes. Preserve original TOML for rollback.

Replace the shared `claude-login.server.ts`, login functions and `ClaudeSignIn.tsx` with Pi-only equivalents. Retain `bin/pi-login`, local configuration and model discovery. Delete `bin/claude-login`, Claude aliases and engine toggles. Derive setup from Pi readiness, including local models. An old `setup_claude` marker alone cannot complete setup.

### 4. Preserve thread and usage history

Keep the existing persisted session key for this release behind a named accessor. Update `answers.server.ts`, `threads.server.ts` and `bin/bot-reply` consistently. Resume only if the ID exists in the correct Pi session directory. Otherwise start fresh with the visible post and thread, then save the new Pi session. Private Claude context will not transfer. Test queued replies, mentions, DMs and replies under notes.

Keep old database migrations and legacy DM identifiers readable. Isolate historical transcript parsing in `lib/usage.py` and `bin/usage-import`. Check Stats totals before and after repeated imports. New runs must record Pi even on early failures.

### 5. Simplify packaging and onboarding

Use the published app image directly for releases and build the app stage for source checkouts. Preserve version stamps, trial upgrades and updater behavior. Remove the Claude npm layer, environment variables, startup checks, project links, volume mount and volume repair from `docker/Dockerfile`, `docker/start`, `compose.yml` and `bin/nocha`. Keep the Pi volume and its ownership checks. Leave unused Claude volumes and data on disk for rollback.

Review `install.sh`, release workflows, backup/restore, starter templates, help, demo, README, security notes and install docs. Recheck the in-progress space changes so each space retains its own Pi credentials and sessions.

## Release checks and rollback

1. Run `bin/nocha check` on Linux with Landlock and `tests/rehearse_update.sh` on disposable data. Verify a clean install, an existing Pi setup and an old Claude-only setup. Include a second space.
2. With no Claude binary or mount, exercise login, model suggestions, scheduled and manual jobs, DM, thread resume, Stop and retry. Confirm a denied file and a blocked web request stay blocked. Check the final image and startup logs for Claude installation or auth probes.
3. Review remaining Claude references individually. Limit them to compatibility, historical data, protected paths, migration guidance, tests and legitimate model names.
4. Before rollout, save the previous image and back up configuration, database, notes and session state. Stop active runs before switching. If permissions, routing or history regress, stop the new version and restore the previous image and matching snapshot. Rehearse this on a copy first.
