// The models chosen for agents and jobs that don't work with the AI in use (bin/ai-models), for Settings → AI:
// which, what to use instead, and setting what's approved. Server only.
import { editAgent, editJob } from '#/server/agents.server'
import { DRAFT_TIMEOUT, runBin } from '#/server/bin.server'
import { aiState, chooseEngine } from '#/server/claude-login.server'
import { CLAUDE_MODELS } from '#/lib/claude-models'

export type ModelRow = {
  /** "agent:<id>", "job:<name>" or "default". */
  key: string
  kind: 'agent' | 'job' | 'default'
  id: string
  label: string
  icon: string
  /** The model it had. */
  was: string
  /** switched: chosen for another provider, it runs on the default meanwhile. gone: no longer offered. */
  why: 'switched' | 'gone'
  /** Whose models to pick from. */
  provider: string
  /** Whether the default will do instead. */
  default: boolean
}
export type ModelPick = { key: string; model: string }

async function offered() {
  const { choice, pi } = await aiState()
  return choice && { models: JSON.stringify({ claude: CLAUDE_MODELS, ...pi.models }), prices: JSON.stringify(pi.prices ?? {}) }
}

export async function modelReview(): Promise<ModelRow[]> {
  const o = await offered()
  return o ? (JSON.parse(await runBin('ai-models', ['review', '--offered', o.models], 30_000)) as ModelRow[]) : []
}

export async function modelSuggestions(): Promise<Record<string, string>> {
  const o = await offered()
  return o ? (JSON.parse(await runBin('ai-models', ['suggest', '--offered', o.models, '--prices', o.prices], DRAFT_TIMEOUT)) as Record<string, string>) : {}
}

/** Sets the approved ones; model '': the default, not asked again while on this provider. */
export async function setModels(picks: ModelPick[]) {
  const rows = new Map((await modelReview()).map((r) => [r.key, r]))
  for (const { key, model } of picks) {
    const row = rows.get(key)
    if (!row || (!model && !row.default)) continue // answered meanwhile (another tab)
    if (row.kind === 'default') await chooseEngine({ engine: 'pi', model })
    else if (row.kind === 'agent') await editAgent(row.id, { model })
    else await editJob(row.id, { model })
    if (!model) await runBin('ai-models', ['keep', key], 30_000)
  }
  return modelReview()
}
