// Adding a to-do from the calendar (routes/calendar.tsx).
import { useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { SNAP } from '#/components/calendar/gestures'
import type { Draft } from '#/components/calendar/gestures'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { addTodoOn } from '#/functions/calendar'
import { undoCapture } from '#/functions/voice'
import { DAY_SHORT, dayLabel, hhmm, MON, parseDay, toMin } from '#/lib/calendar'

/**
 * "New to-do · Fri 18 Dec, 14:00–15:00": the words go at the end of today's note as
 * `14:00-15:00 words 📅 2026-12-18` (no times for an all-day one), so the to-do shows in that
 * timeframe here and on the To-do page. The times can be changed, or dropped (All day). Undo in
 * the toast, as on /todo.
 */
export function AddTodoDialog({ draft, today, length, onClose }: { draft: Draft | null; today: string; length: number; onClose: () => void }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [allDay, setAllDay] = useState(true)
  const [from, setFrom] = useState('09:00')
  const [to, setTo] = useState('10:00')
  // How long it is, in minutes: moving the start moves the end by it. Kept apart from the fields, so
  // an end held back by midnight gets its length again when the start moves earlier.
  const span = useRef(60)
  const pickFrom = (value: string) => {
    setFrom(value)
    const min = toMin(value)
    if (min !== null) setTo(hhmm(Math.min(min + span.current, 24 * 60 - 1)))
  }
  const pickTo = (value: string) => {
    setTo(value)
    const a = toMin(from)
    const b = toMin(value)
    if (a !== null && b !== null && b > a) span.current = b - a
  }
  // Unticking All day: a timeframe of the default length from 09:00, or from now on today.
  const untick = (checked: boolean) => {
    setAllDay(checked)
    if (checked || shown.current?.start != null) return
    const now = new Date()
    const start = shown.current?.day === today ? Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / SNAP) * SNAP) : 9 * 60
    span.current = length
    setFrom(hhmm(start))
    setTo(hhmm(Math.min(start + length, 24 * 60 - 1)))
  }
  // A new draft sets the fields; the last one stays shown while the dialog closes.
  const shown = useRef<Draft | null>(null)
  if (draft && draft !== shown.current) {
    shown.current = draft
    const timed = draft.start != null
    if (allDay === timed) setAllDay(!timed)
    if (timed) {
      if (from !== hhmm(draft.start!)) setFrom(hhmm(draft.start!))
      span.current = (draft.end ?? draft.start! + length) - draft.start!
      const end = hhmm(Math.min(draft.start! + span.current, 24 * 60 - 1))
      if (to !== end) setTo(end)
    }
  }
  const day = shown.current?.day ?? today
  const d = parseDay(day)
  const rel = dayLabel(day, today)
  const when = rel ?? `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
  const start = toMin(from)
  const end = toMin(to)
  const badTimes = !allDay && (start === null || end === null || end <= start)

  const save = async () => {
    const t = text.trim()
    if (!t || !draft || busy || badTimes) return
    setBusy(true)
    const r = await addTodoOn({ data: { text: t, day, start: allDay ? null : start, end: allDay ? null : end } }).catch(() => null)
    setBusy(false)
    if (!r) return toast.error("Couldn't add it to today's note")
    setText('')
    onClose()
    await router.invalidate()
    toast(`To-do for ${rel ? when.toLowerCase() : when}${allDay ? '' : `, ${from}–${to}`}`, {
      icon: '✅',
      action: {
        label: 'Undo',
        onClick: async () => {
          const u = await undoCapture({ data: { id: r.noteId, line: r.raw } }).catch(() => null)
          router.invalidate()
          if (!u?.ok) toast('It was changed since, so it stays')
        },
      },
    })
  }

  return (
    <Dialog open={draft !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent variant="top" className="gap-3 sm:max-w-md">
        <DialogTitle className="pr-10">New to-do</DialogTitle>
        <DialogDescription className="sr-only">Added to today's note, due in this timeframe.</DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What needs doing?"
            aria-label="To-do"
            enterKeyHint="done"
            className="w-full rounded-lg border bg-card px-3 py-2 text-[16px] outline-none focus:ring-2 focus:ring-ring/40"
          />
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium">{when}</span>
            <label className="ml-auto flex items-center gap-1.5 text-muted-foreground">
              <input type="checkbox" checked={allDay} onChange={(e) => untick(e.target.checked)} className="size-4 accent-primary" />
              All day
            </label>
          </div>
          {!allDay && (
            <div className="flex items-center gap-2 text-sm">
              <input
                type="time"
                step={SNAP * 60}
                value={from}
                onChange={(e) => pickFrom(e.target.value)}
                aria-label="From"
                className="min-w-0 flex-1 rounded-md border bg-card px-2 py-1 text-[16px] tabular-nums"
              />
              <span className="text-muted-foreground">–</span>
              <input
                type="time"
                step={SNAP * 60}
                value={to}
                onChange={(e) => pickTo(e.target.value)}
                aria-label="Until"
                className="min-w-0 flex-1 rounded-md border bg-card px-2 py-1 text-[16px] tabular-nums"
                />
            </div>
          )}
          {badTimes && <p className="text-xs text-destructive">It has to end after it starts.</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!text.trim() || busy || badTimes}>
              Add
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
