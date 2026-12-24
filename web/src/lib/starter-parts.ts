// The jobs Nocha comes with, in words: Welcome tells of them (routes/welcome.tsx), Superpower your notes makes
// them (routes/superpower.tsx, server/starter.server.ts). `ask`: made only if you give it an answer.
import type { StarterPart } from '#/server/starter.server'

export type StarterWords = { part: StarterPart; icon: string; title: string; when: string; line: string; ask?: { label: string; example: string } }

export const STARTER_PARTS: StarterWords[] = [
  { part: 'checkin', icon: '🌙', title: 'Evening check-in', when: '21:00', line: 'On a day you’ve written little, a question or two. Your answers go into today’s note.' },
  { part: 'review', icon: '🗒', title: 'Daily review', when: '02:00', line: 'Yesterday’s note cleaned up: a summary, to-dos, and pages for the people and topics in it. Your original is kept.' },
  { part: 'recaps', icon: '🗓', title: 'Weekly and monthly recaps', when: 'Sundays 22:00 and the 1st', line: 'What got done, what’s still open and what you decided, then the bigger picture each month. In #general.' },
  { part: 'morning', icon: '☀️', title: 'Morning', when: '07:00', line: 'Your day: the events on your calendar, what’s due, and what matters from your notes.' },
  { part: 'picks', icon: '📚', title: 'Picks', when: '06:00', line: 'Something to read, watch or listen to, chosen from the ideas and questions in your notes.' },
  { part: 'brief', icon: '📰', title: 'City brief', when: '07:00', line: 'Your city’s weather, news and what’s on.', ask: { label: 'Your city', example: 'Berlin' } },
  { part: 'tutor', icon: '🎓', title: 'Tutor', when: '05:00', line: 'A short lesson on what you’re learning, kept in your notes. The next one comes once you’ve read the last.', ask: { label: 'What you’re learning', example: 'Italian' } },
]
