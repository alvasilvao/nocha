// The example chosen on the Welcome page, kept on this device until there's a job: "Superpower your notes"
// (components/SetupList.tsx) then opens New job with it chosen.
import type { Pick } from '#/lib/welcome-examples'

const KEY = 'nocha-first-job'

/** New job's search for a pick (routes/new-job.tsx). */
export const pickSearch = (p: Pick | null) => ({
  what: undefined,
  idea: p && 'idea' in p ? p.idea : undefined,
  template: p && 'template' in p ? p.template : undefined,
})

export function keepPick(p: Pick) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    // no storage: New job opens with nothing chosen
  }
}

export function keptPick(): Pick | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null
    if (typeof p?.idea === 'string') return { idea: p.idea }
    if (typeof p?.template === 'string') return { template: p.template }
  } catch {
    // unreadable: as none
  }
  return null
}
