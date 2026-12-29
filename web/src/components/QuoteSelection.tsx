// Select text in a post or a note, and a "Quote" button shows: above the selection with a mouse; on a
// phone, at the bottom of the screen, clear of the phone's own menu by the selection. Pressing it asks
// where the quote goes: today's note (the default), any other note (search), or just copied. The quote
// is the words with a link back to the very line they came from (lib/quote.ts): that line is marked
// with a block id first, if it's in a note (functions/notes.ts markQuoted). Mounted once (the root layout).
// What's quotable is marked with data-quote (lib/quote.ts quoteAttr): posts, note editors, the quote
// cards in them. In a note editor the words are taken from the markdown, so links stay links.
// On a phone a job's post isn't selectable (a long-press opens its menu): its menu's "Select text" is.
import { useLoaderData, useNavigate } from '@tanstack/react-router'
import { CalendarDays, Copy, Quote, Search } from 'lucide-react'
import { NoteSign } from '#/components/NoteSign'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { markQuoted, searchNotes } from '#/functions/notes'
import { editorViews } from '#/lib/note-editor'
import { noteSlug } from '#/lib/note-links'
import { quoteMarkdown, readQuoteAttr } from '#/lib/quote'
import type { QuoteSource } from '#/lib/quote'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, useOutboxEvents } from '#/lib/outbox'
import type { Op, Sent } from '#/lib/outbox'
import { channelLink } from '#/lib/channel-link'

/** Asks where the quote goes (the sheet QuoteSelection draws). */
export function askQuote(text: string, src: QuoteSource) {
  if (text.trim()) window.dispatchEvent(new CustomEvent<Picked>('nocha:quote', { detail: { text, src } }))
}

/** What's being quoted: the words, where from, and in a note editor the line they start on. */
type Picked = { text: string; src: QuoteSource; line?: number }

/** The source with the line the quote starts on, marked in its note (if it's from a note and is found). */
async function withRef(p: Picked): Promise<QuoteSource> {
  if (!p.src.note) return p.src
  try {
    const r = await markQuoted({ data: { id: p.src.note, text: p.text, line: p.line } })
    return r.ref ? { ...p.src, ref: r.ref } : p.src
  } catch {
    return p.src
  }
}

/** The quote's markdown, linking to its line. */
const quoteOf = async (p: Picked) => quoteMarkdown(p.text, await withRef(p))

/**
 * Copies the quote; says so. The line is marked on the server first, so the copy waits for it: as a
 * ClipboardItem holding a promise (Safari only lets the clipboard be written right in the tap).
 */
async function copyQuote(p: Picked) {
  const made = quoteOf(p)
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write)
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': made.then((t) => new Blob([t], { type: 'text/plain' })) })])
    else await navigator.clipboard.writeText(await made)
  } catch {
    try {
      await navigator.clipboard.writeText(await made)
    } catch {
      return void toast.error('Couldn’t copy the quote')
    }
  }
  toast('Quote copied: paste it in any note', { icon: '❝' })
}

const elementOf = (n: Node | null) => (n instanceof Element ? n : (n?.parentElement ?? null))

/** The selection, if it's all inside one quotable element: its words and source, and where it is. */
export function quotableSelection() {
  const sel = document.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
  const a = elementOf(sel.anchorNode)
  const box = a?.closest('[data-quote]')
  if (!box || box !== elementOf(sel.focusNode)?.closest('[data-quote]')) return null
  const src = readQuoteAttr(box)
  if (!src) return null
  let text = sel.toString()
  let line: number | undefined
  // In a note editor (not one of its quote cards): the markdown selected, links and all.
  const editor = a!.closest('.cm-editor')
  if (editor && !a!.closest('.cm-embed')) {
    const view = editorViews.get(editor)
    const r = view?.state.selection.main
    if (view && r && !r.empty) {
      text = view.state.sliceDoc(r.from, r.to)
      line = view.state.doc.lineAt(r.from).number - 1
    }
  }
  if (!text.trim()) return null
  return { text, src, line, rect: sel.getRangeAt(0).getBoundingClientRect() }
}

/** A quote Nocha took (now, or sent later from this device): where it went, to open. Refused: why. */
function useQuoteToasts() {
  const navigate = useNavigate()
  const dailyFolder = useLoaderData({ from: '__root__', select: (d) => d.dailyFolder ?? 'Daily' })
  const onSent = useCallback(
    ({ op, result }: Sent) => {
      if (op.kind !== 'quote') return
      const id = result.noteId
      const late = Date.now() - op.at > 5_000 ? ' (it waited on this device)' : ''
      toast(`Quote saved to ${op.title ? `“${op.title}”` : 'today’s note'}${late}`, {
        icon: '❝',
        action: id
          ? {
              label: 'Open',
              onClick: () =>
                id.startsWith(`${dailyFolder}/`) && !id.slice(dailyFolder.length + 1).includes('/')
                  ? navigate(channelLink('journal'))
                  : navigate({ to: '/notes/$', params: { _splat: noteSlug(id) }, search: {} }),
            }
          : undefined,
      })
    },
    [navigate, dailyFolder],
  )
  const onFailed = useCallback((op: Op, error: string) => {
    if (op.kind === 'quote') toast.error(`Couldn’t save the quote: ${error}`)
  }, [])
  useOutboxEvents(onSent, onFailed)
}

export function QuoteSelection() {
  useQuoteToasts()
  // Where the button is: by the selection (a mouse), or at the bottom of the screen (a finger).
  const [at, setAt] = useState<{ x: number; y: number } | 'bottom' | null>(null)
  const picked = useRef<Picked | null>(null)
  // A finger is on the button: on a phone the tap itself can clear the selection, so it stays up.
  const pressing = useRef(false)
  // The quote being placed (the sheet is open).
  const [asking, setAsking] = useState<Picked | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (pressing.current) return
      const q = quotableSelection()
      if (!q || (q.rect.width === 0 && q.rect.height === 0)) {
        picked.current = null
        return setAt(null)
      }
      picked.current = { text: q.text, src: q.src, line: q.line }
      if (matchMedia('(pointer: coarse)').matches) return setAt('bottom')
      const x = Math.min(Math.max(q.rect.left + q.rect.width / 2, 56), window.innerWidth - 56)
      setAt({ x, y: q.rect.top - 8 })
    }
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(check, 180)
    }
    const ask = (e: Event) => setAsking((e as CustomEvent<Picked>).detail)
    document.addEventListener('selectionchange', soon)
    window.addEventListener('scroll', soon, true)
    window.addEventListener('resize', soon)
    window.addEventListener('nocha:quote', ask)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', soon)
      window.removeEventListener('scroll', soon, true)
      window.removeEventListener('resize', soon)
      window.removeEventListener('nocha:quote', ask)
    }
  }, [])

  const press = () => {
    pressing.current = false
    const p = picked.current
    picked.current = null
    document.getSelection()?.removeAllRanges()
    setAt(null)
    if (p) setAsking(p)
  }

  return (
    <>
      {at && (
        <button
          type="button"
          // Pressing it mustn't clear the selection first (with a mouse; a phone may clear it anyway,
          // and the words were kept when it was made).
          onPointerDown={(e) => {
            e.preventDefault()
            if (e.pointerType !== 'mouse') pressing.current = true
          }}
          onMouseDown={(e) => e.preventDefault()}
          // A finger: on lifting it. iOS often turns the first tap after a selection into "deselect" and
          // sends no click. (Lifting a finger still counts as the gesture the clipboard needs.)
          onPointerUp={(e) => {
            if (e.pointerType !== 'mouse') press()
          }}
          onPointerCancel={() => {
            pressing.current = false
          }}
          onClick={() => {
            if (picked.current) press()
          }}
          className={
            'fixed z-50 flex items-center gap-1.5 rounded-full bg-foreground text-sm font-medium text-background shadow-lg ' +
            (at === 'bottom'
              ? 'bottom-[calc(env(safe-area-inset-bottom)+var(--tab-bar)+0.75rem)] left-1/2 -translate-x-1/2 px-5 py-2.5'
              : '-translate-x-1/2 -translate-y-full px-3 py-1.5')
          }
          style={at === 'bottom' ? undefined : { left: at.x, top: at.y }}
        >
          <Quote className="size-3.5" />
          Quote
        </button>
      )}
      <SaveQuote quote={asking} onClose={() => setAsking(null)} />
    </>
  )
}

type Hit = { id: string; title: string; folder: string }

/** Where the quote goes: today's note, another note, or the clipboard. */
function SaveQuote({ quote, onClose }: { quote: Picked | null; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [busy, setBusy] = useState(false)
  const todayRef = useRef<HTMLButtonElement>(null)
  // Typing: the card moves up, clear of the phone's keyboard.
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    if (!quote) {
      setQuery('')
      setHits([])
      setBusy(false)
      setTyping(false)
    }
  }, [quote])

  useEffect(() => {
    const q = query.trim()
    if (!q) return setHits([])
    let stale = false
    const t = setTimeout(async () => {
      try {
        const r = await searchNotes({ data: q })
        if (!stale) setHits(r.slice(0, 6).map(({ id, title, folder }) => ({ id, title, folder })))
      } catch {
        // Offline: no suggestions.
      }
    }, 150)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [query])

  if (!quote) return <Dialog open={false} />

  // Through the outbox (lib/outbox.ts): offline, it's kept on this device and saved once Nocha
  // is back. Saved (now or later) or refused, useQuoteToasts says so.
  const save = async (id?: string, title?: string) => {
    if (busy) return
    setBusy(true)
    const where = title ? `“${title}”` : 'today’s note'
    let r: 'sent' | 'queued'
    try {
      r = await enqueue({ kind: 'quote', text: quote.text, src: quote.src, line: quote.line, noteId: id, title })
    } catch (e) {
      setBusy(false)
      return failed(e, 'Couldn’t save the quote')
    }
    onClose()
    if (r === 'queued') savedOffline(`The quote for ${where} is kept`)
  }

  const row = 'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-50'

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        variant={typing ? 'top' : 'center'}
        className="gap-3 p-4"
        onOpenAutoFocus={(e) => {
          // The main choice, not the search box: on a phone that would open the keyboard.
          e.preventDefault()
          todayRef.current?.focus()
        }}
      >
        <DialogTitle className="pr-10">Save quote</DialogTitle>
        <DialogDescription className="line-clamp-3 border-l-2 pl-3 text-sm text-muted-foreground">
          {quote.text.trim()}
        </DialogDescription>
        <div className="grid gap-1">
          <button ref={todayRef} type="button" disabled={busy} onClick={() => save()} className={row + ' bg-muted/60 font-medium'}>
            <CalendarDays className="size-4 shrink-0" />
            Today’s note
          </button>
          <label className="mt-1 flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              // Once up it stays up: moving back on blur would move a result from under the tap.
              onFocus={() => setTyping(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits[0]) save(hits[0].id, hits[0].title)
              }}
              placeholder="Or another note…"
              className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
            />
          </label>
          {hits.map((h) => (
            <button key={h.id} type="button" disabled={busy} onClick={() => save(h.id, h.title)} className={row}>
              <NoteSign id={h.id} className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{h.title}</span>
              {h.folder && <span className="max-w-[40%] truncate text-xs text-muted-foreground">{h.folder}</span>}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              void copyQuote(quote)
              onClose()
            }}
            className={row + ' text-muted-foreground'}
          >
            <Copy className="size-4 shrink-0" />
            Just copy it
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
