// Settings → Stats: how much this Nocha holds and the disk space it takes. Counted when the section is opened.
import { useEffect, useState } from 'react'
import { Group, Row } from '#/components/settings/parts'
import { getStats } from '#/functions/stats'
import type { Stats as Counted } from '#/functions/stats'
import { sizeText } from '#/lib/bytes'

const num = (n: number) => n.toLocaleString('en')
const files = (n: number) => `${num(n)} ${n === 1 ? 'file' : 'files'}`

function Stat({ label, hint, value }: { label: string; hint?: string; value: string }) {
  return (
    <Row label={label} hint={hint}>
      <span className="shrink-0 tabular-nums">{value}</span>
    </Row>
  )
}

export function Stats() {
  const [data, setData] = useState<Counted | { error: string } | null>(null)
  useEffect(() => {
    getStats().then(setData, (e) => setData({ error: e instanceof Error ? e.message : String(e) }))
  }, [])
  if (!data) return <p className="text-sm text-muted-foreground">Counting…</p>
  if ('error' in data) return <p className="text-sm text-destructive">Couldn’t count: {data.error}</p>
  const { notes, posts } = data
  const notesTotal = notes.bytes + notes.attachments.bytes + notes.trash.bytes + notes.hidden.bytes
  const dataTotal = data.data.reduce((n, p) => n + p.bytes, 0)
  return (
    <>
      <Group title="Notes">
        <Stat label="Notes" value={num(notes.count)} />
        <Stat label="Folders" value={num(notes.folders)} />
        <Stat label="Tags" value={num(notes.tags)} />
        <Stat label="To-dos" hint={`${num(notes.todos.done)} done`} value={`${num(notes.todos.open)} open`} />
      </Group>
      <Group title="Channels">
        <Stat label="Channels" value={num(posts.channels)} />
        <Stat label="Posts" value={num(posts.posts)} />
        <Stat label="Replies" value={num(posts.replies)} />
      </Group>
      <Group title={`Notes folder: ${sizeText(notesTotal)}`}>
        <Stat label="Notes" value={sizeText(notes.bytes)} />
        <Stat label="Pictures and files" hint={files(notes.attachments.files)} value={sizeText(notes.attachments.bytes)} />
        <Stat label="Trash" hint={files(notes.trash.files)} value={sizeText(notes.trash.bytes)} />
        {notes.hidden.files > 0 && <Stat label="Hidden files" hint="Git, Obsidian and other apps’ own" value={sizeText(notes.hidden.bytes)} />}
      </Group>
      <Group title={`Nocha’s data: ${sizeText(dataTotal)}`} note="File sizes added up. The disk can use a little more.">
        {data.data.map((p) => (
          <Stat key={p.name} label={p.name} hint={p.hint} value={sizeText(p.bytes)} />
        ))}
      </Group>
    </>
  )
}
