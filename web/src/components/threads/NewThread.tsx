// A new thread with an agent, in the pane beside its DM (/dms/<agent>/new) or, Nocha's, beside the agents (/agents/new);
// or with any agent about a note, beside the note (components/ThreadSidePane.tsx);
// the whole screen on a phone: a box to say it in, and once sent, the thread. Nocha's is where agents and jobs are made (lib/dm_actions.py): it says what each is.
import { sendKeys } from '#/lib/change-key'
import { ConnectionStatus } from '#/components/ConnectionStatus'
import { useLoaderData, useRouter } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { ChevronLeft, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AgentIcon } from '#/components/AgentIcon'
import { Composer } from '#/components/Composer'
import { openNewProject } from '#/components/SectionDialogs'
import { ThreadMark } from '#/components/ThreadMark'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { ask } from '#/functions/agent'
import { getNoteReach } from '#/functions/agents'
import { afterSend } from '#/lib/after-send'
import { hasThreadAt, NEW_THREAD } from '#/lib/channel-link'
import { ONLY_START, projectStart, START, untouched } from '#/lib/ask-project'
import { DM_CHANNEL } from '#/lib/dm'
import { keptText, setKeptText, useKeptText } from '#/lib/kept-text'
import { saveTyped } from '#/lib/note-sessions'
import { failed } from '#/lib/notice'
import { openOverlay } from '#/lib/overlay'
import { pastedWords } from '#/lib/pasted'

const boxOf = (channel: string) => `new-thread:${channel}`
const EXAMPLES = [
  'Every Friday morning, tell me what’s on near me this weekend',
  'Quiz me every morning on what I’m learning',
  'Every Sunday, read my notes of the week and suggest what to focus on next',
]

/** Opens a new thread with Nocha beside the agents, to have something made; its message is started, for `agent` if one is named. */
export function askNocha(router: AnyRouter, agent?: string) {
  startMessage(agent)
  openOverlay(router, ASK_NOCHA, { open: hasThreadAt(router.history.location.pathname) })
}
export const ASK_NOCHA = `/agents/${NEW_THREAD}`

/** What was written there and not sent stays. */
export function startMessage(agent?: string) {
  if (untouched(keptText(boxOf(DM_CHANNEL)))) setKeptText(boxOf(DM_CHANNEL), agent ? `Nocha, give ${agent} a new job: ` : START)
}

export function NewThread({
  channel: first,
  who: firstWho,
  about,
  onClose,
  onAsked,
  back,
}: {
  channel: string
  who: { label: string; icon: string }
  /** The note it's about: then another agent can be picked. */
  about?: { id: string; title: string }
  onClose: () => void
  onAsked: (postId: number) => void
  back?: { label: string; go: (by: 'arrow') => void }
}) {
  const router = useRouter()
  const ta = useRef<HTMLTextAreaElement>(null)
  const dms = useLoaderData({ from: '__root__', select: (d) => d.channels }).filter((c) => c.dm)
  const [picked, setPicked] = useState(first)
  const channel = about ? picked : first
  const who = dms.find((c) => c.id === channel)?.dm ?? firstWho
  // What each agent may do with the note; unknown until it's answered, and then only the agent itself says.
  const [reach, setReach] = useState<Awaited<ReturnType<typeof getNoteReach>>>({})
  const aboutId = about?.id
  useEffect(() => {
    if (!aboutId) return
    let gone = false
    getNoteReach({ data: aboutId }).then(
      (r) => !gone && setReach(r ?? {}),
      () => {},
    )
    return () => void (gone = true)
  }, [aboutId])
  const can = reach[channel]
  // By the note, not the agent: picking another keeps what's typed.
  const [text, setText] = useKeptText(about ? `ask-note:${about.id}` : boxOf(channel))
  const [sending, setSending] = useState(false)
  const only = ONLY_START.test(text)
  const makes = !about && channel === DM_CHANNEL
  const projectFolder = makes ? projectStart(text) : null
  const focusEnd = () => {
    ta.current?.focus()
    ta.current?.setSelectionRange(ta.current.value.length, ta.current.value.length)
  }
  useEffect(focusEnd, [])

  const [keys] = useState(sendKeys)
  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    if (only) return void toast('Say what it should do first')
    if (about && can && !can.reads) return void toast(`${who.label} can’t see this note`)
    setSending(true)
    try {
      if (about && !(await saveTyped(about.id))) return void toast.error('The note isn’t saved yet, so it would be read without your last changes. Try again once it is.')
      const r = await ask({ data: { text: body, channel, about: about?.id, pasted: pastedWords('', body) || undefined, key: keys.of(`${channel} ${about?.id ?? ''} ${body}`) } })
      keys.sent()
      setText((t) => afterSend(t, body))
      if (r.error) toast.error(r.error)
      await router.invalidate()
      onAsked(r.id)
    } catch (e) {
      failed(e)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex min-h-[var(--chat-height,100dvh)] flex-col lg:min-h-full">
      <header className="sticky top-0 z-20 flex h-(--pane-header) items-center gap-2 border-b bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md md:px-5">
        <button
          type="button"
          onClick={() => (back ? back.go('arrow') : onClose())}
          aria-label={`Back to ${back?.label ?? who.label}`}
          className="-ml-1.5 flex h-8 shrink-0 items-center rounded-md pr-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
        >
          <ChevronLeft className="size-5" />
          {back?.label}
        </button>
        <ConnectionStatus place="header" />
        <h2 className="flex min-w-0 items-baseline gap-2 truncate text-lg font-title">
          <ThreadMark aria-hidden className="size-5 shrink-0 self-center text-muted-foreground" />
          New thread <span className="truncate text-sm font-normal text-muted-foreground">{who.label}</span>
        </h2>
        <button
          type="button"
          onClick={() => (back ? back.go('arrow') : onClose())}
          aria-label="Close new thread"
          className="ml-auto hidden size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground lg:grid"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="flex-1 space-y-4 px-4 py-5 text-sm md:px-5">
        <div className="text-3xl" aria-hidden>
          <AgentIcon icon={who.icon} />
        </div>
        {about ? (
          <>
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              Ask
              {dms.length > 1 ? (
                <Select
                  label="Agent"
                  value={channel}
                  onChange={setPicked}
                  options={dms.map((c) => ({ value: c.id, label: c.dm!.label, hint: reach[c.id] && !reach[c.id].reads ? 'can’t see this note' : undefined }))}
                  className="border"
                />
              ) : (
                <b className="font-medium">{who.label}</b>
              )}
              about <b className="font-medium [overflow-wrap:anywhere]">{about.title}</b>
            </p>
            <p className="text-muted-foreground">
              {!can || can.writes
                ? 'Talk about it, or say what to add or change in it. The thread stays in your DMs.'
                : can.reads
                  ? `${who.label} can read this note but not change it. The thread stays in your DMs.`
                  : `${who.label} can’t see this note. What it may read is in its limits, on the Agents page.`}
            </p>
          </>
        ) : projectFolder !== null ? (
          <>
            <p>Tell me what you’re working on. I’ll ask about any missing details and propose a folder, agent, notes and any useful jobs for you to review.</p>
            <Button size="sm" variant="outline" onClick={() => openNewProject(projectFolder)}>Set up by hand</Button>
          </>
        ) : makes ? (
          <>
            <p>What do you want done? Say it in your own words, and I’ll work out whether it takes an agent, a job, or both.</p>
            <ul className="space-y-1.5 text-muted-foreground">
              <li>
                <b className="font-medium text-foreground">An agent</b> is a coworker: who it is, how it talks and what it may reach. A Tutor, say.
              </li>
              <li>
                <b className="font-medium text-foreground">A job</b> is something an agent does on its own, at set times: a lesson every
                morning. One agent can have many.
              </li>
            </ul>
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">For example:</p>
              {EXAMPLES.map((x) => (
                <Button
                  key={x}
                  size="sm"
                  variant="outline"
                  className="flex h-auto min-h-8 whitespace-normal text-left"
                  onClick={() => {
                    setText((t) => (untouched(t) || EXAMPLES.includes(t) ? x : `${t.trimEnd()}\n${x}`))
                    requestAnimationFrame(focusEnd)
                  }}
                >
                  {x}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">Ask {who.label} anything: it answers here.</p>
        )}
      </div>
      <Composer
        ta={ta}
        text={text}
        setText={setText as React.Dispatch<React.SetStateAction<string>>}
        placeholder={`Ask ${who.label}…`}
        send="Ask"
        sending={sending}
        onSend={send}
        voice={{ id: 'new-thread', label: 'your message' }}
      />
    </div>
  )
}
