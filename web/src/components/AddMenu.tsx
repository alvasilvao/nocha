// On a phone, the round + at the bottom right of the tab pages (CaptureButton, compose + floating),
// with voice set up (without, the + just opens the box to type). A tap records at once; the sheet's
// "Type instead" goes to the box. A shortcut: press and slide left for the box straight away. While
// recording, it's the red mic (a tap stops and saves).
import { Plus, Type } from 'lucide-react'
import { useRef, useState } from 'react'
import { MicButton } from '#/components/Voice'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'

/** How far (px) to slide left for the box. */
const SLIDE = 40
/** Less than this (px) is a tap. */
const TAP = 10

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
  // The "Text" bubble shows while pressing; `hot`: the finger has slid to it.
  const [pressed, setPressed] = useState(false)
  const [hot, setHot] = useState(false)
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  const release = () => {
    press.current = null
    setPressed(false)
    setHot(false)
  }

  // Recording or starting: the sheet is up; the + is the mic, red.
  if (state !== 'idle') return <MicButton state={state} onClick={record} label={label} badge={badge} floating />

  return (
    <div className="relative">
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute right-16 bottom-0.5 grid size-11 place-items-center rounded-full border bg-background text-foreground shadow-lg transition-all duration-150 [&_svg]:size-5',
          pressed ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
          hot && 'scale-125 border-transparent bg-(--panel) text-white',
        )}
      >
        <Type />
        <span className="absolute right-full mr-2 rounded-md bg-foreground px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-background">
          Text
        </span>
      </span>
      <Button
        size="icon-lg"
        aria-label={label}
        // In the timings (lib/perf.ts), which of the two it was.
        data-perf={hot ? '+ write' : '+ record'}
        className="relative size-12 touch-none rounded-full bg-(--panel) text-white shadow-lg ring-1 ring-white/30 select-none [-webkit-touch-callout:none] hover:bg-[color-mix(in_oklch,var(--panel),white_12%)] [&_svg:not([class*=size-])]:size-5"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          press.current = { x: e.clientX, y: e.clientY, moved: false }
          setPressed(true)
        }}
        onPointerMove={(e) => {
          const p = press.current
          if (!p) return
          const left = p.x - e.clientX
          const up = p.y - e.clientY
          if (Math.hypot(left, up) > TAP) p.moved = true
          setHot(left >= SLIDE && left > up)
        }}
        onPointerUp={() => {
          const p = press.current
          const text = hot
          release()
          if (!p) return
          if (text) write()
          // Slid, but not to Text: nothing.
          else if (!p.moved) record()
        }}
        onPointerCancel={release}
        // Keyboard (Enter, Space).
        onClick={(e) => e.detail === 0 && record()}
      >
        <Plus />
        {!!badge && (
          <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-white">
            {badge}
          </span>
        )}
      </Button>
    </div>
  )
}
