// A note's properties as fields, in a sheet: from the bottom on a phone, in the middle on a wider screen (as a to-do's:
// TodoEditor.tsx). lib/edit-properties.ts reads and writes them; NoteEditor puts them in the note.
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { DayButton } from '#/components/TodoEditor'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { Select } from '#/components/ui/select'
import { Switch } from '#/components/ui/switch'
import { badKey } from '#/lib/edit-properties'
import type { Field, Kind, Value } from '#/lib/edit-properties'

const KINDS: { value: Kind; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'list', label: 'List' },
  { value: 'date', label: 'Date' },
  { value: 'check', label: 'Checkbox' },
]
const EMPTY: Record<Kind, Value> = { text: '', list: [], date: '', check: false }
const box = 'min-w-0 rounded-md bg-transparent px-2 py-1 text-sm outline-none hover:bg-accent/50 focus:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:text-base'

type Row = Field & { id: number }

export function PropertiesSheet({ fields, onSave, onText, onClose }: { fields: Field[]; onSave: (fields: Field[]) => boolean; onText: () => void; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => fields.map((f, id) => ({ ...f, id })))
  const [wrong, setWrong] = useState<string | null>(null)
  const change = (id: number, to: Partial<Field>) => {
    setWrong(null)
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...to } : r)))
  }
  const save = () => {
    // A new row left empty is nothing.
    const now = rows.filter((r) => r.from !== null || r.key.trim() || r.value === true || (typeof r.value !== 'boolean' && r.value.length > 0)).map(({ id: _id, ...f }) => f)
    const bad = badKey(now)
    if (bad) return setWrong(bad)
    if (onSave(now)) onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent variant="sheet" showCloseButton={false} onOpenAutoFocus={(e) => e.preventDefault()} className="gap-0 p-4 md:max-w-lg">
        <DialogTitle className="text-base">Properties</DialogTitle>
        <DialogDescription className="sr-only">Change, add or take out this note’s properties</DialogDescription>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {rows.length > 0 && (
            <ul className="max-h-[55dvh] overflow-y-auto rounded-xl border px-1.5">
              {rows.map((r) => (
                <li key={r.id} className="flex min-h-12 items-center gap-1 border-b py-1.5 last:border-b-0">
                  <span className="flex w-28 shrink-0 flex-col items-start md:w-36">
                    {r.from === null ? (
                      <>
                        <input autoFocus value={r.key} onChange={(e) => change(r.id, { key: e.target.value })} placeholder="Name" aria-label="Name" autoCapitalize="off" className={`${box} w-full`} />
                        <Select label="Kind" value={r.kind} onChange={(k) => change(r.id, { kind: k as Kind, value: EMPTY[k as Kind] })} options={KINDS} muted />
                      </>
                    ) : (
                      <span className="max-w-full truncate px-2 text-sm text-muted-foreground" title={r.key}>
                        {r.key}
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center">
                    <Input row={r} onChange={(value) => change(r.id, { value })} />
                  </span>
                  <button
                    type="button"
                    onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))}
                    aria-label={`Take out ${r.key || 'it'}`}
                    className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button type="button" variant="ghost" size="sm" className="gap-1" onClick={() => setRows((all) => [...all, { id: Math.max(-1, ...all.map((r) => r.id)) + 1, from: null, key: '', kind: 'text', value: '' }])}>
            <Plus className="size-4" />
            Add property
          </Button>
          {wrong && (
            <p role="alert" className="text-xs text-destructive">
              {wrong}
            </p>
          )}
          <div className="flex items-center gap-2 border-t pt-3">
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={onText}>
              Edit as text
            </Button>
            <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Input({ row, onChange }: { row: Row; onChange: (v: Value) => void }) {
  const { kind, value } = row
  const label = row.key || 'Value'
  if (kind === 'raw') return <span className="line-clamp-2 px-2 font-mono text-xs break-all whitespace-pre-wrap text-muted-foreground" title="Edit as text changes it">{String(value).slice(row.key.length + 1).trim()}</span>
  if (kind === 'check') return <Switch checked={value === true} onCheckedChange={onChange} aria-label={label} className="ml-2" />
  if (kind === 'date') return <DayButton value={String(value)} onChange={onChange} />
  if (kind === 'list') return <Items label={label} items={value as string[]} onChange={onChange} />
  return <input value={String(value)} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder="Empty" className={`${box} w-full`} />
}

/** A list's items, each with its ×, and a box for the next: Enter or a comma adds it, Backspace in it empty takes the last out. */
function Items({ label, items, onChange }: { label: string; items: string[]; onChange: (v: string[]) => void }) {
  const [next, setNext] = useState('')
  const isTags = /^tags?$/i.test(label)
  const add = () => {
    const word = isTags ? next.trim().replace(/^#/, '').replace(/\s+/g, '-') : next.trim()
    setNext('')
    if (word && !items.includes(word)) onChange([...items, word])
  }
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1 px-1">
      {items.map((item, i) => (
        <span key={i} className="flex max-w-full items-center rounded-md bg-muted pl-2 text-sm">
          <span className="truncate">{item}</span>
          <button type="button" aria-label={`Take out ${item}`} onClick={() => onChange(items.filter((_, n) => n !== i))} className="grid size-7 shrink-0 cursor-pointer place-items-center text-muted-foreground hover:text-foreground">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={next}
        onChange={(e) => setNext(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          // Enter with nothing typed saves, as in the other fields.
          if ((e.key === 'Enter' && next.trim()) || (e.key === ',' && next.trim())) {
            e.preventDefault()
            add()
          } else if (e.key === 'Backspace' && !next && items.length) {
            e.preventDefault()
            onChange(items.slice(0, -1))
          }
        }}
        aria-label={`Add to ${label}`}
        placeholder="Add…"
        autoCapitalize={isTags ? 'off' : undefined}
        className={`${box} w-20 flex-1`}
      />
    </span>
  )
}
