// Superpower your notes (components/StarterDay.tsx): the jobs a new Nocha is built around, made in one go. They
// work on your notes: an evening check-in that asks when you've written little, a review of each day's note
// overnight, your day each morning, picks from what you wrote, a city brief and a tutor. Server only.
import { listJobs, clearJobsCache } from '#/server/jobs.server'
import { runBin } from '#/server/bin.server'
import { aiStatus } from '#/server/claude-login.server'
import { queueFirstRuns } from '#/server/first-runs.server'
import { makeFromIdea, makeJob } from '#/server/new-job.server'
import { notesHistory, settleNotesHistory } from '#/server/welcome.server'

export type StarterPart = 'checkin' | 'review' | 'recaps' | 'morning' | 'picks' | 'brief' | 'tutor'
const TEMPLATES: Record<StarterPart, string[]> = {
  checkin: ['check-in'], review: ['daily-review'], recaps: ['weekly-recap', 'monthly-recap'],
  morning: ['morning'], picks: ['picks', 'picks-topics'], brief: ['brief'], tutor: ['study'],
}
const RECAPS = [
  { template: 'weekly-recap', label: 'Weekly recap', icon: '🗓', schedule: ['Sun 22:00'] },
  { template: 'monthly-recap', label: 'Monthly recap', icon: '📅', schedule: ['1st 08:00'] },
]
/** The order they're shown and made in. */
const PARTS: StarterPart[] = ['checkin', 'review', 'recaps', 'morning', 'picks', 'brief', 'tutor']

export type Starter = {
  /** The parts there's no job for yet. */
  missing: StarterPart[]
  /** Making them turns the notes' history on (settleNotesHistory): said on the page. */
  startsHistory: boolean
}
export type StartSpec = { parts: StarterPart[]; city: string; topic: string }
/** now: run it at once, so there's something to read. The others wait for their time: they have nothing
 *  to work on until you've written. */
export type Started = { part: StarterPart; name: string; label: string; now: boolean }

async function haveTemplates() {
  clearJobsCache()
  return new Set((await listJobs()).jobs.map((j) => j.template))
}

async function missingParts() {
  const have = await haveTemplates()
  return PARTS.filter((p) => TEMPLATES[p].some((t) => !have.has(t)))
}

export async function starter(): Promise<Starter> {
  const [missing, history] = await Promise.all([missingParts(), notesHistory()])
  return { missing, startsHistory: history.choice === null && history.remotes.length === 0 }
}

/** Makes the chosen parts that aren't there yet, so trying again after a failure makes no second copy. */
export async function startDay(s: StartSpec): Promise<Started[]> {
  const missing = await missingParts()
  const parts = PARTS.filter((p) => s.parts.includes(p) && missing.includes(p))
  const city = s.city.trim()
  const topic = s.topic.trim().replace(/\s+/g, ' ').slice(0, 60)
  if (parts.includes('brief') && !city) throw new Error('Your city?')
  if (parts.includes('tutor') && !topic) throw new Error('What are you learning?')
  await settleNotesHistory()

  const made: Started[] = []
  // The tutor first: its topic is the one thing that can be refused (bin/study-add).
  if (parts.includes('tutor')) {
    const out = await runBin('study-add', [`🎓 ${topic}`, `Learn ${topic}. About 5 minutes a day.`], 60_000)
    const name = /^added (study-[a-z0-9-]+):/m.exec(out)?.[1]
    if (!name) throw new Error('The tutor wasn’t made')
    clearJobsCache()
    void import('#/server/agents.server').then((m) => m.syncAgentAuthors()).catch(() => {})
    made.push({ part: 'tutor', name, label: `🎓 ${topic}`, now: true })
  }
  if (parts.includes('brief')) {
    const { name } = await makeFromIdea('morning-brief', city)
    made.push({ part: 'brief', name, label: `📰 ${city}`, now: true })
  }
  if (parts.includes('checkin')) {
    const { name } = await makeJob({ template: 'check-in', label: 'Check-in', icon: '🌙', schedule: ['21:00'], instructions: '' })
    made.push({ part: 'checkin', name, label: '🌙 Check-in', now: false })
  }
  if (parts.includes('review')) {
    const { name } = await makeJob({ template: 'daily-review', label: 'Daily review', icon: '🗒', schedule: ['02:00'], instructions: '' })
    made.push({ part: 'review', name, label: '🗒 Daily review', now: false })
  }
  if (parts.includes('recaps')) {
    const have = await haveTemplates()
    for (const r of RECAPS.filter((x) => !have.has(x.template))) {
      const { name } = await makeJob({ ...r, instructions: '' })
      made.push({ part: 'recaps', name, label: `${r.icon} ${r.label}`, now: false })
    }
  }
  if (parts.includes('morning')) {
    // widen: the page says it works from your calendar.
    const { name } = await makeJob({ template: 'morning', label: 'Morning', icon: '☀️', schedule: ['07:00'], instructions: '', widen: true })
    made.push({ part: 'morning', name, label: '☀️ Morning', now: false })
  }
  if (parts.includes('picks')) {
    // Two jobs: Picks topics reads the notes without the web, Picks has the web and gets only its topics.
    // Making Picks makes both (bin/job-new); a Picks from before that gets the other half.
    const old = (await haveTemplates()).has('picks')
    const { name } = old
      ? await makeJob({ template: 'picks-topics', label: 'Picks topics', icon: '🧭', schedule: ['05:30'], instructions: '' })
      : await makeJob({ template: 'picks', label: 'Picks', icon: '📚', schedule: ['06:00'], instructions: '' })
    made.push({ part: 'picks', name, label: old ? '🧭 Picks topics' : '📚 Picks', now: false })
  }
  // Not signed in yet: they start when it is (the page starts them itself otherwise).
  if (!(await aiStatus()).loggedIn) queueFirstRuns(made.filter((m) => m.now).map((m) => m.name))
  return made
}
