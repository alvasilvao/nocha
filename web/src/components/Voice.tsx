// The mic button (CaptureButton) and the meter (dot, time, waveform) its modal (CaptureSheet) shows
// while recording.
import { Loader2, Mic } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '#/components/ui/button'
import { clock } from '#/lib/dates'
import { cn } from '#/lib/utils'

const BARS = 32

/** The last few seconds of levels, newest on the right; flat when not recording. */
function useWaveform(active: boolean, elapsed: number, level: number) {
  const [bars, setBars] = useState<number[]>(() => Array(BARS).fill(0))
  const lastTick = useRef(-1)
  useEffect(() => {
    if (!active) return setBars(Array(BARS).fill(0))
    if (elapsed === lastTick.current) return
    lastTick.current = elapsed
    setBars((b) => [...b.slice(1), level])
  }, [active, elapsed, level])
  return bars
}

/** While the mic is on: a pulsing red dot (grey while it opens), the time and the waveform. */
export function RecordingMeter({ elapsed, level, active = true }: { elapsed: number; level: number; active?: boolean }) {
  const bars = useWaveform(active, elapsed, level)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="relative flex size-3 shrink-0">
        {active && <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive opacity-60" />}
        <span className={cn('relative inline-flex size-3 rounded-full', active ? 'bg-destructive' : 'bg-muted-foreground/40')} />
      </span>
      <span className="w-12 shrink-0 text-lg font-light tabular-nums">{clock(elapsed)}</span>
      {/* On a narrow screen the oldest bars are cut off on the left. */}
      <div className="flex h-8 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden" aria-hidden>
        {bars.map((v, i) => (
          <span
            key={i}
            className="w-1 shrink-0 rounded-full bg-primary transition-[height] duration-100"
            style={{ height: `${Math.max(12, Math.min(100, v * 140))}%`, opacity: 0.3 + 0.7 * (i / BARS) }}
          />
        ))}
      </div>
    </div>
  )
}

/** The mic: idle, recording (red) or busy (sending / starting). */
export function MicButton({
  ref,
  state,
  onClick,
  label,
  className,
  floating,
  badge,
  press,
  perf,
  icon: shown,
}: {
  ref?: React.RefObject<HTMLButtonElement | null>
  /** In place of the mic when idle (the capture button's +). */
  icon?: React.ReactNode
  /** More handlers for the button (capture's hold-and-slide). */
  press?: React.ButtonHTMLAttributes<HTMLButtonElement>
  state: 'idle' | 'recording' | 'busy'
  onClick: () => void
  /** What a tap on it is called in the timings (lib/perf.ts), if not its label. */
  perf?: string
  label: string
  className?: string
  /** The round button at the bottom right on the phone. */
  floating?: boolean
  /** A small count in the corner (captures waiting to be sent). */
  badge?: number
}) {
  const icon = state === 'busy' ? <Loader2 className="animate-spin" /> : state === 'idle' && shown ? shown : <Mic />
  return (
    <Button
      ref={ref}
      size={floating ? 'icon-lg' : 'icon-sm'}
      variant={floating ? 'default' : 'ghost'}
      title={label}
      data-perf={perf ?? (state === 'recording' ? 'stop recording' : undefined)}
      aria-label={label}
      aria-pressed={state === 'recording'}
      // Keep the focus (and the cursor) in the editor on desktop.
      onMouseDown={(e) => e.preventDefault()}
      {...press}
      onClick={onClick}
      disabled={state === 'busy'}
      className={cn(
        'relative',
        state === 'recording' && 'text-destructive',
        floating && 'size-12 rounded-full shadow-lg [&_svg:not([class*=size-])]:size-5',
        // The round mic wears the header band's colour: the accent is kept for unread.
        floating &&
          (state === 'recording'
            ? 'bg-destructive text-white'
            : 'bg-(--panel) text-white hover:bg-[color-mix(in_oklch,var(--panel),white_12%)]'),
        className,
      )}
    >
      {icon}
      {!!badge && (
        <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-white">
          {badge}
        </span>
      )}
    </Button>
  )
}
