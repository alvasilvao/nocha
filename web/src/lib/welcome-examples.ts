// The examples on the Welcome page (routes/welcome.tsx): what a post or a note looks like once Nocha is
// doing something for you. Written by hand, not made by a run, so they must stay true to what the
// templates do (templates/<name>/prompt.md).

/** What "Get this one" leads to in New job: a gallery idea, or a template. */
export type Pick = { idea: string } | { template: string }

export type Entry = { who: string; icon: string; when: string; html: string; reply?: boolean }

export type Example = { id: string; tab: string; icon: string; why: string; where: string; entries: Entry[]; pick: Pick | null }

export const EXAMPLES: Example[] = [
  {
    id: 'day',
    tab: 'Your day, tidied',
    icon: '🗒',
    why: 'Write or dictate into today’s note as the day goes, without tidying. Overnight it’s organized, your original is kept, and the people and topics you mention get pages of their own.',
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
    pick: { template: 'daily-review' },
  },
  {
    id: 'ask',
    tab: 'Ask your notes',
    icon: '💬',
    why: 'What you write today is something you can ask about months from now. Your agent reads your notes, so you don’t have to remember where you put it.',
    where: 'DM with Assistant',
    entries: [
      { who: 'You', icon: '🙂', when: '18:02', html: '<p>What did Sam and I decide about the garden?</p>' },
      {
        who: 'Assistant',
        icon: '🤖',
        when: '18:02',
        reply: true,
        html: '<p>Raised beds. Sam liked the idea at lunch on <a>9 March</a>, and on <a>21 March</a> you chose larch over pine. Still open in your notes: ordering the soil.</p>',
      },
    ],
    pick: null,
  },
  {
    id: 'brief',
    tab: 'A morning brief',
    icon: '📰',
    why: 'News on your city, team or field, waiting when you wake up. Ask for more in a reply, or tell it to change.',
    where: '#berlin',
    entries: [
      {
        who: 'Assistant',
        icon: '📰',
        when: '07:00',
        html: '<h3>Trams back on the M10</h3><p>Full service resumes today after two weeks of track work. <a>Source</a></p><h3>Rain from 16:00</h3><p>Dry and 14° until then: cycle in, take a jacket.</p><h3>Flea market at the canal, Saturday</h3><p>10:00–18:00, free. <a>Source</a></p>',
      },
      { who: 'You', icon: '🙂', when: '07:41', reply: true, html: '<p>From tomorrow, add anything about bike lanes.</p>' },
      { who: 'Assistant', icon: '📰', when: '07:41', reply: true, html: '<p>Done: bike lanes are in from tomorrow’s brief.</p>' },
    ],
    pick: { idea: 'morning-brief' },
  },
  {
    id: 'lesson',
    tab: 'A daily lesson',
    icon: '🎓',
    why: 'Five minutes a day on something you’re learning, each lesson building on the last. Your questions are answered underneath.',
    where: '#italian',
    entries: [
      {
        who: 'Assistant',
        icon: '🎓',
        when: '07:30',
        html: '<h3>Ordering a coffee</h3><p><b>Vorrei</b> means “I would like”, and is politer than <i>voglio</i>: <i>Vorrei un caffè, per favore.</i></p><p>Try it: how would you ask for two croissants?</p>',
      },
      { who: 'You', icon: '🙂', when: '08:15', reply: true, html: '<p>Vorrei due cornetti?</p>' },
      { who: 'Assistant', icon: '🎓', when: '08:15', reply: true, html: '<p>Exactly. Add <i>per favore</i> and you’re set.</p>' },
    ],
    pick: { idea: 'lesson' },
  },
]
