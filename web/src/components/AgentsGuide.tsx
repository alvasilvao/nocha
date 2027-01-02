// "How agents work", at the foot of the Agents page: what an agent and a job are, what they can
// reach, how jobs are made and changed, DMs and runs. It says what Nocha does
// today: keep it in step with lib/access.py, lib/agents.py, bin/agent, lib/dm_actions.py, bin/bot-reply and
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
            they all sound like the same coworker. A soul is words it follows.
          </p>
          <p>
            Every job belongs to one agent. <b>Nocha</b> is the default: a new job goes to it unless you pick another, and
            deleting an agent gives its jobs to Nocha, which can't be deleted.
          </p>
        </Part>

        <Part title="A job">
          <p>
            A job is an AI running on its own, with nobody watching. It has <b>a prompt</b> (what to do),
            plus your standing instructions, <b>its times</b> (up to 24 a day, an hour apart) and <b>where it posts</b> (its own
            channel, or a thread under a note).
          </p>
        </Part>

        <Part title="What agents can reach">
          <p>
            Every agent, the ones you make later too: <b>all your notes</b>, <b>the web</b> and <b>your connectors</b>. It's the
            same when you talk to it and in its jobs, so there's nothing to set.
          </p>
          <p>
            The operating system keeps each run there, with any program it starts. None reaches your home folder, Nocha's
            database or keys, the history of your notes, your network or the tailnet.
          </p>
          <p>
            <b>The risk:</b> a page could trick an agent into sending your notes out. The history can undo a change to a note,
            not that. <Link to="/permissions" className="text-primary underline">What agents can reach</Link>
          </p>
        </Part>

        <Part title="Making a job">
          <p>
            <b>Ask Nocha</b> in its DM: say what you want done, and it works out whether an agent you have can do it, or it takes a
            new one, and in how many jobs. One job it makes at once. For a new agent or several jobs,
            it says what it would make and waits for your yes.
          </p>
          <p>
            Or make one yourself, from an idea, a template or from nothing: <Link to="/new-job" className="text-primary underline">Ideas and templates</Link>.
            Nothing is made until you press Create.
          </p>
        </Part>

        <Part title="Changing a job">
          <p>
            <b>Here</b>: pause it, change its times, move it to another agent, or run it now.
          </p>
          <p>
            <b>In a thread under its post, or in its agent's DM</b>: ask for a change to what it does or when. An answer
            may change its prompt, your instructions and its times. Any other change to its files is undone.
          </p>
        </Part>

        <Part title="Talking to an agent">
          <p>
            <b>DM</b> on an agent, or <b>DM agents</b> on Home: each message you send is a post, and the agent answers in its thread. It can use
            all your notes, the web and your connectors, as in its jobs. It knows its jobs and their latest posts, and changes a job's prompt,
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
            What an agent can reach and what enforces it, with what isn't covered yet: <code>docs/what-a-job-can-do.md</code> in Nocha's
            code. Writing a job by hand: <code>docs/writing-a-job.md</code>.
          </p>
        </Part>
      </div>
    </details>
  )
}
