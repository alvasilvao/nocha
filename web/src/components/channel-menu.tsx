// A channel's or a DM's menu: its row's in the side panel (ChannelList.tsx), and on Search.
import { useRouter } from '@tanstack/react-router'
import { ArrowUpToLine, Bell, BellOff, CheckCheck, CircleDot, Star, StarOff, Trash2, Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { AgentIcon } from '#/components/AgentIcon'
import { removeGettingStarted } from '#/components/GettingStarted'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { sectionActions } from '#/components/SectionDialogs'
import { setChannelFlag } from '#/functions/channels'
import type { ChannelSummary } from '#/functions/channels'
import { putInSection } from '#/functions/sections'
import type { PanelSection } from '#/functions/sections'
import { orderChannels, setStarred } from '#/functions/sidebar'
import { useChannelWorkers } from '#/hooks/use-channel-workers'
import { failed, savedOffline } from '#/lib/notice'
import { answersNow, enqueue, unreadNow, useOutbox } from '#/lib/outbox'

/** How it's named in words: ~italian, or for a DM the agent ("Nocha"). */
export const channelNamed = (c: ChannelSummary) => (c.dm ? c.dm.label : c.id === 'daily' ? 'Journal' : `~${c.name}`)

/** The channel as it'll be once what was marked read or unread offline is sent (lib/outbox.ts). */
export function useChannelNow(given: ChannelSummary): ChannelSummary {
  const queued = useOutbox()
  const unread = unreadNow(given.id, given.unread, queued)
  const answers = answersNow(given.id, given.answers ?? 0, queued)
  return unread === given.unread && answers === (given.answers ?? 0) ? given : { ...given, unread, answers }
}

/** `c`: as useChannelNow has it. `first`: there's no moving it to the top. `inSection`: its row is in that section of mine. */
export function useChannelMenu(c: ChannelSummary, { first, inSection }: { first?: boolean; inSection?: PanelSection }): MenuModel {
  const router = useRouter()
  const unread = c.unread > 0 || !!c.answers
  const journal = c.id === 'daily'
  const named = channelNamed(c)
  const workers = useChannelWorkers(c.id)
  const onAgents = (hash: string) => void router.navigate({ to: '/agents', hash })

  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action()
    } catch (e) {
      failed(e, "Couldn't update the channel")
      return
    }
    router.invalidate()
    if (done) toast(done)
  }
  // Through the outbox: offline, it's kept here and sent when Nocha is back.
  const mark = (read: boolean) =>
    void enqueue({ kind: 'channel-read', channelId: c.id, read }).then(
      (r) => r === 'queued' && savedOffline(read ? `${named} marked read on this device` : `${named} marked unread on this device`),
      (e) => failed(e, "Couldn't update the channel"),
    )
  const flag = (f: 'muted' | 'push', on: boolean, done: string) =>
    run(() => setChannelFlag({ data: { channelId: c.id, flag: f, on } }), done)

  const hasPosts = c.lastAt !== null
  const actions: MenuAction[] = [
    ...(unread
      ? [{ label: 'Mark read', icon: <CheckCheck />, onSelect: () => mark(true) }]
      : hasPosts
        ? [{ label: 'Mark unread', icon: <CircleDot />, onSelect: () => mark(false) }]
        : []),
    // A channel in a section of mine isn't in Starred, nor in Channels; a DM can be in both.
    ...(journal || (inSection && !c.dm) ? [] : [c.starred
      ? {
          label: 'Unstar',
          icon: <StarOff />,
          onSelect: () => run(() => setStarred({ data: { kind: 'channel', ref: c.id, on: false } })),
        }
      : {
          label: 'Star',
          icon: <Star />,
          hint: 'Shown on top, in Starred',
          onSelect: () => run(() => setStarred({ data: { kind: 'channel', ref: c.id, on: true } })),
        }]),
    ...(journal
      ? []
      : sectionActions({ kind: 'channel', ref: c.id }, c.dm ? c.dm.label : c.name, inSection, (s) =>
          void run(() => putInSection({ data: { id: s.id, item: { kind: 'channel', ref: c.id }, on: false } })),
        )),
    // In Channels (not Starred, which you drag): straight to the top of the list.
    ...(c.starred || first || inSection
      ? []
      : [{ label: 'Move to top', icon: <ArrowUpToLine />, onSelect: () => run(() => orderChannels({ data: [c.id] })) }]),
    {
      label: c.muted ? 'Unmute' : 'Mute',
      icon: c.muted ? <Volume2 /> : <VolumeX />,
      hint: c.muted ? undefined : 'Left out of Catch up',
      onSelect: () => flag('muted', !c.muted, c.muted ? `${named} unmuted` : `${named} muted: left out of Catch up`),
    },
    // Push notifications for this channel; a muted channel never sends them.
    ...(c.muted
      ? []
      : [
          {
            label: c.push ? 'Turn off notifications' : 'Turn on notifications',
            icon: c.push ? <BellOff /> : <Bell />,
            onSelect: () => flag('push', !c.push, c.push ? `${named}: no notifications` : `${named}: notifications on`),
          },
        ]),
    // Last, so the others keep their place.
    ...(workers?.agents ?? []).map((a) => ({
      label: a.label,
      icon: <span aria-hidden><AgentIcon icon={a.icon} /></span>,
      hint: 'Agent',
      group: 'Agents and jobs',
      onSelect: () => onAgents(`agent-${a.id}`),
    })),
    ...(workers?.jobs ?? []).map((j) => ({
      label: j.label,
      icon: <span aria-hidden>{j.icon}</span>,
      hint: 'Job',
      group: 'Agents and jobs',
      onSelect: () => onAgents(`job-${j.name}`),
    })),
    ...(c.gettingStarted
      ? [{ label: 'Remove Getting started', icon: <Trash2 />, destructive: true, onSelect: () => void removeGettingStarted(router, { name: c.name, folder: c.gettingStarted! }) }]
      : []),
  ]
  return {
    title: c.dm ? `${c.dm.icon} ${c.dm.label}` : journal ? 'Journal' : `~${c.name}`,
    subtitle: c.lastWhen ? `Last post: ${c.lastWhen}` : undefined,
    actions,
    remind: null,
  }
}
