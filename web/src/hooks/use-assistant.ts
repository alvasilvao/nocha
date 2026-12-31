// Who a DM is with (lib/dm.ts): its agent's label and icon, for the words around it ("Ask Tutor…",
// "Tutor is answering…").
import { useLoaderData, useMatch } from '@tanstack/react-router'
import { agentOfDm, DEFAULT_AGENT, DM_CHANNEL } from '#/lib/dm'

type Who = { label: string; icon: string }

/** The DM with the default agent (Nocha): the + sheet's Ask, /ask, a voice question. */
export function useAssistant(): Who {
  return useDmWith(DM_CHANNEL) ?? DEFAULT_AGENT
}

/** Who the DM `channelId` is with, by the root loader's channels; null when it isn't a DM. */
export function useDmWith(channelId: string | undefined): Who | null {
  return useLoaderData({
    from: '__root__',
    select: (d) => (channelId ? (d?.channels?.find((c) => c.id === channelId)?.dm ?? null) : null),
  })
}

/** Who the channel page open now is a DM with (a post's footer there), or the default agent. */
export function useOpenDm(): Who {
  const open = useMatch({ from: '/dms/$agent/{-$thread}', shouldThrow: false, select: (m) => m.loaderData?.channel.dm ?? null })
  const assistant = useAssistant()
  return open ?? assistant
}

/** A reply in an agent's own voice carries its DM id. Job posts and replies carry the job name. */
export function useAuthorDm(author: string | undefined) {
  return useLoaderData({
    from: '__root__',
    select: (d) => {
      if (!author || author === 'me') return null
      const id = agentOfDm(author) ? author : d?.jobDms?.[author]
      const dm = id && d?.channels?.find((c) => c.id === id)?.dm
      return dm ? { id, label: dm.label } : null
    },
  })
}
