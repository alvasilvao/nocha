// Settings → Notifications, after the devices (components/PushSettings.tsx): timed to-dos, quiet hours, silenced channels.
import { AgentIcon } from '#/components/AgentIcon'
import { Group, Row, SwitchRow } from '#/components/settings/parts'
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { BellOff, VolumeX } from 'lucide-react'
import type { SettingsProps } from '#/components/settings/props'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { setChannelFlag } from '#/functions/channels'
import type { ChannelSummary } from '#/functions/channels'
import { failed } from '#/lib/notice'
import { TODO_REMIND_CHOICES } from '#/lib/settings'
import { remindLabel } from '#/lib/todo-fields'

/** When Nocha notifies. Timed to-dos: how long before one starts (server/todo-alerts.server.ts); a to-do's own 🔔 wins.
 * Quiet hours: no pushes for new posts between two times (server/push.server.ts); ~alerts and reminders still come. */
export function WhenToNotify({ settings, change }: SettingsProps) {
  const quiet = !!(settings.quietFrom && settings.quietTo)
  // Every half hour, and the time set when it's off that grid.
  const times = (now: string) => {
    const all = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
    return (all.includes(now) ? all : [...all, now].sort()).map((t) => ({ value: t, label: t }))
  }
  return (
    <Group title="When to notify">
      <Row
        label="Timed to-dos"
        hint="To-dos with a day and time (📅). Each can have its own in its editor. All-day ones don’t notify; quiet hours don’t hold these back."
      >
        <Select
          label="Timed to-dos notify"
          className="shrink-0 border"
          value={settings.todoRemind}
          onChange={(v) => change({ todoRemind: v })}
          options={TODO_REMIND_CHOICES.map((c) => ({
            value: c,
            label: c === 'off' ? 'Never' : c === '0' ? 'When they start' : `${remindLabel(Number(c))} before`,
          }))}
        />
      </Row>
      <SwitchRow
        label="Quiet hours"
        hint="New posts wait, unread, until morning. ~alerts, reminders and timed to-dos still come through."
        checked={quiet}
        onChange={(on) => change(on ? { quietFrom: '22:00', quietTo: '07:00' } : { quietFrom: '', quietTo: '' })}
      />
      {quiet && (
        <Row label="Quiet from" hint="In your time zone (Settings → Profile)">
          <Select label="Quiet from" className="border" value={settings.quietFrom} onChange={(v) => change({ quietFrom: v })} options={times(settings.quietFrom)} />
          to
          <Select label="Quiet until" className="border" value={settings.quietTo} onChange={(v) => change({ quietTo: v })} options={times(settings.quietTo)} />
        </Row>
      )}
    </Group>
  )
}

const rootApi = getRouteApi('__root__')

/** Every channel that doesn't notify (muted, or 🔔 off), to turn back on from one place. */
export function SilencedChannels() {
  const router = useRouter()
  const channels = rootApi.useLoaderData({ select: (d) => d.channels }) as ChannelSummary[]
  const silenced = channels.filter((c) => c.muted || !c.push)
  const flag = async (c: ChannelSummary, f: 'muted' | 'push', on: boolean) => {
    try {
      await setChannelFlag({ data: { channelId: c.id, flag: f, on } })
    } catch (e) {
      failed(e, "Couldn't update the channel")
      return
    }
    router.invalidate()
  }
  return (
    <Group title="Channels that don’t notify" list>
      {silenced.length === 0 && (
        <li>
          <Row label={<span className="font-normal text-muted-foreground">None: every channel sends notifications.</span>} />
        </li>
      )}
      {silenced.map((c) => (
        <li key={c.id}>
          <Row
            before={
              <span className="shrink-0" aria-hidden>
                <AgentIcon icon={c.icon} />
              </span>
            }
            label={c.name}
            hint={
              <span className="flex items-center gap-1">
                {c.muted ? <VolumeX className="size-3" /> : <BellOff className="size-3" />}
                {c.muted ? (c.push ? 'Muted' : 'Muted, notifications off') : 'Notifications off'}
              </span>
            }
          >
            {c.muted && (
              <Button variant="ghost" size="sm" onClick={() => flag(c, 'muted', false)}>
                Unmute
              </Button>
            )}
            {!c.push && (
              <Button variant="ghost" size="sm" onClick={() => flag(c, 'push', true)}>
                Turn on
              </Button>
            )}
          </Row>
        </li>
      ))}
    </Group>
  )
}
