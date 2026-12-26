// The keys, shown while ⌘/Ctrl is held (hooks/use-go-keys.ts says when): a strip at the bottom with the
// shortcuts, and after G, once let go, each place's letter on its link (`data-go`), with those that have no
// link on screen in the strip. Keys that work without ⌘/Ctrl are named apart: with it, W closes the tab.
import { useLayoutEffect, useState } from 'react'
import type { HintPhase } from '#/hooks/use-go-keys'
import { isMac } from '#/hooks/use-go-keys'
import { CALENDAR_KEYS, GO_KEYS } from '#/lib/go-keys'

const Key = ({ children }: { children: React.ReactNode }) => (
  <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-foreground">{children}</kbd>
)

type Hint = readonly [key: string, what: string]

function Row({ title, keys }: { title: string; keys: readonly Hint[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="font-medium text-foreground">{title}</span>
      {keys.map(([k, what]) => (
        <span key={k} className="flex items-center gap-1.5 whitespace-nowrap">
          <Key>{k}</Key>
          {what}
        </span>
      ))}
    </div>
  )
}

const HELD: Hint[] = [
  ['K', 'Jump to…'],
  ['G', 'Go to a place'],
  ['Enter', 'Send'],
  ['/', 'All shortcuts'],
]
const ALONE: Hint[] = [
  ['+', 'Add or ask'],
  ['Alt ↑ / ↓', 'Channel above or below'],
  ['Alt Shift ↑ / ↓', 'Next unread'],
  ['Shift Esc', 'Mark all read'],
]

export function KeyHints({ phase, runner }: { phase: HintPhase; runner: boolean }) {
  const [spots, setSpots] = useState<{ key: string; left: number; top: number }[]>([])
  useLayoutEffect(() => {
    if (phase !== 'go') return setSpots([])
    const found: typeof spots = []
    for (const el of document.querySelectorAll<HTMLElement>('[data-go]')) {
      const key = el.dataset.go!
      const at = el.getBoundingClientRect()
      // Hidden (the phone's bar), or scrolled away: named in the strip.
      if (!at.width || at.bottom <= 0 || at.top >= window.innerHeight || found.some((s) => s.key === key)) continue
      // On a row, at its end; on the rail's icons, in the corner the count isn't in.
      found.push(at.width > 100 ? { key, left: at.right - 28, top: at.top + at.height / 2 - 11 } : { key, left: Math.max(2, at.left - 4), top: Math.max(2, at.top - 4) })
    }
    setSpots(found)
  }, [phase])

  if (!phase) return null
  const mod = isMac() ? '⌘' : 'Ctrl'
  const rest = GO_KEYS.filter((g) => (runner || !g.runner) && !spots.some((s) => s.key === g.key))
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[90]" data-key-hints={phase}>
      {spots.map((s) => (
        <kbd
          key={s.key}
          style={{ left: s.left, top: s.top }}
          className="absolute grid h-[22px] min-w-[22px] place-items-center rounded-md bg-white px-1 font-mono text-xs font-semibold text-black uppercase shadow-md ring-1 ring-black/20"
        >
          {s.key}
        </kbd>
      ))}
      <div className="absolute bottom-4 left-1/2 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-2 rounded-lg border bg-popover px-4 py-3 text-xs text-muted-foreground shadow-lg">
        {phase === 'held' && (
          <>
            <Row title={`${mod} and`} keys={HELD} />
            <Row title={`Without ${mod}`} keys={ALONE} />
            {/^\/calendar(\/|$)/.test(location.pathname) && <Row title={`Calendar, without ${mod}`} keys={CALENDAR_KEYS} />}
          </>
        )}
        {phase === 'armed' && <span className="font-medium text-foreground">Let go of {mod}, then press a place’s letter</span>}
        {phase === 'go' && <Row title="Go to" keys={rest.map((g) => [g.key.toUpperCase(), g.name] as const)} />}
      </div>
    </div>
  )
}
