// The examples on Superpower your notes (components/StarterDay.tsx): what comes of a job, seen before you choose it.
// Written by hand, not made by a run, so they must stay true to what the templates do (templates/<name>/prompt.md).
import type { StarterPart } from '#/server/starter.server'

export type Entry = { who: string; icon: string; when: string; html: string; reply?: boolean }

export type JobExample = { where: string; entries: Entry[] }

export const JOB_EXAMPLES: Partial<Record<StarterPart, JobExample>> = {
  review: {
    where: 'Journal',
    entries: [
      {
        who: 'You',
        icon: '🙂',
        when: 'Tuesday, as you wrote it',
        html: '<p>dentist moved to friday 10. lunch w sam, they liked the garden idea, raised beds?? need to price wood. slept badly again</p>',
      },
      {
        who: 'You',
        icon: '🙂',
        when: 'Wednesday morning, after the daily review',
        html: '<blockquote><p>🗒 Lunch with Sam about the garden; slept badly again. · original</p></blockquote><h3>Log</h3><ul><li>Lunch with <a>Sam</a>, who liked the idea for <a>the garden</a>.</li><li>Slept badly again.</li></ul><h3>To do</h3><ul><li>☐ Price wood for the raised beds</li><li>☐ Dentist, moved to Friday at 10:00</li></ul>',
      },
    ],
  },
  city: {
    where: '~city',
    entries: [
      {
        who: 'Nocha',
        icon: '🏙',
        when: '07:00',
        html: '<h2>News</h2><h3>1 · The central library opens on Sundays</h3><p>From this week, 11:00–17:00 · <a>read</a></p><h2>Events this week</h2><h3>2 · Flea market at the canal</h3><p>Sat, 10:00–18:00 · Maybachufer, Neukölln · free — furniture and old records · <a>details</a></p><h2>City heads-up</h2><h3>3 · Trams back on the M10</h3><p>Full service again from today after two weeks of track work · <a>read</a></p>',
      },
      { who: 'You', icon: '🙂', when: '07:41', reply: true, html: '<p>From tomorrow, add anything about bike lanes.</p>' },
      { who: 'Nocha', icon: '🏙', when: '07:41', reply: true, html: '<p>Done: bike lanes are in from tomorrow’s brief.</p>' },
    ],
  },
}
