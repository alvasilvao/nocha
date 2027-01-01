// The jobs Nocha comes with, in words: Superpower your notes tells of them and makes them (components/StarterDay.tsx,
// routes/superpower.tsx, server/starter.server.ts). `next`: what its first run brings, and when
// (for those that don't run at once). `ask`: made only if you give it an answer. `agent`: Journal's (starter.server.ts).
import type { StarterPart } from '#/server/starter.server'

export type StarterWords = { part: StarterPart; icon: string; title: string; when: string; line: string; next?: { at: string; soon: string }; ask?: { label: string; example: string }; agent?: true }

export const STARTER_PARTS: StarterWords[] = [
  { part: 'checkin', agent: true, icon: '🌙', title: 'Evening check-in', when: '21:00', line: 'On a day you’ve written little, a question or two. Your answers go into today’s note.', next: { at: '21:00', soon: 'a question or two under the day’s note, if you’ve written little' } },
  { part: 'review', agent: true, icon: '🗒', title: 'Daily review', when: '02:00', line: 'Yesterday’s note cleaned up: a summary, to-dos, and pages for the people and topics in it. Your original is kept.', next: { at: '02:00', soon: 'the day’s note tidied, your original kept' } },
  { part: 'recaps', agent: true, icon: '🗓', title: 'Weekly and monthly recaps', when: 'Sundays 22:00 and the 1st', line: 'What got done, what’s still open and what you decided, then the bigger picture each month.' },
  { part: 'morning', agent: true, icon: '☀️', title: 'Morning', when: '07:00', line: 'Your day: the events on your calendar, what’s due, what matters from your notes, and a loose end you may have forgotten.', next: { at: '07:00', soon: 'your day' } },
  { part: 'picks', icon: '📚', title: 'Picks', when: '06:00', line: 'Something to read, watch or listen to, chosen from the ideas and questions in your notes.', next: { at: '06:00', soon: 'something to read, watch or listen to, from what you wrote' } },
  { part: 'city', icon: '🏙', title: 'City', when: '07:00', line: 'Your city’s news, what’s on this week and what to look out for.', ask: { label: 'Your city', example: 'Berlin' } },
  { part: 'tutor', icon: '🎓', title: 'Tutor', when: '05:00', line: 'A short lesson on what you’re learning, kept in your notes. The next one comes once you’ve read the last.', ask: { label: 'What you’re learning', example: 'Italian' } },
]

/** The first runs of these, soonest first: when each comes ("Today 21:00") and what it brings. */
export function firstRuns(parts: StarterPart[], now = new Date()) {
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  return STARTER_PARTS.flatMap((p) => (p.next && parts.includes(p.part) ? [{ ...p, ...p.next, today: p.next.at > time }] : []))
    .sort((a, b) => Number(b.today) - Number(a.today) || a.at.localeCompare(b.at))
    .map(({ part, icon, title, soon, today, at }) => ({ part, icon, title, soon, when: `${today ? 'Today' : 'Tomorrow'} ${at}` }))
}
