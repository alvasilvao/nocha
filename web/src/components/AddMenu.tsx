// On a phone, the round + at the bottom right of the tab pages (CaptureButton, compose + floating):
// Voice or Text, both into the capture sheet. Press and slide up for Voice (records at once), or left
// for Text (the box, to type). A tap without sliding leaves both showing, to tap one; a tap anywhere
// else closes them. While recording, it's the red mic (a tap stops and saves).
import { Mic, Plus, Type } from 'lucide-react'
import { useRef, useState } from 'react'
import { MicButton } from '#/components/Voice'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'

type Choice = 'mic' | 'text'
/** How far (px) to slide, up or left, to pick one. */
const SLIDE = 40
/** Less than this (px) is a tap. */
const TAP = 10

const OPTIONS: { choice: Choice; name: string; label: string; icon: React.ReactNode; at: string }[] = [
  { choice: 'mic', name: 'Voice', label: 'Voice note', icon: <Mic />, at: 'bottom-16 right-0.5' },
  { choice: 'text', name: 'Text', label: 'Type a note', icon: <Type />, at: 'right-16 bottom-0.5' },
]

export function AddMenu({
  state,
  record,
  write,
  label,
  badge,
}: {
  state: 'idle' | 'recording' | 'busy'
  record: () => void
  write: () => void
  label: string
  badge: number
}) {
  // The options show while pressing, and stay after a tap.
  const [open, setOpen] = useState(false)
  // The one the finger has slid to.
  const [hot, setHot] = useState<Choice | null>(null)
  const press = useRef<{ x: number; y: number; wasOpen: boolean; moved: boolean } | null>(null)

  const pick = (c: Choice) => {
    setOpen(false)
    setHot(null)
    if (c === 'mic') record()
    else write()
  }

  // Recording or starting: the sheet is up; the + is the mic, red.
  if (state !== 'idle') return <MicButton state={state} onClick={record} label={label} badge={badge} floating />

  return (
    <div className="relative">
      {open && <div className="fixed inset-0" onClick={() => setOpen(false)} aria-hidden />}
      {OPTIONS.map((o) => (
        <button
          key={o.choice}
          type="button"
          aria-label={o.label}
          tabIndex={open ? 0 : -1}
          onClick={() => pick(o.choice)}
          className={cn(
            'absolute grid size-11 place-items-center rounded-full border bg-background text-foreground shadow-lg transition-all duration-150 [&_svg]:size-5',
            o.at,
            open ? 'scale-100 opacity-100' : 'pointer-events-none scale-50 opacity-0',
            hot === o.choice && 'scale-125 border-transparent bg-(--panel) text-white',
          )}
        >
          {o.icon}
          <span className="pointer-events-none absolute right-full mr-2 rounded-md bg-foreground px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-background">
            {o.name}
          </span>
        </button>
      ))}
      <Button
        size="icon-lg"
        aria-label={label}
        aria-expanded={open}
        className="relative size-12 touch-none rounded-full bg-(--panel) text-white shadow-lg ring-1 ring-white/30 select-none [-webkit-touch-callout:none] hover:bg-[color-mix(in_oklch,var(--panel),white_12%)] [&_svg:not([class*=size-])]:size-5"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          press.current = { x: e.clientX, y: e.clientY, wasOpen: open, moved: false }
          setOpen(true)
          setHot(null)
        }}
        onPointerMove={(e) => {
          const p = press.current
          if (!p) return
          const left = p.x - e.clientX
          const up = p.y - e.clientY
          if (Math.hypot(left, up) > TAP) p.moved = true
          setHot(Math.max(left, up) < SLIDE ? null : up >= left ? 'mic' : 'text')
        }}
        onPointerUp={() => {
          const p = press.current
          press.current = null
          if (hot) return pick(hot)
          // Slid, but not to one: nothing. A tap: the options stay (a second tap closes them).
          if (p?.moved || p?.wasOpen) setOpen(false)
        }}
        onPointerCancel={() => {
          press.current = null
          setOpen(false)
          setHot(null)
        }}
        // Keyboard (Enter, Space): open or close the options.
        onClick={(e) => e.detail === 0 && setOpen((o) => !o)}
      >
        <Plus className={cn('transition-transform duration-150', open && 'rotate-45')} />
        {!!badge && (
          <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-white">
            {badge}
          </span>
        )}
      </Button>
    </div>
  )
}
