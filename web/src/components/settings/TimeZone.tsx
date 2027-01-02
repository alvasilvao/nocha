// Settings → Profile: the time zone Nocha is in (server/time-zone.server.ts), and this device's, to take when I've moved.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { Group, Row } from '#/components/settings/parts'
import { Button } from '#/components/ui/button'
import { SearchSelect } from '#/components/ui/search-select'
import { chooseTimeZone } from '#/functions/settings'
import { failed } from '#/lib/notice'
import { named, zoneOptions } from '#/lib/time-zones'

const deviceZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone
/** One name for a zone that has two (Asia/Calcutta, Asia/Kolkata), where the browser knows. */
const oneName = (zone: string) => {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone
  } catch {
    return zone
  }
}

export function TimeZone({ zone: saved }: { zone: string }) {
  const router = useRouter()
  const [zone, setZone] = useState(saved)
  const [busy, setBusy] = useState(false)
  useEffect(() => setZone(saved), [saved])
  // After the first paint: the server, which draws the page first, doesn't know the device's.
  const [device, setDevice] = useState<string | null>(null)
  useEffect(() => setDevice(deviceZone()), [])
  const options = useMemo(() => zoneOptions(zone, device), [zone, device])

  const choose = async (z: string) => {
    setZone(z)
    setBusy(true)
    try {
      await chooseTimeZone({ data: z })
      await router.invalidate()
    } catch (e) {
      setZone(zone)
      failed(e, 'Couldn’t change the time zone')
    } finally {
      setBusy(false)
    }
  }
  const moved = device && oneName(device) !== oneName(zone)
  return (
    <Group title="Time zone" note="Jobs keep their times: one at 07:00 runs at 07:00 there, unless it has a time zone of its own (Agents, its Change times). The calendar, your daily note and to-do reminders follow too.">
      <Row label="Nocha is in">
        <SearchSelect label="Time zone" className="border" value={zone} disabled={busy} onChange={(z) => void choose(z)} options={options} />
      </Row>
      {moved && (
        <Row label={`This device is in ${named(device)}`}>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void choose(device)}>
            Use it
          </Button>
        </Row>
      )}
    </Group>
  )
}
