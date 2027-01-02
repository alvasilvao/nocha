# Write a job

A job is something an agent does on a schedule and posts to Nocha, such as a morning brief, a nightly
lesson or a review of yesterday's note. Each job is a folder in your data folder, the hidden `.nocha/` in your space:
`~/Nocha/.nocha/jobs/<name>/`, if your space is `~/Nocha` ([Install](install.md#what-runs-and-where-things-are)). Every job has the same shape, and one reader handles it
(`lib/jobs.py`). There are no special cases per job.

## The quickest way

In Nocha: **Ask Nocha** (on Agents, or `/new <what it should do>` in any box). Say what you want and
when; it picks the agent, and makes the job or says first what it would make. Or fill one in yourself, under
**Ideas and templates**. From the terminal, in the install folder (the tools run inside Nocha's container, through
`bin/nocha exec`: there the paths in `nocha.toml` are right):

```sh
bin/nocha exec bin/job-new --list                      # kinds of job shipped with the code
bin/nocha exec bin/job-new check-in check-in           # one from a template
bin/nocha exec bin/job-new brief brief-berlin --when "Mon..Fri 07:00" --when "Sat,Sun 09:30"   # days, several times
bin/nocha exec bin/study-add "🧘 Yoga" "A daily practice I understand"   # a study topic (also makes its topic note)
bin/nocha exec bin/job-new --blank weather --label Weather --icon 🌦 --at 07:00   # your own
```

`--blank` gives you `job.toml` (no permissions except writing `data/`), a starter `prompt.md`, an empty
`instructions.md` and `data/`, and checks its schedule. Its folder is in the data folder
(`~/Nocha/.nocha/jobs/weather/` by default): edit its files there, on this computer. Give the job the rules it
needs, then try it:

```sh
bin/nocha exec bin/nocha-runs start weather            # run it now, in the background (or /run weather in Nocha)
tail -f ~/Nocha/.nocha/state/runs/weather/*.log        # its progress
ls ~/Nocha/.nocha/logs/weather-*.jsonl                 # the full transcript of each run, for 30 days
```

The result appears as a post in the job's channel (`~weather`). The channel is created with the first post.

## The folder

| File | | |
|---|---|---|
| `job.toml` | required | what it is, when it runs, where it posts, what it may do |
| `prompt.md` | required | what the agent does on every run |
| `instructions.md` | optional | your standing instructions on top of the prompt; a thread may change them |
| `prepare` | optional, executable | runs first; what it prints becomes `{{CONTEXT}}`; exit 10 skips the run |
| `after` | optional, executable | runs with the result file once it's saved |
| `gather.py` | optional, instead of `prepare` | the same, written by an agent and approved by you; [confined](#gatherpy) |
| `scripts/` | optional | helper scripts its runs use (with `shell = true`); a thread may add and change them |
| `data/` | made for it | its results and any state it keeps (in git from the nightly backup on) |

Your data folder is a git repo, on this computer only: a change made from a thread is committed there at once,
and everything else in the job's folder each night. Not `scratch/`, where a run builds its examples.

## `job.toml`

```toml
label = "Weather"                 # its name in Nocha (the channel is the label in lower case: ~weather)
icon = "🌦"
# agent = "tutor"                 # the agent it belongs to (agents/tutor/); left out: Nocha, the default
# paused = true                   # keeps its times, but doesn't run on them
schedule = ["07:00"]              # times: "22:00", "Mon,Thu 07:30", "Mon..Fri 06:00", "Sat 09:00", "1st 08:00" (monthly)
                                  # [] = off. At most 24 a day, at least an hour apart.
# timezone = "Europe/Rome"        # its times, and the date its runs go by, are there wherever you are; left out:
                                  # the time zone in Settings → Profile
post = "channel"                  # its result is a post in its channel
# post = "none"                   # not posted (it only writes files: notes, data)
# post = { thread = "daily", under = "{daily}/{date}" }   # its last words go in the thread of that
                                  # note's post in the Journal ({daily} = the daily notes' folder,
                                  # nocha.toml's [folders]; {date} = today)
# max_minutes = 20               # a run is stopped after this long (default 20, at most 55)
# template = "study"              # the template it was made from (below)

[rules]                           # only for a job with less than its agent: nothing that isn't listed. Without
                                  # this table it can do what its agent can
web = true                        # search and read web pages
agents = false                    # start helper agents
shell = false                     # run any command; false: only `commands`
read = ["job", "notes"]           # places it may read
write = ["job:data"]              # places it may write: the only ones, enforced by the system
commands = ["video-search"]       # with shell = false: a tool in the code's bin/, or a program on PATH
# calendar = true                 # it's given today's events (Settings → Calendar), titles and times;
                                  # with web = true, a page could send it out
# connectors = ["github"]         # services it may use, by their id in Settings → Connectors
```

**Places** are `job` (its folder), `job:<folder>` (e.g. `job:data`), `notes` (the whole vault) and
`notes:<folder>` (e.g. `notes:Study`; `notes:{daily}` is your daily notes' folder, whatever nocha.toml's
`[folders]` calls it). `read` and `write` take a list of places.

**What "enforced" means:** a run gets these rules, as far as its agent has them too, and nothing else, and no
questions asked. The run is also confined by the operating system (Landlock): it may write only its
`write` places and Pi's own folder, and a shell command can't write anywhere else either
([What a job can do](what-a-job-can-do.md)). Check what a job may
do with `bin/nocha exec bin/job-config <name>`, or open the ⓘ in its channel in Nocha.

**Connectors** are services with an MCP server, such as Notion or GitHub. In Settings → Connectors, press Connect: Notion, Linear
and Todoist open their own page to allow it, and GitHub's steps take you to its token page. Any other goes by its address: with a
key, or its own sign-in page if that takes apps it doesn't know. Tick the tools jobs may use (those it says only read are
ticked to start with). Then give it to a job: Ask Nocha for a job that uses it, tick it in New job, or write `connectors`
in `job.toml` (its agent needs it too). That page also shows which jobs and agents can use each one, and the web; so does
each row on Agents. A job whose connector was removed doesn't run, and says why in ~alerts.
[How they're held](what-a-job-can-do.md#connectors).

<a id="running-a-job-on-pi"></a>

### The AI a job runs on

Every job, reply and DM runs on [Pi](https://github.com/earendil-works/pi), which comes with Nocha, with one of these:

| `<provider>` | What you sign in with |
| --- | --- |
| `openai-codex` | ChatGPT subscription |
| `github-copilot` | GitHub Copilot |
| `kimi-coding` | Kimi Code |
| `xai` | SuperGrok or X Premium |
| `opencode-go` | OpenCode Go (API key) |
| `zai` | Z.AI GLM Coding Plan, global (API key) |
| `openai` | OpenAI API key |
| `anthropic` | Claude API key, paid per use |
| `openrouter` | OpenRouter API key, paid per use |
| `local` | nothing: a server of your own (below) |

Sign in and pick the default model in Settings → AI, or sign in from a terminal: `bin/nocha exec pi`, then `/login`;
`/model` lists the model names. The default is `model` in the data folder's `nocha.toml`. A job can have its own, in its
`job.toml`:

```toml
model = "<provider>/<model>"
```

A Claude subscription can't be used: Anthropic doesn't allow it in other agents. Claude's models are there with a Claude
API key, GitHub Copilot, OpenCode Go or OpenRouter.

The sign-ins are in a Docker volume, [not in your space](install.md#what-isnt-in-your-space); every space on this
computer uses the same ones. The address and key of a server of your own are in a volume too, `nocha-secrets`.

**Models.** A run uses the job's `model`, else its agent's (Agents page, or `model` in `agent.toml`),
else the default in Settings → AI. A DM uses its agent's. A model only counts while its provider is the one in
use: `openrouter/<model>` is passed over while you're on ChatGPT, and counts again when you switch back. `model` may be a list,
one for each provider: `["openai-codex/<model>", "openrouter/<model>"]`. When you
change AI, Settings → AI lists the agents and jobs whose model isn't one of the new one's, with the closest it has
instead, for you to approve; until then they run on the default. It lists the models a provider no longer offers too.
Two exceptions:

- **One on your own server (`local/…`) always counts**, unless the list has one for the provider in use too. A job
  that keeps your notes on your computer never moves to a provider by itself.
- **A job with `engine = "pi"`**, from when there was a choice, keeps to its own `model`, whatever is in use.

A job or agent still set to Claude Code (`engine = "claude"`, or a model such as `sonnet`) doesn't run until you choose
another model for it in Settings → AI.

**Local models.** Ollama, LM Studio, llama.cpp, vLLM: any server with OpenAI's chat API. Give its address in
Settings → AI (`http://localhost:11434` for Ollama on this computer), then pick a model there, or for one job
`model = "local/qwen3:0.6b"`. Three things to get right:

- **Reachable from Docker.** Nocha runs in a container, so on Linux a server that listens only on localhost
  can't be reached: start Ollama with `OLLAMA_HOST=172.17.0.1` (Docker's own address for this computer; `0.0.0.0`
  opens it to your network too). A firewall may block it as well; with `ufw`:
  `sudo ufw allow from 172.16.0.0/12 to 172.17.0.1 port 11434 proto tcp`. With Docker Desktop, on a Mac, localhost works.
- **Context.** Set the server's to 32768 tokens or more (Ollama: `OLLAMA_CONTEXT_LENGTH=32768`; its own default
  can be less, and it cuts off the start of a longer conversation without saying so), and the same number in Settings.
- **A model that can use tools**, the more capable the better: small ones often get jobs wrong. Start with a job
  that only reads.

A run never gets the server's address or key: Nocha passes its chat requests on (`lib/local_model.py`), and
nothing else, so a run can't delete a model.

A run gets the job's rules, and a conversation also your instructions for the notes
and `nocha.toml`'s `[conversations]`. `read`, `write` and `web` are also held by the operating system. Pi has no permission
rules of its own, so Nocha adds them (`lib/pi-rules.ts`): with `shell = false`, one plain command at a
time (no `;`, pipes, redirects or `$`). Web search is the provider's own for `openai`
and `openai-codex` models. The others search with [Exa](https://exa.ai), at most 50 times a run: free up to a
limit, and past it with a key from Settings → AI. What they search for goes to Exa. The search is made by
Nocha, outside the run (`lib/websearch.py`), so the run never has the key.

A time missed while the computer was off or asleep isn't lost: the job runs once when it's back,
however many of its times went by (`CATCH_UP` in `lib/scheduler.py`).

**Agents.** Every job belongs to an agent, who posts it: a Tutor for several lessons, a Journal for
the daily review and the check-in. An agent is `agents/<id>/` in the data folder: `agent.toml`
(`label`, `icon`, `about`), `soul.md` (who it is: every run of its jobs reads it first, before the
job's own `instructions.md`, which win where they differ) and `limits.toml` (what it can reach, in its DM and its jobs,
the same keys as `[rules]`; none: the web and the job's own folder). A job has that, or less with `[rules]` of its
own, never more (docs/what-a-job-can-do.md, "An agent's limits"). Make and change
them on the Agents page, or with `bin/nocha exec bin/agent` (`new`, `edit`, `delete`, `move <job> <agent>`,
`pause`, `resume`, `schedule`, `timezone`, `needs`, `loses`, `widen`); each change is checked and committed.

After changing `schedule` by hand, `bin/nocha exec bin/job-schedule <name>` checks it and gives the next run; the
scheduler reads it again within a minute. Other changes need nothing: each run reads `job.toml` fresh.

## Changing and deleting a job

On **Agents**, open the job: **Edit** changes its name, icon, instructions and prompt. Renaming a study topic also renames its topic note and lessons (`Study/`), with the
links to them. **Delete**
stops it: its channel and posts stay, and its folder moves to `state/deleted-jobs/` in the data folder.
From the terminal: `bin/nocha exec bin/agent job-edit <job> …` and `job-delete <job>`.

## `prompt.md`

Plain instructions for the agent. These are filled in before each run:

| Placeholder | |
|---|---|
| `{{DATE}}`, `{{WEEKDAY}}`, `{{TIME}}` | today (`2026-12-18`, `Friday`, `07:00`) |
| `{{YESTERDAY}}`, `{{TOMORROW}}` (and `_WEEKDAY`), `{{WEEK_START}}`, `{{WEEK_END}}` | other days |
| `{{CONTEXT}}` (own line) | what `prepare` printed |
| `{{CALENDAR}}` (own line) | today's events, for a job with `calendar = true` (if the prompt has no such line, they go at the end) |
| `{{INSTRUCTIONS}}` (own line) | `instructions.md` (if the prompt has no such line, they go at the end) |
| `{{FORMAT}}` (own line) | the shared result format (`lib/job-format.md`): headings, items, links |
| `{{BIN}}` | the code's `bin/`, for a tool: `{{BIN}}/note --today --section Log "- …"` |

**The result:** the run must write one markdown file into `data/` (e.g. `data/{{DATE}}.md`), and it's posted.
So is any other `.md` file in `data/` or its subfolders, and only the newest one a run wrote answers replies, so
write just one. What the job keeps for its next runs goes in another kind of file (`data/state.txt`,
`data/given.jsonl`). A result written again the same day replaces that day's post: a job with several posts a day needs a
name for each (`data/{{DATE}}-evening.md`). With `post = "none"`, a `.json` file counts too. When there's nothing
worth posting today, have it write `data/skipped.txt` (one line: why): nothing is posted, and the run
doesn't count as failed. A run that ends with neither fails, and the failure is posted to `~alerts`.

## `instructions.md`

Your own standing instructions, like "keep it under 300 words" or "skip transfer news". They're kept
apart from the prompt, so what you asked for stays easy to see. The HTML comment at the top is
for whoever edits the file. The rest is added to the prompt at every run.

## Talking to a job

Reply under any of its posts in Nocha and the job's agent answers, continuing that run's
conversation. In a thread, when you ask, it may change:
- its `prompt.md`, its `instructions.md`, and the `schedule` line of
  `job.toml` ("from now on…", "run at 23:00"). Any other change to `job.toml` is undone, because a
  reply can't widen its own rules.
- helper scripts in `scripts/`, for a job with `shell = true` ("write a script that checks the three
  shops"): its runs use them inside their rules. Never `prepare` or `after`: they run outside the
  confinement, so you change them yourself.
- its work places: the job's own `write` places other than `data/`, such as `job:scratch` for building
  examples. Its results in `data/` are for scheduled runs only.
- your notes, within `nocha.toml`'s `[conversations]`. For a job with
  `web = true`, only the notes its own rules name, and still not where `[conversations]` refuses. Unattended scheduled runs follow only their job's.

Each change is committed in the data folder and reported in the thread with its diff.

Every note a job changes shows who did it on the note's page in Nocha ("Changes": `🗒 Daily review ·
after its run · added 3 lines under ## Log`). Runs, their `after` and replies tell Nocha before they
start writing; anything else that edits notes (Obsidian, git, a script) shows as "Outside Nocha".

## `prepare` and `after`

Both are scripts in any language. They run in the job's folder with `JOB_DIR`, `JOB_NAME`, `NOCHA_HOME`
(the data folder) and `NOTES_DIR` (the vault) set, and `NOCHA_CODE` (Nocha's code).

- **`prepare`** gathers what the run should start from: today's note, the last results, Nocha's
  database (`$NOCHA_HOME/state/nocha.db`, read-only). Its output fills `{{CONTEXT}}`. Exit 10 means
  "nothing to do today": the run is skipped quietly. Any other non-zero exit fails the run. Try it with
  `bin/nocha exec bin/job-prepare <name> [args]`. For a job with the web it can open only the notes the job's
  rules name, and no logs, backups or conversations (`lib/prepare.py`). One job may have both the web and your notes; to search
  about private ones without that risk, use two jobs, as `picks-topics` and
  `picks` do: one without the web writes what to look for, the other reads that.
- **`after`** gets the result file's path. It runs outside the run's confinement, as your own code, so
  it can do what the run itself may not. daily-review's checks the new note and archives the old one.
  A failure is reported in the run.

## `gather.py`

A script an agent wrote for the job, and you approved. Like `prepare`, it runs first, its output fills `{{CONTEXT}}` (or goes
at the end of a prompt without one), and exit 10 skips the run. Unlike `prepare`, it's confined, as the run is, and a little more:

- It has the web or your notes, never both: `gather = "web"` or `"notes"` in `job.toml`. With the web it reads none of your
  notes, nor the job's folder. With notes it reads what the job may, and has no network.
- It writes only files it keeps for next time, in the folder it starts in (`gather/web/` or `gather/notes/`). They're saved
  once the whole run has worked, so a run that failed finds the same things new.
- It uses only Python's standard library, and has 60 seconds, 512 MB of memory and 100 KB to print.
- With the web, a script that ends with an error or runs too long is tried again after 1 minute, then after 5: a site may be
  down for a moment.
- When it still fails, or prints nothing, the job doesn't run and ~alerts says why.

Ask Nocha in its DM for a job with one ("check this page every morning, and only tell me what's new"), or ask in a job's
thread. You see all of the script, or what changes in it, and **Create job** or **Use script** makes exactly that. It's
then tried once, keeping nothing: a new job stays paused until its script works, and a change replaces nothing until it does.
A job with a `prepare` can't have one. `lib/gather.py test <name>` tries it by hand.

## Templates: a kind of job

A template is a job shipped with the code, `templates/<name>/`: `prompt.md`, optional `prepare` and
`after`, an example `job.toml`, and a `README.md` whose first line `bin/job-new --list` shows. A job
made from it gets a copy of its prompt and scripts, its own to change. A later change to the template
reaches only jobs made after it.

To make one, write it in `templates/<name>/` in the code and give it a `job.toml` with sensible rules.
It's then available to everyone who installs the code. See [templates/README.md](../templates/README.md).

## Checklist

- `bin/nocha exec bin/job-config <name>`: it reads, and the rules are what you meant.
- `bin/nocha exec bin/job-prepare <name>`: the context is right (if it has a `prepare`).
- `bin/nocha exec bin/nocha-runs start <name>` (or `/run <name>`), then the post in Nocha, or `~alerts` if it failed.
- Ask for a change in a thread and check the reported diff.
