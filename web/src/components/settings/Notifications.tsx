// Settings → Notifications, after the devices (components/PushSettings.tsx): timed to-dos, quiet hours, silenced channels.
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

/** How long before a timed to-do starts it notifies (server/todo-alerts.server.ts); a to-do's own 🔔 wins. */
export function TodoReminders({ settings, change }: SettingsProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1 text-sm font-medium">
        Timed to-dos notify
        <Select
          label="Timed to-dos notify"
          className="border"
          value={settings.todoRemind}
          onChange={(v) => change({ todoRemind: v })}
          options={TODO_REMIND_CHOICES.map((c) => ({
            value: c,
            label: c === 'off' ? 'Never' : c === '0' ? 'When they start' : `${remindLabel(Number(c))} before`,
          }))}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        For to-dos with a time (📅 day and time). Each to-do can have its own in its editor. All-day to-dos don’t notify; quiet hours
        don’t hold these back.
      </p>
    </div>
  )
}

/** No pushes for new posts between two times (server/push.server.ts); #alerts and reminders still come. */
export function QuietHours({ settings, change }: SettingsProps) {
  const on = !!(settings.quietFrom && settings.quietTo)
  // Every half hour, and the time set when it's off that grid.
  const times = (now: string) => {
    const all = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
    return (all.includes(now) ? all : [...all, now].sort()).map((t) => ({ value: t, label: t }))
  }
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 accent-(--primary)"
          checked={on}
          onChange={(e) => change(e.target.checked ? { quietFrom: '22:00', quietTo: '07:00' } : { quietFrom: '', quietTo: '' })}
        />
        Quiet hours
      </label>
      {on && (
        <div className="flex items-center gap-2 pl-6 text-sm">
          From
          <Select label="Quiet from" className="border" value={settings.quietFrom} onChange={(v) => change({ quietFrom: v })} options={times(settings.quietFrom)} />
          to
          <Select label="Quiet until" className="border" value={settings.quietTo} onChange={(v) => change({ quietTo: v })} options={times(settings.quietTo)} />
        </div>
      )}
      <p className="pl-6 text-xs text-muted-foreground">
        New posts wait, unread, until morning. #alerts, reminders and timed to-dos still come through. In Nocha computer’s time.
      </p>
    </div>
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
    <div className="space-y-1">
      <div className="text-sm font-medium">Channels that don’t notify</div>
      {silenced.length === 0 ? (
        <p className="text-sm text-muted-foreground">None: every channel sends notifications.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {silenced.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="shrink-0" aria-hidden>
                {c.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate">{c.name}</div>
                <div className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                  {c.muted ? <VolumeX className="size-3" /> : <BellOff className="size-3" />}
                  {c.muted ? (c.push ? 'Muted' : 'Muted, notifications off') : 'Notifications off'}
                </div>
              </div>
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
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
