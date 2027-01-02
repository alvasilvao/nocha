// "How agents work", at the foot of the Agents page: what an agent and a job are, what a job may do
// and what holds it to that, how jobs are made and changed, DMs and runs. It says what Nocha does
// today: keep it in step with lib/agents.py (souls, limits), bin/agent, lib/dm_actions.py, bin/bot-reply and
// docs/what-a-job-can-do.md.
import { Link } from '@tanstack/react-router'
import { BookOpen, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="pb-1 text-sm font-semibold">{title}</h3>
      <div className="space-y-1.5 text-sm text-muted-foreground [&_b]:font-medium [&_b]:text-foreground">{children}</div>
    </div>
  )
}

export function AgentsGuide() {
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <BookOpen className="size-4 text-muted-foreground" />
        How agents work
        <ChevronRight className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-90" />
      </summary>
      <div className="grid gap-4 border-t p-3 md:grid-cols-2">
        <Part title="Agents and their jobs">
          <p>
            An <b>agent</b> is a coworker: a name, an icon and what it's for. Its <b>jobs</b> are the work it does. Their posts
            and answers show the agent as the author.
          </p>
          <p>
            Each agent has <b>a soul</b>: who it is, how it talks, what it cares about. Every run of its jobs reads it first, so
            they all sound like the same coworker. A soul is words it follows, not permissions.
          </p>
          <p>
            Every job belongs to one agent. <b>Nocha</b> is the default: a new job goes to it unless you pick another, and
            deleting an agent gives its jobs to Nocha, which can't be deleted.
          </p>
        </Part>

        <Part title="A job">
          <p>
            A job is an AI running on its own, with nobody watching. It has <b>a prompt</b> (what to do),
            plus your standing instructions, <b>its times</b> (up to 24 a day, an hour apart), <b>where it posts</b> (its own
            channel, or a thread under a note) and <b>its rules</b>.
          </p>
        </Part>

        <Part title="What a job may do">
          <p>
            Its rules are the whole list, shown on every job above: what it may <b>read</b> and <b>write</b> (its own folder,
            a folder of your notes, or all of them), whether it has <b>the web</b>, and which <b>commands</b> it may run.
            Anything not listed is refused.
          </p>
          <p>
            Two locks hold it: the AI's own permissions, and the operating system, which also holds any program the job
            starts. A job never reaches your home folder, other jobs, Nocha's database or keys, this computer, your network
            or the tailnet. <b>⚠</b> marks access that goes past the job itself, like all your notes or any command.
          </p>
        </Part>

        <Part title="What an agent can reach">
          <p>
            You say it once, for the agent: the web, which notes, which commands. It's the same when you talk to it and in its
            jobs, and a job is only what to do and when. Some jobs have less than their agent (a news job that sees none of your
            notes, say), never more. What a job can do is on its row. Nocha starts capable, so anything you make fits it: the web, helper agents, all your
            notes, and Nocha's own tools, but never any command. A new agent starts narrow: the web and each job's own
            folder, no notes, no commands.
          </p>
          <p>
            <b>A job with both the web and your private notes</b> could be tricked by a page into sending them
            out. You decide whether it's worth it. <Link to="/permissions" className="text-primary underline">What agents can reach</Link>
          </p>
          <p>
            Only you give an agent more: here, in <b>Edit</b>, when a new job needs more and you allow it, or by asking Nocha in its
            DM, which says under its answer what it gave. A thread, a draft or a run never does.
          </p>
        </Part>

        <Part title="Making a job">
          <p>
            <b>Ask Nocha</b> in its DM: say what you want done, and it works out whether an agent you have can do it, or it takes a
            new one, and in how many jobs. One job that needs no new access it makes at once. For a new agent, several jobs or
            more access, it says what it would make, with the access, and waits for your yes.
          </p>
          <p>
            Or make one yourself, from an idea, a template or from nothing: <Link to="/new-job" className="text-primary underline">Ideas and templates</Link>.
            You see what it may do in plain words first, and if it needs more than its agent has, Nocha asks before giving the
            agent that. Nothing is made until you press Create.
          </p>
        </Part>

        <Part title="Changing a job">
          <p>
            <b>Here</b>: pause it, change its times, move it to another agent, or run it now.
          </p>
          <p>
            <b>In a thread under its post, or in its agent's DM</b>: ask for a change to what it does or when. An answer
            may change its prompt, your instructions and its times, <b>never its rules</b>: a change to them is undone.
          </p>
          <p>
            <b>What it may do</b> follows its agent: change that with Edit on the agent. A job with rules of its own, for less,
            has them in its <code>job.toml</code>, in Nocha's data folder. Move a job and it can do what its new agent can.
          </p>
        </Part>

        <Part title="Talking to an agent">
          <p>
            <b>DM</b> on an agent, or <b>DM agents</b> on Home: each message you send is a post, and the agent answers in its thread. It reads and writes the
            notes you gave it, and its own DM folder, with the web and commands if you gave it those: as in its jobs. It knows its jobs and their latest posts, and changes a job's prompt,
            instructions or times when you ask, as a thread under its post would.
          </p>
        </Part>

        <Part title="Runs">
          <p>
            Each run's log and prompt are under <b>Last run</b> and <b>Prompt</b> on its job. A run that fails says so in
            ~alerts. A run is stopped after its time, or if it uses more than 3 GB of memory.
          </p>
          <p>
            When a run ends, what it left in the AI's working folder goes. Its conversation stays, so a reply in its thread
            can carry it on.
          </p>
        </Part>

        <Part title="More">
          <p>
            Every rule and what enforces it, with what isn't covered yet: <code>docs/what-a-job-can-do.md</code> in Nocha's
            code. Writing a job by hand: <code>docs/writing-a-job.md</code>.
          </p>
        </Part>
      </div>
    </details>
  )
}
