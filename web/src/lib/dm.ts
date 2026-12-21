// Direct messages with agents (Home's Direct messages section, under Channels). For now one: the DM
// with the default agent, Assistant, which is the channel that was #claude (its id, its history and
// its vault folder kept). Its label and icon are the default agent's (agents.server.ts
// syncAgentAuthors writes them as the channel's bot_label and bot_icon).

/** The channel that's the DM with the default agent. */
export const DM_CHANNEL = 'claude'

/** The default agent as lib/jobs.py has it with no agents/assistant/agent.toml. */
export const DEFAULT_AGENT = { id: 'assistant', label: 'Assistant', icon: '🤖' } as const
