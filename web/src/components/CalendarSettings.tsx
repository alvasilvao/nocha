// Settings → Calendar: outside calendars by their iCal address, shown on /calendar read-only.
import { Body, Group } from '#/components/settings/parts'
import { useRouter } from '@tanstack/react-router'
import { Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog'
import { addOutsideCalendar, getCalendars, refreshOutsideCalendar, removeOutsideCalendar, renameOutsideCalendar } from '#/functions/outside-calendars'
import type { OutsideCalendar } from '#/functions/outside-calendars'
import { hm } from '#/lib/dates'
import { failed } from '#/lib/notice'

export function CalendarSettings() {
  const router = useRouter()
  const [list, setList] = useState<OutsideCalendar[] | null>(null)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<OutsideCalendar | null>(null)

  const load = () =>
    getCalendars()
      .then(setList)
      .catch((e: unknown) => failed(e, "Couldn't read your calendars"))
  useEffect(() => void load(), [])
  const after = async () => {
    await load()
    await router.invalidate()
  }
  const run = async (what: string, job: () => Promise<unknown>, orElse: string) => {
    setBusy(what)
    try {
      await job()
      await after()
    } catch (e) {
      failed(e, orElse)
    } finally {
      setBusy(null)
    }
  }
  const add = (e: React.FormEvent) => {
    e.preventDefault()
    void run(
      'add',
      async () => {
        const r = await addOutsideCalendar({ data: { url, name } })
        setUrl('')
        setName('')
        toast(`${r.name} added: ${r.upcoming} ${r.upcoming === 1 ? 'event' : 'events'} in the next 7 days`, { icon: '📅' })
      },
      "Couldn't add it",
    )
  }

  return (
    <>
      {!!list?.length && (
        <Group title="Your calendars" list>
          {list.map((c) => (
            <li key={c.id} className="flex items-center gap-2 p-3">
              <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
              <div className="min-w-0 flex-1">
                <input
                  className="field h-8 w-full px-2 text-sm font-medium"
                  aria-label="Name"
                  defaultValue={c.name}
                  maxLength={60}
                  onBlur={(e) => {
                    const n = e.target.value.trim()
                    if (!n) e.target.value = c.name
                    else if (n !== c.name) void run(c.id, () => renameOutsideCalendar({ data: { id: c.id, name: n } }), "Couldn't rename it")
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                />
                <p className={c.failed ? 'px-2 pt-0.5 text-xs text-destructive' : 'px-2 pt-0.5 text-xs text-muted-foreground'}>
                  {c.failed ? 'Couldn’t read it the last time. ' : ''}
                  {c.readAt
                    ? `Read ${new Date(c.readAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${hm(new Date(c.readAt))}`
                    : 'Not read yet'}
                  {` · ${c.host}`}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Read ${c.name} again`}
                title="Read again"
                disabled={busy === c.id}
                onClick={() => void run(c.id, () => refreshOutsideCalendar({ data: c.id }), "Couldn't read it")}
              >
                <RefreshCw className={busy === c.id ? 'animate-spin' : ''} />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.name}`} title="Remove" onClick={() => setRemoving(c)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </Group>
      )}

      <Group
        title={list?.length ? 'Add another calendar' : 'Add a calendar'}
        note="Read about every 15 minutes while you look at the calendar. The address stays on the computer Nocha runs on, and jobs don’t see your events."
      >
        <Body>
          <form onSubmit={add} className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>On a computer, open Google Calendar in the browser (the phone app doesn’t show the address).</li>
              <li>Point at your calendar in the list on the left, then ⋮ → Settings and sharing.</li>
              <li>Under Integrate calendar, copy the Secret address in iCal format.</li>
            </ol>
            <p className="text-sm text-muted-foreground">
              Not the public address: that one only works for a calendar anyone can see. Treat the secret one like a password, as whoever has it can read your
              calendar. If it gets out, reset it in Google on the same page, then add the new one here.
            </p>
            <input
              className="field h-9 w-full px-3 text-sm"
              // Anyone with the address can read the calendar: kept off the screen.
              type="password"
              autoComplete="off"
              aria-label="iCal address"
              placeholder="Paste the address"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              className="field h-9 w-full px-3 text-sm"
              aria-label="Name (optional)"
              placeholder="Name (optional)"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" size="sm" className="gap-1.5" disabled={!url.trim() || busy === 'add'}>
              {busy === 'add' && <Loader2 className="size-3.5 animate-spin" />}
              Add
            </Button>
          </form>
        </Body>
      </Group>

      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>Its events leave Nocha. The calendar itself isn’t changed; to show it again, paste its address again.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                const c = removing!
                setRemoving(null)
                void run(c.id, () => removeOutsideCalendar({ data: c.id }), "Couldn't remove it")
              }}
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
