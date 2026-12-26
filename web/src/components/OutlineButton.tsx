import { TableOfContents } from 'lucide-react'
import { useState } from 'react'
import type { NoteSession } from '#/components/NoteSession'
import { Button } from '#/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { outlineOf } from '#/lib/outline'
import type { Heading } from '#/lib/outline'
import { cn } from '#/lib/utils'

/** Fewer headings than this need no outline. */
const WORTH_IT = 3

/** A note's headings, in a card by the button; a tap goes to one. Not there on a note with only a few. */
export function OutlineButton({ s }: { s: NoteSession }) {
  // As the text is when it's opened: it may have been written in since the note was loaded.
  const [open, setOpen] = useState<Heading[] | null>(null)
  if (!open && outlineOf(s.note.body).length < WORTH_IT) return null
  return (
    <Popover open={!!open} onOpenChange={(on) => setOpen(on ? outlineOf(s.current()) : null)}>
      <PopoverTrigger asChild>
        <Button size="icon-sm" variant="ghost" title="Outline" aria-label="Outline">
          <TableOfContents />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Outline" className="max-h-[min(60dvh,28rem)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto p-1">
        {open?.map((h) => (
          <button
            key={h.line}
            type="button"
            onClick={() => {
              setOpen(null)
              s.editor.current?.showLine?.(h.line)
            }}
            className={cn('block w-full truncate rounded-md py-1.5 pr-2 text-left text-sm hover:bg-accent max-md:py-2.5', h.depth > 0 && 'text-muted-foreground')}
            style={{ paddingLeft: `${0.5 + Math.min(h.depth, 4) * 0.9}rem` }}
          >
            {h.text}
          </button>
        ))}
        {open?.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No headings any more.</p>}
      </PopoverContent>
    </Popover>
  )
}
