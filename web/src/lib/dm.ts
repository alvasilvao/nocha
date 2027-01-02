// Direct messages with agents (Home's DM agents section, under Channels): a channel per
// agent, each message of mine a post answered in its thread by that agent, in the notes vault with
// its rules: dm-<agent id>, the default agent's (Nocha's) too. Their label and icon are the agent's
// (agents.server.ts syncAgentAuthors makes the channels and writes them as bot_label and bot_icon).

/** A DM's channel: this, then the agent's id ('dm-tutor'). No job may be named so (bin/job-new). */
export const DM_PREFIX = 'dm-'

/** The default agent's icon: the app draws Nocha's own in its place (components/AgentIcon.tsx); a notification or a note has this. */
export const NOCHA_ICON = '🟧'

/** The default agent as lib/agents.py has it with no agents/nocha/agent.toml. */
export const DEFAULT_AGENT = { id: 'nocha', label: 'nocha', icon: NOCHA_ICON } as const

/** A DM's channel id. */
export type DmId = `dm-${string}`

/** The DM channel with an agent. */
export const dmChannelOf = (agent: string): DmId => `${DM_PREFIX}${agent}`

/** The DM with the default agent. */
export const DM_CHANNEL = dmChannelOf(DEFAULT_AGENT.id)
/** What that channel was called before agents had DMs: old links and folder tags still say it. */
export const OLD_DM_CHANNEL = 'claude'

/**
 * Whether it's in one place of the side panel only, so it moves into a section of mine: a channel. A DM, a
 * folder or a note is put there too, and stays where it was: DM agents always has every agent.
 */
export const inOnePlace = (i: { kind: string; ref: string }) => i.kind === 'channel' && agentOfDm(i.ref) === null

/** The agent a channel is a DM with, or null for a channel that isn't one. */
export function agentOfDm(channelId: string): string | null {
  if (!channelId.startsWith(DM_PREFIX)) return null
  const id = channelId.slice(DM_PREFIX.length)
  return /^[a-z0-9][a-z0-9-]*$/.test(id) ? id : null
}

export const isDm = (channelId: string): channelId is DmId => agentOfDm(channelId) !== null

/** Match the slug made by bin/agent. Agent names are also their @mentions. */
export function agentNameOf(name: string) {
  return name.normalize('NFKD').replace(/[^\p{ASCII}]/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
}

export function availableAgentName(name: string, ids: string[]) {
  const base = agentNameOf(name)
  const taken = new Set([DEFAULT_AGENT.id, 'assistant', ...ids])
  let candidate = base
  for (let n = 2; taken.has(candidate); n++) {
    const suffix = '-' + n
    candidate = base.slice(0, 40 - suffix.length) + suffix
  }
  return candidate
}
