// Direct messages with agents (Home's Direct messages section, under Channels): a channel per
// agent, each message of mine a post answered in its thread by that agent, in the notes vault with
// its rules. The default agent's (Assistant's) is the channel that was #claude (its id, history and
// vault folder kept); another agent's is dm-<agent id>. Their label and icon are the agent's
// (agents.server.ts syncAgentAuthors makes the channels and writes them as bot_label and bot_icon).

/** The channel that's the DM with the default agent. */
export const DM_CHANNEL = 'claude'
/** Another agent's DM: this, then the agent's id ('dm-tutor'). No job may be named so (bin/job-new). */
export const DM_PREFIX = 'dm-'

/** The default agent as lib/jobs.py has it with no agents/assistant/agent.toml. */
export const DEFAULT_AGENT = { id: 'assistant', label: 'Assistant', icon: '🤖' } as const

/** The DM channel with an agent. */
export const dmChannelOf = (agent: string) => (agent === DEFAULT_AGENT.id ? DM_CHANNEL : DM_PREFIX + agent)

/** The agent a channel is a DM with, or null for a channel that isn't one. */
export function agentOfDm(channelId: string): string | null {
  if (channelId === DM_CHANNEL) return DEFAULT_AGENT.id
  if (!channelId.startsWith(DM_PREFIX)) return null
  const id = channelId.slice(DM_PREFIX.length)
  return /^[a-z0-9][a-z0-9-]*$/.test(id) ? id : null
}
