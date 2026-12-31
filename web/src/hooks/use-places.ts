// The channels a ~name and the folders a /path can mean (lib/place-links.ts), from what the root layout loaded; and opening one.
import { useLoaderData } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { useMemo } from 'react'
import { channelLink } from '#/lib/channel-link'
import { agentOfDm } from '#/lib/dm'
import { projectLink } from '#/lib/projects'
import { noteSlug } from '#/lib/note-links'
import { folderName, placeFinder } from '#/lib/place-links'
import type { FindPlace, Place } from '#/lib/place-links'

/** `names`: what each is called in a text (`written` puts a channel's ~; a folder has its /), channels first; a folder that's a channel only as that. */
export type PlacesHere = { find: FindPlace; names: { name: string; folder?: string; project?: string; projectFolder?: boolean; channel: boolean }[] }

export function usePlaces(): PlacesHere {
  // One string: the channels' list is a new one after every load, and the editor draws again when this changes.
  const joined = useLoaderData({ from: '__root__', select: (d) => (d?.channels ?? []).map((c) => c.name).join('\n') })
  const projects = useLoaderData({ from: '__root__', select: (d) => d?.projects })
  const folders = useLoaderData({ from: '__root__', select: (d) => d?.notesTree?.folders })
  const marked = useLoaderData({ from: '__root__', select: (d) => d?.notesTree?.channels })
  return useMemo(() => {
    const channels = joined.split('\n').filter((c) => c && agentOfDm(c) === null)
    const folderOf = new Map((marked ?? []).map((m) => [m.name, m.folder]))
    const projectFolders = new Set(projects?.map((p) => p.folder))
    const isChannel = new Set((marked ?? []).map((m) => m.folder))
    return {
      find: placeFinder({ projects, channels, folders: folders ?? [], marked: marked ?? [] }),
      names: [
        ...(projects ?? []).filter((p) => !p.archived).map((p) => ({ name: '/:' + p.ref, project: p.name, channel: false })),
        ...channels.map((name) => ({ name, folder: folderOf.get(name), channel: true })),
        ...(folders ?? []).flatMap((folder) => {
          const name = isChannel.has(folder) ? null : folderName(folder)
          return name ? [{ name: '/' + name, folder, channel: false, projectFolder: projectFolders.has(folder) }] : []
        }),
      ],
    }
  }, [joined, folders, marked, projects])
}

/** Opens a channel, or a folder's page. */
export function openPlace(router: AnyRouter, p: Place) {
  if (p.project) void router.navigate(projectLink(p.project))
  else if (p.channel) void router.navigate({ ...channelLink(p.channel), search: {} })
  else void router.navigate({ to: '/folders/$', params: { _splat: noteSlug(p.folder!) }, search: {} })
}
