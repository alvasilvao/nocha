// What differs between two versions of a note, to choose one of them (the box in NoteSession.tsx): first the lines
// only mine has, lost by taking the file's, then those only the file has, then those worded differently in each.
import { useMemo } from 'react'
import { DiffBits } from '#/components/DiffBits'
import { diffLines, isHeading, wordDiff } from '#/lib/note-diff'
import type { Bit } from '#/lib/note-diff'

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h4 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h4>
    <ul className="space-y-1.5">{children}</ul>
  </section>
)
const Line = ({ children }: { children: React.ReactNode }) => <li className="border-l-2 border-primary/40 pl-2.5 break-words whitespace-pre-wrap">{children}</li>
const Side = ({ name, bits }: { name: string; bits: Bit[] }) => (
  <p>
    <span className="text-xs text-muted-foreground">{name}: </span>
    <DiffBits bits={bits} />
  </p>
)

export function VersionDiff({ mine, file }: { mine: string; file: string }) {
  const { onlyMine, onlyFile, both } = useMemo(() => {
    const lines = diffLines(file, mine)
    const text = lines.filter((l) => !isHeading(l.now ?? l.was!))
    const all = text.length ? text : lines
    return {
      onlyMine: all.flatMap((l) => (l.was === undefined ? [l.now!] : [])),
      onlyFile: all.flatMap((l) => (l.now === undefined ? [l.was!] : [])),
      both: all.flatMap((l) => (l.was !== undefined && l.now !== undefined ? [wordDiff(l.was, l.now)] : [])),
    }
  }, [mine, file])
  if (!onlyMine.length && !onlyFile.length && !both.length) return <p>Only the order of the lines or the spacing differs.</p>
  return (
    <div className="max-h-[50dvh] space-y-3 overflow-auto rounded bg-muted/50 p-2 text-[13px]">
      {onlyMine.length > 0 ? (
        <Group title={`Only in yours (${onlyMine.length})`}>{onlyMine.map((t, i) => <Line key={i}>{t}</Line>)}</Group>
      ) : (
        <p>Every line of yours is in the file’s version too{both.length > 0 && ', some worded differently'}.</p>
      )}
      {onlyFile.length > 0 && <Group title={`Only in the file (${onlyFile.length})`}>{onlyFile.map((t, i) => <Line key={i}>{t}</Line>)}</Group>}
      {both.length > 0 && (
        <Group title={`Worded differently (${both.length})`}>
          {both.map((l, i) => (
            <Line key={i}>
              <Side name="Yours" bits={l.now} />
              <Side name="File" bits={l.was} />
            </Line>
          ))}
        </Group>
      )}
    </div>
  )
}
