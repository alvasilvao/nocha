// A channel's name in words, for places that have only its name ('football', 'dm-tutor').
import { useLoaderData } from '@tanstack/react-router'
import { namedIn } from '#/lib/channel-named'

/** How a channel is named in words, by the root loader's channels: '~football', or for a DM its agent ("Nocha"). */
export function useChannelNamed(): (name: string) => string {
  const channels = useLoaderData({ from: '__root__', select: (d) => d?.channels })
  return (name) => namedIn(channels, name)
}
