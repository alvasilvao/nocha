// A time as typed into a time field (components/ui/date-time.tsx).
import { pad } from '#/lib/dates'

/** '9', '930', '9:30' or '9.30' → '09:00', '09:30'; null when it isn't a time of day. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.h ]?(\d{2}))?$/.exec(text.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2] ?? 0)
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null
}
