// Each place's letter on its link (`data-go`) while ⌃⌘ or Ctrl+Alt is held (hooks/use-go-keys.ts); the
// places with no link on screen, in a strip at the bottom. And each numbered channel's number on its row (`data-go-channel`).
import { useLayoutEffect, useState } from 'react'
import { GO_KEYS, SPEAK_KEY } from '#/lib/go-keys'

export function KeyHints({ runner, voice, channels }: { runner: boolean; voice: boolean; /** The numbered channels' ids, from 1. */ channels: string[] }) {
  const [spots, setSpots] = useState<{ key: string; left: number; top: number }[]>([])
  useLayoutEffect(() => {
    const found: typeof spots = []
    for (const el of document.querySelectorAll<HTMLElement>('[data-go], [data-go-channel]')) {
      const key = el.dataset.go ?? (channels.indexOf(el.dataset.goChannel!) + 1 || '').toString()
      if (!key) continue
      const at = el.getBoundingClientRect()
      // Hidden (the phone's bar), or scrolled away: named in the strip.
      if (!at.width || at.bottom <= 0 || at.top >= window.innerHeight || found.some((s) => s.key === key)) continue
      // On a row, at its end; on the rail's icons, in the corner the count isn't in.
      found.push(
        at.width > 100
          ? { key, left: at.right - 28, top: at.top + at.height / 2 - 11 }
          : { key, left: Math.max(2, at.left - 4), top: Math.max(2, at.top - 4) },
      )
    }
    setSpots(found)
  }, [channels])

  const rest = [
    ...GO_KEYS.filter((g) => (runner || !g.runner) && !spots.some((s) => s.key === g.key)),
    ...(voice ? [{ key: SPEAK_KEY, name: 'Speak' }] : []),
  ]
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[90]" data-key-hints>
      {spots.map((s) => (
        <kbd
          key={s.key}
          style={{ left: s.left, top: s.top }}
          className="absolute grid h-[22px] min-w-[22px] place-items-center rounded-md bg-white px-1 font-mono text-xs font-semibold text-black uppercase shadow-md ring-1 ring-black/20"
        >
          {s.key}
        </kbd>
      ))}
      {rest.length > 0 && (
        <div className="absolute bottom-4 left-1/2 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-popover px-4 py-3 text-xs text-muted-foreground shadow-lg">
          {rest.map((g) => (
            <span key={g.key} className="flex items-center gap-1.5 whitespace-nowrap">
              <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground uppercase">{g.key}</kbd>
              {g.name}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
