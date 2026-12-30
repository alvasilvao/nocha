// To-do's box for a new one: type it and press Enter (or +), and it goes in today's note (a later day's: that
// day's). In the box, a row under it has its day, time and repeat, so it needn't be opened again to give it
// them. A time typed first ("14:00 call the dentist") is its time. What's picked is written into its line
// (newTodoText in lib/todo-fields.ts); ✕ or Esc drops it all. It goes through the outbox, so it works offline too.
import { CalendarDays, Clock, Plus, Repeat, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { DayButton } from '#/components/TodoEditor'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import { readPrefs } from '#/lib/calendar'
import { dayLabel, parseDay, ymd } from '#/lib/dates'
import { useKeptText } from '#/lib/kept-text'
import { enqueue } from '#/lib/outbox'
import { REPEAT_CHOICES, hhmm, newTodo, newTodoText } from '#/lib/todo-fields'
import type { NewTodoPicks } from '#/lib/todo-fields'
import { cn } from '#/lib/utils'

export const OFFLINE_NOTE = 'Saved on this device. It goes to Nocha when it can be reached.'

const NOTHING: NewTodoPicks = { day: null, start: null, repeat: null }
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => i * 30)

const dayAfter = (day: string) => {
  const d = parseDay(day)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
}

export function TodoAdd() {
  const [text, setText] = useKeptText('todo')
  const [picks, setPicks] = useState(NOTHING)
  const [inside, setInside] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useTypeToStart(input)

  const today = ymd(new Date())
  const tomorrow = dayAfter(today)
  const f = newTodo(text, picks, today)
  const open = inside || !!text.trim()
  const starts = useMemo(() => (f.start === null || HALF_HOURS.includes(f.start) ? HALF_HOURS : [...HALF_HOURS, f.start].sort((a, b) => a - b)), [f.start])

  // A press elsewhere closes an empty one. Not by its blur: Safari's buttons don't take the focus, so a press
  // on one of its own would close it too. A press that closes a list or the month only does that.
  useEffect(() => {
    if (!inside) return
    const onDown = (e: PointerEvent) => {
      if (form.current?.contains(e.target as Node) || document.querySelector('[role=dialog], [role=listbox]')) return
      setInside(false)
      if (!input.current?.value.trim()) setPicks(NOTHING)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [inside])

  /** Nothing to add after all. */
  const cancel = () => {
    setText('')
    setPicks(NOTHING)
    setInside(false)
    input.current?.blur()
  }

  const add = async () => {
    if (!text.trim()) return
    const line = newTodoText(text, picks, today, readPrefs().length)
    setText('')
    // The day stays for the next one, as its button shows; a time or a repeat is this one's.
    setPicks({ ...NOTHING, day: picks.day })
    input.current?.focus()
    const r = await enqueue({ kind: 'todo-add', text: line }).catch(() => null)
    if (!r) {
      setText((cur) => (cur.trim() ? cur : line))
      return toast.error("Couldn't add it to today's note")
    }
    if (r === 'queued') toast(OFFLINE_NOTE, { icon: '✅', id: 'todo-offline' })
  }

  const dayChoice = (day: string, label: string) => (
    <button
      type="button"
      aria-pressed={f.day === day}
      // The box keeps the focus, and the phone its keyboard.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => setPicks((p) => ({ ...p, day }))}
      className={cn(
        'h-8 cursor-pointer rounded-md px-2.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
        f.day === day && 'bg-accent font-medium text-accent-foreground',
      )}
    >
      {label}
    </button>
  )
  const otherDay = f.day !== today && f.day !== tomorrow

  return (
    <form
      ref={form}
      className="mx-3 mt-3 scroll-mt-16 rounded-xl border bg-card focus-within:ring-2 focus-within:ring-ring/40"
      onFocus={() => setInside(true)}
      onKeyDown={(e) => {
        // Not one from its lists or month: those close first.
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || !form.current?.contains(e.target as Node)) return
        e.preventDefault()
        cancel()
      }}
      onSubmit={(e) => {
        e.preventDefault()
        void add()
      }}
    >
      <div className="flex items-center gap-1 py-1 pr-1 pl-3">
        <input
          ref={input}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            // The page went to the one just added: back to the box for the next, clear of the page's header.
            form.current?.scrollIntoView({ block: 'nearest' })
          }}
          placeholder="Add a to-do…"
          aria-label="New to-do"
          enterKeyHint="done"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none placeholder:text-muted-foreground"
        />
        {open && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Cancel" title="Cancel" className="text-muted-foreground" onMouseDown={(e) => e.preventDefault()} onClick={cancel}>
            <X />
          </Button>
        )}
        {text.trim() && (
          <Button type="submit" size="icon-sm" aria-label="Add">
            <Plus />
          </Button>
        )}
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t px-1.5 py-1">
          <div role="group" aria-label="Day" className="flex items-center gap-0.5">
            {dayChoice(today, 'Today')}
            {dayChoice(tomorrow, 'Tomorrow')}
            <span className={cn('flex items-center rounded-md', otherDay && 'bg-accent')}>
              <DayButton
                value={otherDay ? f.day! : ''}
                words={otherDay ? dayLabel(f.day!, today) : 'Other day'}
                icon={<CalendarDays className="mr-1.5 size-4 shrink-0 text-muted-foreground" />}
                onChange={(v) => setPicks((p) => ({ ...p, day: v || null }))}
              />
            </span>
          </div>
          <div className="flex items-center gap-0.5">
            <Clock className="ml-1 size-4 shrink-0 text-muted-foreground" />
            <Select
              label="Time"
              value={f.start === null ? '' : String(f.start)}
              onChange={(v) => setPicks((p) => ({ ...p, start: v ? Number(v) : null }))}
              muted={f.start === null}
              options={[{ value: '', label: 'All day' }, ...starts.map((m) => ({ value: String(m), label: hhmm(m) }))]}
            />
          </div>
          <div className="flex items-center gap-0.5">
            <Repeat className="ml-1 size-4 shrink-0 text-muted-foreground" />
            <Select
              label="Repeat"
              value={f.repeat ?? ''}
              onChange={(v) => setPicks((p) => ({ ...p, repeat: v || null }))}
              muted={!f.repeat}
              options={[
                { value: '', label: 'Once' },
                ...(f.repeat && !(REPEAT_CHOICES as readonly string[]).includes(f.repeat) ? [{ value: f.repeat, label: f.repeat }] : []),
                ...REPEAT_CHOICES.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) })),
              ]}
            />
          </div>
        </div>
      )}
    </form>
  )
}
