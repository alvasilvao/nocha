// The box at the bottom of a thread (threads/ReplyBox.tsx) and of a DM (AskBox.tsx): a textarea
// that grows with its text, the 🎤 (its Insert goes in at the cursor) and ➤. What's typed, its draft
// and sending are the caller's.
import { useLoaderData, useRouter } from '@tanstack/react-router'
import { Loader2, SendHorizontal } from 'lucide-react'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { WithIcon } from '#/components/AgentIcon'
import { CaptureButton } from '#/components/CaptureButton'
import type { NoteEditorHandle } from '#/components/NoteEditor'
import { Button } from '#/components/ui/button'
import { usePlaces } from '#/hooks/use-places'
import { useKeyboardClose } from '#/hooks/use-keyboard-close'
import { useKeyboardEnd } from '#/hooks/use-keyboard-end'
import { useVoiceTarget } from '#/lib/voice-target'
import { runSlash } from '#/components/slash'
import { getJobNames } from '#/functions/commands'
import { parseCommand, suggestions } from '#/lib/commands'
import type { Command, Where } from '#/lib/commands'
import { mentionMenu } from '#/lib/mentions'
import { nameMenu } from '#/lib/name-menu'
import type { Mentionable } from '#/lib/mentions'
import { afterSend } from '#/lib/after-send'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'
import { AttachButton } from '#/components/AttachButton'
import { titlePasted } from '#/lib/paste-link'
import { filesOf, movedTo, notPlaced, uploadFiles } from '#/lib/upload'

/** A textarea standing in for the note editor, so the mic's Insert (CaptureButton) works in it too. */
function useTextareaHandle(ta: React.RefObject<HTMLTextAreaElement | null>, setText: (f: (t: string) => string) => void) {
  const mark = useRef<number | null>(null)
  const handle = useRef<NoteEditorHandle>(null)
  useImperativeHandle(handle, () => ({
    setText: (text) => setText(() => text),
    focus: () => ta.current?.focus(),
    markInsert: () => {
      // At the end stays unmarked: the words then follow whatever is typed while they're written out.
      const el = ta.current
      mark.current = el && el.selectionEnd < el.value.length ? el.selectionEnd : null
    },
    insertAtMark: (text) => {
      setText((t) => {
        const at = Math.min(mark.current ?? t.length, t.length)
        const before = t.slice(0, at)
        const sep = before && !/\s$/.test(before) ? ' ' : ''
        return before + sep + text + t.slice(at)
      })
      mark.current = null
    },
    clearMark: () => {
      mark.current = null
    },
    setPartial: () => {},
  }))
  return handle
}

/**
 * `voice`: where the 🎤's words go (useVoiceTarget's id and words for it). `send` is "Send"/"Ask",
 * the ➤'s label. `postId`: the thread's post, for /remind. A line starting with a slash command
 * (lib/commands.ts) does it instead of being sent; typing `/` shows them. `agents`: who @ can ask here;
 * typing `@` shows them; `~`, `/` and `[[` with a letter show channels, folders and notes. `inline`: placed by what it's in, not along the bottom of the page. `autoFocus`: the cursor in it from the start.
 */
export function Composer({
  ta,
  text,
  setText,
  placeholder,
  send,
  sending,
  onSend,
  voice,
  postId,
  agents = NO_AGENTS,
  inline = false,
  autoFocus = false,
}: {
  ta: React.RefObject<HTMLTextAreaElement | null>
  text: string
  setText: React.Dispatch<React.SetStateAction<string>>
  placeholder: string
  send: string
  sending: boolean
  onSend: () => void
  voice: { id: string; label: string }
  postId?: number
  agents?: Mentionable[]
  inline?: boolean
  autoFocus?: boolean
}) {
  const ui = useParts()
  const router = useRouter()
  const runner = useLoaderData({ from: '__root__', select: (d) => d.runner ?? true })
  const where: Where = useMemo(() => ({ thread: postId !== undefined, runner }), [postId, runner])
  const [running, setRunning] = useState(false)
  const slash = useSlashMenu(text, where)
  const places = usePlaces()
  const tree = useLoaderData({ from: '__root__', select: (d) => d.notesTree })
  // Where the cursor is, for the @ or the link being typed; null once its menu is left (Esc), until the next key.
  const [cursor, setCursor] = useState<number | null>(null)
  const asked = cursor === null ? null : mentionMenu(text, cursor, agents)
  const naming = useMemo(() => (cursor === null ? null : nameMenu(text, cursor, places.names, tree)), [text, cursor, places, tree])
  const named = asked ? null : naming
  const menu: MenuRow[] = asked
    ? asked.agents.map((a) => ({
        label: `${a.icon} ${a.label}`,
        what: 'Reads your notes and answers here',
        fill: `${text.slice(0, asked.from)}@${a.label} ${text.slice(cursor!).replace(/^ /, '')}`,
        cursor: asked.from + a.label.length + 2,
      }))
    : // A command first: a reply that starts with one is the command.
      [
        ...slash,
        ...(named?.rows ?? []).map((r) => ({
          label: r.label,
          what: r.what,
          fill: `${text.slice(0, named!.from)}${r.write} ${text.slice(cursor!).replace(/^(?:\]\])? ?/, '')}`,
          cursor: named!.from + r.write.length + 1,
        })),
      ]
  const [at, setAt] = useState(0)
  useEffect(() => setAt(0), [menu.length])

  /** Pictures or files (📎, paste, drop): uploaded, their `![[…]]` at the cursor, a line each. */
  const addFiles = async (files: File[]) => {
    const el = ta.current
    const was = el ? el.value : text
    const at = el ? el.selectionEnd : text.length
    const embeds = await uploadFiles(files)
    if (!embeds) return
    if (el && !el.isConnected) return notPlaced(embeds)
    // Written on meanwhile: the cursor stays where it is by then.
    const cursor = el && el.value !== was ? el.selectionEnd : null
    if (el && cursor !== null) {
      const before = el.value
      requestAnimationFrame(() => {
        const to = movedTo(before, el.value, cursor)
        el.setSelectionRange(to, to)
      })
    }
    setText((t) => {
      const i = movedTo(was, t, at)
      const before = t.slice(0, i)
      const after = t.slice(i)
      return before + (before && !before.endsWith('\n') ? '\n' : '') + embeds + (after && !after.startsWith('\n') ? '\n' : '') + after
    })
    el?.focus()
  }

  const pick = (row: MenuRow) => {
    setText(() => row.fill)
    setCursor(null)
    ta.current?.focus()
    // Mid-text, the cursor goes after the name, not to the end.
    if (row.cursor !== undefined) requestAnimationFrame(() => ta.current?.setSelectionRange(row.cursor!, row.cursor!))
  }

  /** ➤ or ⌘/Ctrl+Enter: a command is done here; anything else is the caller's to send. */
  const submit = async () => {
    const cmd = parseCommand(text, where)
    if (!cmd) return onSend()
    if (running) return
    setRunning(true)
    try {
      const done = await runSlash(cmd.command, cmd.arg, {
        postId,
        go: (href) => void router.navigate({ href }),
        refresh: () => void router.invalidate(),
      })
      if (done) setText((t) => afterSend(t, text))
    } finally {
      setRunning(false)
    }
  }

  // Grows with its text, up to a third of the screen.
  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, window.innerHeight / 3)}px`
  }, [ta, text])

  const box = useRef<HTMLDivElement>(null)
  useKeyboardClose(box, ta)
  useKeyboardEnd(ta, !inline)

  const handle = useTextareaHandle(ta, setText)
  // A box that's just there (inline, not opened to write in) takes the page's mic once it's written in, not before.
  const [used, setUsed] = useState(!inline || autoFocus)
  const { target, claim } = useVoiceTarget(voice.id, voice.label, handle, used)

  return (
    <div
      ref={box}
      className={cn(
        !inline && 'sticky bottom-0 z-10 border-t bg-background/95 px-3 pt-2 pb-[calc(var(--safe-bottom)+0.5rem)] backdrop-blur-md md:px-4',
      )}
    >
      <div className={cn('relative', ui.composerColumn)}>
        {menu.length > 0 && (
          <div role="listbox" aria-label={asked ? 'Agents' : slash.length ? 'Commands' : 'Links'} className="absolute inset-x-0 bottom-full mb-3 max-h-64 overflow-y-auto rounded-lg border bg-popover py-1 text-sm shadow-md">
            {menu.map((m, i) => (
              <button
                key={m.fill}
                role="option"
                aria-selected={i === at}
                // Keeps the focus (and the phone's keyboard) in the box.
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setAt(i)}
                onClick={() => pick(m)}
                className={cn('flex w-full items-baseline gap-2 px-3 py-1.5 text-left', i === at && 'bg-accent')}
              >
                <span className="font-medium whitespace-nowrap"><WithIcon text={m.label} /></span>
                <span className="truncate text-xs text-muted-foreground">{m.what}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <textarea
            ref={ta}
            data-chat-input={inline ? undefined : ''}
            value={text}
            rows={1}
            autoFocus={autoFocus}
            placeholder={placeholder}
            onChange={(e) => {
              setText(e.target.value)
              setCursor(e.target.selectionEnd)
            }}
            onBlur={() => setCursor(null)}
            onFocus={() => {
              setUsed(true)
              claim()
            }}
            onPaste={(e) => {
              const files = filesOf(e.clipboardData)
              if (!files.length) return void titlePasted(e, setText)
              e.preventDefault()
              void addFiles(files)
            }}
            onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
            onDrop={(e) => {
              const files = filesOf(e.dataTransfer)
              if (!files.length) return
              e.preventDefault()
              void addFiles(files)
            }}
            onKeyDown={(e) => {
              // The command menu: ↑/↓ to move, Tab or Enter to take one, Esc to leave it.
              if (menu.length > 0 && !e.metaKey && !e.ctrlKey) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : menu.length - 1)) % menu.length)
                  return
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing)) {
                  e.preventDefault()
                  if (menu[at]) pick(menu[at])
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setCursor(null)
                  if (!asked && slash.length) setText((t) => t + ' ')
                  return
                }
              }
              // Desktop: ⌘/Ctrl+Enter sends. On the phone return is a new line; ➤ sends.
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void submit()
              }
            }}
            className="max-h-[33vh] min-h-10 flex-1 resize-none field rounded-lg px-3 py-2 text-(length:--body-size) leading-snug"
          />
          <AttachButton size="icon" onFiles={(f) => void addFiles(f)} />
          <CaptureButton target={target} />
          <Button size="icon" aria-label={send} title={`${send} (⌘/Ctrl+Enter)`} disabled={!text.trim() || sending || running} onClick={() => void submit()}>
            {sending || running ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          </Button>
        </div>
      </div>
    </div>
  )
}

const NO_AGENTS: Mentionable[] = []

/** fill: the whole text once picked; cursor: where the cursor goes then (else the end). */
type MenuRow = { label: string; what: string; fill: string; cursor?: number }

/**
 * What the command menu shows for what's typed: commands while `/name` is typed (each fills in
 * `/name `), and jobs while `/run <job>` is (each fills in `/run name`). Empty otherwise.
 */
function useSlashMenu(text: string, where: Where): MenuRow[] {
  const [jobs, setJobs] = useState<{ name: string; label: string }[] | null>(null)
  const runArg = /^\/run\s+(\S*)$/i.exec(text)?.[1]
  const wantJobs = runArg !== undefined && where.runner
  useEffect(() => {
    if (wantJobs && jobs === null) void getJobNames().then(setJobs, () => setJobs([]))
  }, [wantJobs, jobs])
  if (wantJobs) {
    const typed = runArg.toLowerCase()
    return (jobs ?? [])
      .filter((j) => j.name.toLowerCase().startsWith(typed) && j.name.toLowerCase() !== typed)
      .map((j) => ({ label: j.name, what: j.label, fill: `/run ${j.name}` }))
  }
  return suggestions(text, where).map((c: Command) => ({
    label: `/${c.name}${c.args ? ' ' + c.args : ''}`,
    what: c.what,
    fill: c.args ? `/${c.name} ` : `/${c.name}`,
  }))
}
