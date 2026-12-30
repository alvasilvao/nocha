// Settings → Notes: where the daily notes are and what they're called, as Nocha found them (lib/nocha_home.py daily_setup),
// before it writes any; and choosing it (server/notes-place.server.ts chooseDaily), which restarts Nocha.
import { useLoaderData } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { reloadWhenBack } from '#/components/NotesPicker'
import { Body, Row } from '#/components/settings/parts'
import { Button } from '#/components/ui/button'
import { Select } from '#/components/ui/select'
import { chooseDailyNotes } from '#/functions/notes-place'
import { formatDate } from '#/lib/daily-name'

const FOUND = {
  toml: 'Set in Nocha',
  obsidian: 'As your Obsidian has them',
  periodic: 'As your Obsidian has them, in Periodic Notes',
  notes: 'Found by looking at your notes',
  default: 'None found yet: new ones go here',
}

const FORMATS = ['YYYY-MM-DD', 'YYYY/YYYY-MM-DD', 'YYYY/MM/YYYY-MM-DD', 'YYYY/MM-MMMM/YYYY-MM-DD', 'YYYY-MM-DD dddd', 'DD-MM-YYYY', 'MM-DD-YYYY', 'YYYY_MM_DD', 'YYYY.MM.DD', 'YYYYMMDD']
const OTHER = 'other'

export function DailyNotesPlace() {
  // ??: an offline copy from before these were sent.
  const folder = useLoaderData({ from: '__root__', select: (d) => d.dailyFolder ?? 'Daily' })
  const naming = useLoaderData({ from: '__root__', select: (d) => d.dailyNaming })
  const [open, setOpen] = useState(false)
  if (!naming) return null
  const { format, refused, from } = naming
  return (
    <>
      <Row
        label={<code className="font-normal">{noteAt(folder, format)}</code>}
        hint={
          refused ? (
            <>
              Your Obsidian names them <code>{refused}</code>, which Nocha can’t use: it names new ones as here
            </>
          ) : (
            FOUND[from]
          )
        }
      >
        {!open && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            Change
          </Button>
        )}
      </Row>
      {open && <Choose folder={folder} format={format} onCancel={() => setOpen(false)} />}
    </>
  )
}

/** Today's note there. */
const noteAt = (folder: string, format: string) => [folder.trim().replace(/^\/+|\/+$/g, ''), formatDate(new Date(), format.trim())].filter(Boolean).join('/')

function Choose({ folder: was, format: wasFormat, onCancel }: { folder: string; format: string; onCancel: () => void }) {
  const [folder, setFolder] = useState(was)
  const [format, setFormat] = useState(wasFormat)
  const [other, setOther] = useState(!FORMATS.includes(wasFormat))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const { restarting } = await chooseDailyNotes({ data: { folder, format } })
      if (restarting) await reloadWhenBack()
      else onCancel()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <>
      <Row label="Folder" hint="Empty: the top of your notes">
        <input className="field h-9 w-56 min-w-0 px-3" aria-label="Folder" value={folder} disabled={busy} onChange={(e) => setFolder(e.target.value)} />
      </Row>
      <Row label="Name" hint={other && 'As in Obsidian’s Date format'}>
        <div className="flex min-w-0 flex-col items-end gap-2">
          <Select
            label="Name"
            value={other ? OTHER : format}
            disabled={busy}
            className="border"
            onChange={(v) => {
              setOther(v === OTHER)
              if (v !== OTHER) setFormat(v)
            }}
            options={[...FORMATS.map((f) => ({ value: f, label: formatDate(new Date(), f) })), { value: OTHER, label: 'Another…' }]}
          />
          {other && <input className="field h-9 w-56 min-w-0 px-3" aria-label="Date format" value={format} disabled={busy} onChange={(e) => setFormat(e.target.value)} />}
        </div>
      </Row>
      <Body>
        <p className="text-xs text-muted-foreground">
          Today’s would be <code>{noteAt(folder, format)}</code>. Nocha restarts with it. The notes you have stay where they are.
        </p>
        {error && <p className="text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" disabled={busy || !format.trim()} onClick={() => void save()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : 'Save'}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </Body>
    </>
  )
}
