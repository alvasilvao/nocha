// A channel in words: '~football', 'Journal', or for a DM (lib/dm.ts) its agent's name, never '#dm-tutor'.
import { DEFAULT_AGENT, agentOfDm } from '#/lib/dm'

/** `label`: the agent's, when it's a DM's channel. A DM's name is its id. */
export function channelWords(name: string, label?: string | null) {
  const agent = agentOfDm(name)
  if (agent === null) return name === 'journal' ? 'Journal' : `~${name}`
  return label || (agent === DEFAULT_AGENT.id ? DEFAULT_AGENT.label : agent)
}

export const namedIn = (channels: { name: string; dm?: { label: string } | null }[] | undefined, name: string) =>
  channelWords(name, channels?.find((c) => c.name === name)?.dm?.label)
