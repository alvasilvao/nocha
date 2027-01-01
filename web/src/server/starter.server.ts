// Superpower your notes (components/StarterDay.tsx): the jobs a new Nocha is built around, made in one go. They
// work on your notes: an evening check-in that asks when you've written little, a review of each day's note
// overnight, your day each morning, picks from what you wrote, a city brief and a tutor. The jobs on your days are a
// Journal agent's, and the lessons a Tutor's, each with its soul; the rest are Nocha's. Server only.
import { listJobs, clearJobsCache } from '#/server/jobs.server'
import { runBin } from '#/server/bin.server'
import { aiStatus } from '#/server/claude-login.server'
import { queueFirstRuns } from '#/server/first-runs.server'
import { jobNeeds, makeFromIdea, makeJob } from '#/server/new-job.server'
import { listAgentInfo, moveJob, newAgent } from '#/server/agents.server'
import type { AgentFields } from '#/server/agents.server'
import { notesHistory, settleNotesHistory } from '#/server/welcome.server'

export type StarterPart = 'checkin' | 'review' | 'recaps' | 'morning' | 'picks' | 'city' | 'tutor'
const TEMPLATES: Record<StarterPart, string[]> = {
  checkin: ['check-in'], review: ['daily-review'], recaps: ['weekly-recap', 'monthly-recap'],
  morning: ['morning'], picks: ['picks', 'picks-topics'], city: ['city'], tutor: ['study'],
}
const RECAPS = [
  { template: 'weekly-recap', label: 'Weekly recap', icon: '🗓', schedule: ['Sun 22:00'] },
  { template: 'monthly-recap', label: 'Monthly recap', icon: '📅', schedule: ['1st 08:00'] },
]
/** The order they're shown and made in. */
const PARTS: StarterPart[] = ['checkin', 'review', 'recaps', 'morning', 'picks', 'city', 'tutor']

export type Starter = {
  /** The parts there's no job for yet. */
  missing: StarterPart[]
  /** Making them turns the notes' history on (settleNotesHistory): said on the page. */
  startsHistory: boolean
}
/** city: the City job's, and Morning's weather; '' for neither. */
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

/** The two agents that come with these jobs (the others are Nocha's). Journal sees all the notes, so no web. */
const AGENTS: Record<'journal' | 'tutor', AgentFields> = {
  journal: {
    label: 'Journal',
    icon: '📓',
    about: 'Looks after my daily notes',
    soul: `Who I am: the one who looks after your daily notes.
How I talk: calm and brief, and I keep your own words.
What I care about: what you said you would do. I ask about it once, and never nag. I never invent what you felt or did.`,
    limits: { web: false, agents: false, shell: false, calendar: true, read: ['job', 'notes'], write: ['job', 'notes:{daily}'], commands: ['note --day'] },
  },
  tutor: {
    label: 'Tutor',
    icon: '🎓',
    about: 'Teaches me a little every day',
    soul: `Who I am: a patient tutor who teaches in small steps.
How I talk: plain words, short, an example before the rule.
What I care about: that you try first, and that each lesson builds on the last. I say so when I am not sure.`,
    limits: { web: true, agents: false, shell: false, read: ['job', 'notes:Study'], write: ['job', 'notes:Study'], commands: [] },
  },
}

/** The agent for a job from `template`, made if it isn't there. One of yours by that name whose limits the job doesn't
 *  fit stays as it is: undefined then, and the job is the default agent's. */
async function agentFor(id: keyof typeof AGENTS, template: string) {
  if (!(await listAgentInfo()).agents.some((a) => a.id === id)) {
    const made = await newAgent(AGENTS[id])
    if (made.id !== id) return made.id
  }
  return (await jobNeeds(template, true, id)).beyond.length ? undefined : id
}

/** Makes the chosen parts that aren't there yet, so trying again after a failure makes no second copy. */
export async function startDay(s: StartSpec): Promise<Started[]> {
  const missing = await missingParts()
  const parts = PARTS.filter((p) => s.parts.includes(p) && missing.includes(p))
  const city = s.city.trim().replace(/\s+/g, ' ')
  const topic = s.topic.trim().replace(/\s+/g, ' ').slice(0, 60)
  if (parts.includes('city') && !city) throw new Error('Your city?')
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
    // Its own agent once it's made: a topic that's refused leaves no agent without a job.
    const tutor = await agentFor('tutor', 'study')
    if (tutor) await moveJob(name, tutor)
    clearJobsCache()
    made.push({ part: 'tutor', name, label: `🎓 ${topic}`, now: true })
  }
  if (parts.includes('city')) {
    const { name } = await makeFromIdea('city', city)
    made.push({ part: 'city', name, label: `🏙 City: ${city}`, now: true })
  }
  if (parts.includes('checkin')) {
    const { name } = await makeJob({ template: 'check-in', label: 'Check-in', icon: '🌙', schedule: ['21:00'], instructions: '', agent: await agentFor('journal', 'check-in') })
    made.push({ part: 'checkin', name, label: '🌙 Check-in', now: false })
  }
  if (parts.includes('review')) {
    const { name } = await makeJob({ template: 'daily-review', label: 'Daily review', icon: '🗒', schedule: ['02:00'], instructions: '', agent: await agentFor('journal', 'daily-review') })
    made.push({ part: 'review', name, label: '🗒 Daily review', now: false })
  }
  if (parts.includes('recaps')) {
    const have = await haveTemplates()
    for (const r of RECAPS.filter((x) => !have.has(x.template))) {
      const { name } = await makeJob({ ...r, instructions: '', agent: await agentFor('journal', r.template) })
      made.push({ part: 'recaps', name, label: `${r.icon} ${r.label}`, now: false })
    }
  }
  if (parts.includes('morning')) {
    // Its city is only for the weather (templates/morning/weather.py). widen: the page says it works from your calendar.
    const { name } = await makeJob({ template: 'morning', label: 'Morning', icon: '☀️', schedule: ['07:00'], instructions: city && `- City: ${city}`, agent: await agentFor('journal', 'morning'), widen: true })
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
