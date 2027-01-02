// The capture sheet (CaptureButton): a box for the words, typed or spoken, and where they go. The mic
// streams what you say into the box; "Type instead" leaves it there to fix, a place's button saves it there at
// once (DM: a message to the agent picked from a list, whose thread then opens). It closes then, and
// a toast says where they went. Centred on every screen. Rendered in a portal, so it takes the page's colours, not the
// dark side panel's.
import { CalendarPlus, CircleAlert, Keyboard, ListTodo, Loader2, Mic, TextCursorInput, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { AgentIcon } from '#/components/AgentIcon'
import { AgentsMark } from '#/components/place-marks'
import { RecordingMeter } from '#/components/Voice'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { useDms } from '#/hooks/use-assistant'
import type { DmId } from '#/lib/dm'
import { cn } from '#/lib/utils'

// here: into the editor the sheet was opened from, at its cursor. A DM's channel: sent to its agent there.
export type SaveTo = 'today' | 'task' | 'here' | DmId
/** The big button: Insert (an editor is on screen) or Add to today. */
export type Primary = 'today' | 'here'

export type SheetState =
  | { stage: 'compose' }
  | { stage: 'starting' }
  | { stage: 'recording' }
  /** Stopped: the words are being written out, into the box. */
  | { stage: 'writing' }
  | { stage: 'error'; message: string }

/** b after a, a space between (unless a ends in one). */
export const joinWords = (a: string, b: string) => (!a.trim() ? b : !b ? a : /\s$/.test(a) ? a + b : `${a} ${b}`)

export function CaptureSheet({
  state,
  elapsed,
  level,
  text,
  onText,
  partial,
  liveFailed,
  noLive,
  onClose,
  onSave,
  onRecord,
  onStop,
  onCancel,
  primary = 'today',
  intoName = '',
  intoWhere = '',
  intoToday = false,
  canAsk = false,
}: {
  state: SheetState | null
  elapsed: number
  level: number
  /** The words in the box. */
  text: string
  onText: (text: string) => void
  /** The words so far, streamed while speaking (shown after the box's). */
  partial: string
  /** The live text stopped coming: the recording is written out when it stops instead. */
  liveFailed: boolean
  /** The provider has no live text. */
  noLive?: boolean
  onClose: () => void
  onSave: (to: SaveTo) => void
  /** The mic in the box: start recording. None: no mic (no voice key). */
  onRecord?: () => void
  /** Stop recording, the words into the box. */
  onStop: () => void
  primary?: Primary
  /** The editor, for "Write in …": "this note", "this thread" (empty: no editor to insert into). */
  intoName?: string
  /** Which note it is, under that: its folder and name. */
  intoWhere?: string
  /** The editor is today's daily note: Insert already goes in today, so no "Today" button. */
  intoToday?: boolean
  /** Something answers questions (nocha.toml's reply): the DM button shows. */
  canAsk?: boolean
  onCancel: () => void
}) {
  const stage = state?.stage
  const live = stage === 'starting' || stage === 'recording'
  const recording = stage === 'recording'
  const composing = stage === 'compose'
  const box = composing || live || stage === 'writing'
  // A place's button: while recording it stops and saves; in the box, it saves what's there.
  const canSave = recording || (composing && !!text.trim())

  const area = useRef<HTMLTextAreaElement>(null)
  // Keep the newest words in view.
  useEffect(() => {
    if (live) area.current?.scrollTo({ top: area.current.scrollHeight })
  }, [partial, live])
  // Back in the box after speaking: the cursor at the end, to fix or go on typing.
  useEffect(() => {
    if (stage !== 'compose') return
    const ta = area.current
    if (!ta) return
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
    ta.scrollTo({ top: ta.scrollHeight })
  }, [stage])

  // iOS only raises the keyboard for a focus made in the tap itself, on a box that can be typed in: so
  // it's made one first (flushSync), not once the words are written out.
  const typeInstead = () => {
    flushSync(onStop)
    // Focused already (tapped while recording): a second focus alone would do nothing.
    area.current?.blur()
    area.current?.focus()
  }

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && !live && onClose()}>
      <DialogContent
        // Our own ✕ (top right): while recording it cancels, which the stock one can't.
        showCloseButton={false}
        // While recording, a stray tap outside mustn't lose the words; Escape cancels, as the ✕ does.
        onInteractOutside={(e) => live && e.preventDefault()}
        onEscapeKeyDown={(e) => {
          if (!live) return
          e.preventDefault()
          onCancel()
        }}
        // The box when typing, else the main button, not the corner ✕. (The effect above can't do it on
        // opening: the portal puts the sheet on the page a render later.)
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          const el = e.currentTarget as HTMLElement
          if (composing) {
            const ta = el.querySelector('textarea')
            ta?.focus()
            ta?.setSelectionRange(ta.value.length, ta.value.length)
          } else el.querySelector<HTMLElement>('[data-primary]')?.focus()
        }}
        className="flex max-h-[calc(100dvh-2rem)] max-w-[min(26rem,calc(100%-2rem))] flex-col gap-0 rounded-2xl border-0 p-5 shadow-2xl sm:max-w-[26rem] md:p-6"
      >
        <div className="flex items-center">
          <DialogTitle className="text-[15px] leading-normal font-bold">{title(state)}</DialogTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            // Bigger to the finger than it looks.
            className="-my-2 -mr-2 ml-auto size-11 text-muted-foreground [&_svg:not([class*=size-])]:size-5"
            aria-label={live ? 'Cancel recording' : 'Close'}
            title={live ? 'Cancel (throw the recording away)' : 'Close'}
            onClick={live ? onCancel : onClose}
          >
            <X />
          </Button>
        </div>
        <DialogDescription className="sr-only">A note, typed or spoken</DialogDescription>

        {box && (
          <>
            {live && (
              <div className="mt-3 flex">
                <RecordingMeter elapsed={elapsed} level={level} active={recording} />
              </div>
            )}
            {/* The words: typed, and while speaking the ones coming after them. */}
            <textarea
              ref={area}
              aria-live={live ? 'polite' : undefined}
              value={composing ? text : joinWords(text, partial)}
              // Not while writing out, or the phone's keyboard would go: what's typed then is ignored.
              readOnly={live}
              onChange={(e) => composing && onText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  if (canSave) onSave(primary)
                }
              }}
              placeholder={
                composing
                  ? onRecord
                    ? 'Type, or tap the mic to speak…'
                    : 'Type…'
                  : stage === 'starting'
                    ? 'Opening the microphone…'
                    : stage === 'writing'
                      ? 'Writing it out…'
                      : liveFailed || noLive
                        ? 'Recording…'
                        : 'Listening…'
              }
              className={cn(
                'mt-4 field-sizing-content min-h-36 max-h-[40dvh] w-full resize-none rounded-lg px-3 py-2.5 text-[17px] leading-relaxed outline-none [overflow-wrap:anywhere] placeholder:text-muted-foreground',
                composing ? 'border bg-transparent focus-visible:ring-2 focus-visible:ring-ring/50' : 'border border-transparent bg-muted/60',
              )}
            />
            <p className="mt-2 min-h-5 truncate text-center text-xs text-muted-foreground">
              {live && liveFailed ? 'Live text isn’t available right now: it’s written out when you stop.' : live && noLive ? 'Your words appear when you stop.' : ''}
            </p>
            {/* The mic and the other places small, then the big button: beside them, or with a note's name, on a row of its own under them. */}
            <div className={cn('mt-1 flex gap-1.5', primary === 'here' && 'flex-wrap [&>[data-small]]:grow')}>
              {live || stage === 'writing' ? (
                <Small
                  icon={stage === 'writing' ? <Loader2 className="animate-spin" /> : <Keyboard />}
                  name="Type instead"
                  // Wide enough for its two words.
                  className="w-19"
                  onClick={typeInstead}
                  disabled={!recording}
                  label="Type instead"
                  title="Stop recording: what you said is in the box, to fix or go on typing"
                />
              ) : (
                onRecord && <Small icon={<Mic />} name="Speak" onClick={onRecord} label="Speak" title="Speak: the words come into the box" />
              )}
              <Small icon={<ListTodo />} name="Task" onClick={() => onSave('task')} disabled={!canSave} label="Save as a task" title="A to-do" />
              {canAsk && <DmButton disabled={!canSave} onPick={onSave} />}
              {primary === 'here' && !intoToday && (
                <Small icon={<CalendarPlus />} name="Today" onClick={() => onSave('today')} disabled={!canSave} label="Add to today" title="Add to today’s note" />
              )}
              <Button
                size="lg"
                className={cn('h-12 min-w-0 flex-1 gap-1.5 px-2.5 text-[15px]', primary === 'here' && 'basis-full')}
                data-primary
                onClick={() => onSave(primary)}
                disabled={!canSave}
                aria-label={primary === 'here' ? `Write in ${intoName}` : 'Add to today'}
                title={primary === 'here' ? `Write in ${intoName}${intoWhere ? ` (${intoWhere})` : ''}, at the cursor` : 'Add to today’s note'}
              >
                {primary === 'here' ? (
                  <>
                    <TextCursorInput />
                    <span className="flex min-w-0 flex-col items-start leading-tight">
                      <span className="max-w-full truncate">Write in {intoName}</span>
                      {intoWhere && <span className="max-w-full truncate text-xs font-normal opacity-80">{intoWhere}</span>}
                    </span>
                  </>
                ) : (
                  <>
                    <CalendarPlus /> Today
                  </>
                )}
              </Button>
            </div>
          </>
        )}

        {state?.stage === 'error' && (
          <Body icon={<CircleAlert className="size-7 text-destructive" />}>
            <p className="text-sm text-muted-foreground">{state.message}</p>
            <Footer>
              <Button size="lg" className="h-12 flex-1" data-primary onClick={onClose}>
                OK
              </Button>
            </Footer>
          </Body>
        )}
      </DialogContent>
    </Dialog>
  )
}

function title(state: SheetState | null) {
  switch (state?.stage) {
    case 'compose':
      return 'Add a note'
    case 'starting':
    case 'recording':
      return 'Voice note'
    case 'writing':
      return 'Transcribing…'
    case 'error':
      return 'Couldn’t save it'
    default:
      return ''
  }
}

/** DM: the agents, and a tap on one sends it there. With only one agent there's nothing to pick: it's sent to it. */
function DmButton({ disabled, onPick }: { disabled: boolean; onPick: (to: DmId) => void }) {
  const dms = useDms()
  const look = { icon: <AgentsMark />, name: 'DM', disabled }
  if (dms.length === 1)
    return <Small {...look} onClick={() => onPick(dms[0].id)} label={`DM ${dms[0].label}`} title={`Send it to ${dms[0].label}, answered in a thread`} />
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Small {...look} label="DM an agent" title="Send it to an agent, answered in a thread" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" collisionPadding={8} className="max-w-[calc(100vw-1rem)] min-w-48">
        {dms.map((d) => (
          <DropdownMenuItem key={d.id} onSelect={() => onPick(d.id)} className="min-h-11 text-[15px] md:min-h-9 md:text-sm">
            <span aria-hidden className="w-5 shrink-0 text-center">
              <AgentIcon icon={d.icon} />
            </span>
            <span className="truncate">{d.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A small button beside the big one: its icon, its name under it. The rest of its props are a menu's, when it opens one. */
export function Small({
  icon,
  name,
  label,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'children' | 'name'> & {
  icon: React.ReactNode
  name: string
  label: string
  title: string
}) {
  return (
    <Button
      variant="outline"
      {...props}
      className={cn('h-12 w-11 shrink-0 flex-col gap-0.5 px-0 text-[11px] leading-none font-medium [&_svg:not([class*=size-])]:size-4.5', className)}
      aria-label={label}
      data-small
    >
      {icon}
      {name}
    </Button>
  )
}

function Body({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mt-4 flex flex-col items-center text-center">
      {icon}
      <div className="mt-3 w-full">{children}</div>
    </div>
  )
}

function Footer({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 flex w-full gap-2.5">{children}</div>
}
