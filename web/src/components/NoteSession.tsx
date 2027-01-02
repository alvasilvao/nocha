// Editing a note: what the note page and a post edited in its channel share, so the two behave
// exactly alike. Autosave (0.7 s after typing stops, when leaving, when the page goes to the
// background), the draft kept in the browser (restored if the tab closed mid-edit), a save merged
// with any change made elsewhere since (lib/merge3.ts; both versions are shown to choose from only
// when both changed the same lines), the mic's Insert, and
// [[links]] that open their note (or create it). The keyboard doesn't pop up by itself on a touch
// screen: tap the text to edit it. Offline (or Nocha restarting), the text is kept on this device
// and says so ("Saved on this device"), and it's saved by itself once Nocha answers again.
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { dayNamed } from '#/lib/daily-name'
import { dayLabel, ymd } from '#/lib/dates'
import { quoteAttr } from '#/lib/quote'
import type { NoteEditorHandle } from '#/components/NoteEditor'
import { NoteLinkMenu } from '#/components/NoteLinkMenu'
import { NoteText } from '#/components/NoteText'
import { VersionDiff } from '#/components/VersionDiff'
import { Button } from '#/components/ui/button'
import { usePlaces } from '#/hooks/use-places'
import { useOpenLink, useOpenNote } from '#/hooks/use-open-note'
import { noteSlug } from '#/lib/note-links'
import { noteInUse, reportNoteConflict, saveNoteBody } from '#/functions/notes'
import { DEFAULT_SETTINGS } from '#/lib/settings'
import { mergeEdit } from '#/lib/tidy-todos'
import { useVoiceTarget } from '#/lib/voice-target'
import { isCoarsePointer } from '#/lib/viewport'
import { aside } from '#/lib/server-fetch'
import { isUnavailable } from '#/lib/errors'
import { onReachable } from '#/lib/offline'
import { mergeOrClash, type Clash } from '#/lib/merge3'
import { BUILD } from '#/lib/build'
import { trackVersion } from '#/lib/note-version'
import { pastedWords } from '#/lib/pasted'
import { keepLocal } from '#/lib/keep-local'
import { retryWhileOffline } from '#/lib/save-retry'
import { changeKey } from '#/lib/change-key'
import { draftKey, maySave, moveDraft, openSession, readDraft } from '#/lib/note-sessions'
import type { Draft, Session } from '#/lib/note-sessions'
import { device } from '#/lib/perf'
import { setStuck } from '#/lib/unsent-notes'

const root = getRouteApi('__root__')

type NoteDoc = { id: string; title: string; body: string; html?: string; hash: string; at: number; drawn?: Record<string, string> }
export type Status = 'saved' | 'unsaved' | 'saving' | 'offline' | 'error'
export const STATUS_TEXT: Record<Status, string> = {
  saved: 'Saved',
  unsaved: 'Editing…',
  saving: 'Saving…',
  offline: 'Saved on this device',
  error: 'Not saved',
}

const SAVE_AFTER_MS = 700
/** How often Nocha is told a daily note is in use, while it is. */
const IN_USE_MS = 20_000
/** A note with a day's name: maybe a daily one (Nocha knows which folder is theirs). */
const namedByDay = (id: string) => dayNamed(id) !== null

/** Logs a conflict found here, not by a save (server/note-conflicts.server.ts). Never in the way. */
const report = (id: string, where: 'draft' | 'typing', clash?: Clash) =>
  void reportNoteConflict({ data: { id, where, why: clash ? 'clash' : 'no-base', clash, dev: device(), build: BUILD } }).catch(() => {})

/** voice: the mic's Insert can go into this editor (lib/voice-target.ts); off for a post not being written in. */
export function useNoteSession(note: NoteDoc, { voice = true }: { voice?: boolean } = {}) {
  const notes = root.useLoaderData({ select: (d) => d.notesTree.notes })
  const tags = root.useLoaderData({ select: (d) => d.notesTree.tags })
  const places = usePlaces()
  const version = root.useLoaderData({ select: (d) => d.notesTree.version })
  const tidied = root.useLoaderData({ select: (d) => (d.settings ?? DEFAULT_SETTINGS).tidyTodos === 'on' }) && namedByDay(note.id)
  const editor = useRef<NoteEditorHandle>(null)
  const openNote = useOpenNote()
  const navigate = useNavigate()
  const { target: voiceTarget, claim: claimVoice } = useVoiceTarget(note.id, note.title, editor, voice, true)

  // What the file holds (as far as we know) and what's in the editor.
  const text = useRef(note.body)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const inflight = useRef<Promise<void> | null>(null)
  // What a rename sees of this editor (lib/note-sessions.ts). `me.id`: the note's name now, which its page learns later.
  const [me] = useState((): Session => ({ id: note.id, live: false, blocked: () => false, flush: async () => {}, settled: async () => {} }))
  // Text left unsaved last time (tab closed mid-edit, a save that failed) comes back. If the file
  // changed since (daily-review, bin/note, another device), the two are merged; only when both
  // changed the same lines does it come back with both versions to choose from. Never dropped.
  const [restored] = useState((): { body: string; stale: boolean; clash?: Clash; pending?: Required<Pick<Draft, 'base' | 'baseBody' | 'sent'>> } | null => {
    if (typeof localStorage === 'undefined') return null
    try {
      const d = readDraft(note.id)
      if (!d) return null
      if (d.body === note.body) {
        localStorage.removeItem(draftKey(note.id))
        return null
      }
      // A save whose answer never came: whether it's in the file, only Nocha knows. Asked first (flush).
      if (d.sent && d.baseBody !== undefined) {
        text.current = d.body
        return { body: d.body, stale: false, pending: { base: d.base, baseBody: d.baseBody, sent: d.sent } }
      }
      let clash: Clash | undefined
      if (d.base !== note.hash && d.baseBody !== undefined) {
        const r = mergeEdit(d.baseBody, d.body, note.body)
        if ('text' in r) {
          text.current = r.text
          return { body: r.text, stale: false }
        }
        clash = r.clash
      }
      text.current = d.body
      return { body: d.body, stale: d.base !== note.hash, clash }
    } catch {}
    return null
  })
  const [base] = useState(() => trackVersion(restored?.pending ? { hash: restored.pending.base, at: 0 } : note))
  const saved = useRef(restored?.pending?.baseBody ?? note.body)
  /** The save being sent, or whose answer never came. */
  const sent = useRef(restored?.pending?.sent ?? null)
  /** The text now, for an editor being made. */
  const current = useCallback(() => text.current, [])
  const [status, setStatus] = useState<Status>(restored?.stale ? 'error' : 'saved')
  const [conflict, setConflict] = useState<{ body: string; hash: string; at: number } | null>(() =>
    restored?.stale ? { body: note.body, hash: note.hash, at: note.at } : null,
  )
  // My version as it's written on, while there are two: for the box to compare.
  const [mine, setMine] = useState(restored?.body ?? '')
  const blocked = useRef(!!restored?.stale) // while a conflict is open, nothing saves

  const writeDraft = useCallback(
    () => keepLocal(draftKey(me.id), JSON.stringify({ base: base.hash, body: text.current, baseBody: saved.current, ...(sent.current ? { sent: sent.current } : {}) } satisfies Draft)),
    [base, me],
  )

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current)
    // One save at a time, each from the version the last one left. Several can be waiting on one
    // (a request hanging on a bad connection, then the timer, coming back online, the page hiding):
    // each looks again once it's done, so none goes out from the version before it.
    while (inflight.current) await inflight.current
    if (blocked.current || (text.current === saved.current && !sent.current) || !maySave(me)) return
    // One whose answer never came goes again as it was, by its key: Nocha may have it already, and the newer text
    // saved over it would then look like a change made elsewhere to the same lines.
    const { key, body } = (sent.current ??= { key: changeKey(), body: text.current })
    writeDraft()
    const id = me.id
    setStatus('saving')
    const run = (async () => {
      let away = false
      const r = await saveNoteBody({ data: { id, body, baseHash: base.hash, baseBody: saved.current, pasted: pastedWords(saved.current, body), key, dev: device(), build: BUILD } }).catch((e: unknown) => {
        away = isUnavailable(e)
        return null
      })
      if (!away) sent.current = null
      if (r && r.id !== id) {
        // Renamed on another device: the text is in that note (or its draft, to choose from there).
        moveDraft(id, r.id)
        me.id = r.id
        if (!me.live)
          toast(`This note is now “${r.id}”`, {
            description: r.ok ? 'What you typed is in it.' : 'What you typed is kept: open it to choose a version.',
            action: { label: 'Open', onClick: () => openNote(noteSlug(r.id)) },
          })
      }
      if (r?.ok) {
        base.moveTo(r)
        saved.current = r.body
        if (r.body !== body) {
          // Merged with a change made elsewhere: the editor takes it in, with anything typed since.
          const m = text.current === body ? { text: r.body } : mergeOrClash(body, text.current, r.body)
          if ('clash' in m) {
            report(note.id, 'typing', m.clash)
            blocked.current = true
            setConflict({ body: r.body, hash: r.hash, at: r.at })
            setStatus('error')
            return
          }
          text.current = m.text
          editor.current?.setText(m.text)
        }
        if (text.current === saved.current) {
          localStorage.removeItem(draftKey(me.id))
          setStatus('saved')
        } else {
          writeDraft()
          setStatus('unsaved')
          timer.current = setTimeout(flush, SAVE_AFTER_MS)
        }
      } else if (r && r.current) {
        blocked.current = true
        writeDraft()
        setConflict(r.current)
        setStatus('error')
      } else if (away) {
        // The draft (localStorage) holds it; saved when Nocha answers again (below).
        setStatus('offline')
      } else if (r?.gone) {
        // Nowhere to save it: it waits on the Drafts page, to put the note back or keep the text elsewhere.
        writeDraft()
        setStatus('error')
        if (setStuck(me.id, r.error))
          toast(`“${me.id.split('/').pop()}” was deleted or renamed elsewhere`, {
            id: `gone:${me.id}`,
            icon: '📝',
            description: 'What you typed is in Drafts.',
            action: { label: 'Open Drafts', onClick: () => void navigate({ to: '/drafts' }) },
          })
      } else {
        writeDraft()
        setStatus('error')
        toast.error(r?.error ?? 'Couldn’t save. Your text is kept in this browser.')
      }
    })()
    inflight.current = run
    await run
    if (inflight.current === run) inflight.current = null
  }, [base, me, navigate, note.id, openNote, writeDraft])

  const onChange = useCallback(
    (t: string) => {
      text.current = t
      if (blocked.current) setMine(t)
      writeDraft()
      setStatus('unsaved')
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, SAVE_AFTER_MS)
    },
    [flush, writeDraft],
  )

  // Before the effects below, which save. Taken off the page, a last save can still be under way.
  useEffect(() => {
    me.id = note.id
    me.blocked = () => blocked.current
    me.flush = flush
    me.settled = async () => {
      while (inflight.current) await inflight.current
    }
  }, [me, note.id, flush])
  useEffect(() => openSession(me), [me])

  // A restored draft saves right away.
  useEffect(() => {
    if (restored?.stale) report(note.id, 'draft', restored.clash)
    else if (restored) {
      setStatus('unsaved')
      toast('Unsaved changes restored', { icon: '📝' })
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, [])

  // Two versions to choose from: the box with them is at the note's top, which can be far off the screen
  // (a day further up the Journal), so this says which note it is and goes there.
  const choice = useRef<HTMLDivElement>(null)
  const undecided = !!conflict
  useEffect(() => {
    if (undecided) setMine(text.current)
  }, [undecided])
  useEffect(() => {
    if (!undecided) return
    const id = `conflict:${note.id}`
    const day = dayNamed(note.id)
    const show = () => choice.current?.scrollIntoView({ block: 'start' })
    toast(`“${day ? dayLabel(day, ymd(new Date())) : note.title}” has two versions`, {
      id,
      icon: '📝',
      description: 'It changed somewhere else too. Until you choose one, what you write in it stays on this device.',
      duration: Infinity,
      action: {
        label: 'Choose',
        onClick: () => {
          show()
          setTimeout(show, 300) // the days on the way there get their true height
        },
      },
    })
    return () => void toast.dismiss(id)
  }, [undecided, note.id, note.title])

  // Kept here while Nocha couldn't be reached: saved as soon as it answers again.
  useEffect(() => onReachable(() => void flush()), [flush])
  useEffect(() => retryWhileOffline(status, () => void flush()), [status, flush])

  // Save when leaving the note or the page going to the background.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush()
    }
  }, [flush])

  // The file changed elsewhere (another device, Obsidian, a job): taken in right away, merged with
  // anything typed here and not saved yet; the cursor stays put (only the lines that differ change).
  // During a save, the save merges it; if both changed the same lines, the next save shows the box.
  useEffect(() => {
    if (!base.isNews(note)) return
    if (inflight.current || blocked.current || sent.current) return
    const merged = text.current === saved.current ? { text: note.body } : mergeEdit(saved.current, text.current, note.body)
    if ('clash' in merged) return
    const next = merged.text
    base.moveTo(note)
    saved.current = note.body
    text.current = next
    editor.current?.setText(next)
    if (next !== note.body) writeDraft()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs and a stable callback
  }, [note.hash, note.body, note.at])

  // Its to-dos move to the bottom once it's left alone: any key, tap or scroll in it says it isn't.
  const told = useRef(0)
  const inUse = useCallback(() => {
    if (!tidied || Date.now() - told.current < IN_USE_MS) return
    told.current = Date.now()
    void noteInUse({ data: { id: me.id }, fetch: aside }).catch(() => {})
  }, [tidied, me])

  const resolveConflict = (keep: 'mine' | 'file') => {
    if (!conflict) return
    base.moveTo(conflict)
    if (keep === 'file') {
      saved.current = text.current = conflict.body
      editor.current?.setText(conflict.body)
      localStorage.removeItem(draftKey(me.id))
      setStatus('saved')
    } else {
      saved.current = conflict.body
    }
    blocked.current = false
    setConflict(null)
    if (keep === 'mine') flush()
  }

  const openLink = useOpenLink(notes)

  return { note, notes, tags, places, version, editor, voiceTarget, claimVoice, current, status, flush, onChange, conflict, mine, choice, resolveConflict, openLink, tidied, inUse }
}

export type NoteSession = ReturnType<typeof useNoteSession>

/** Not on a touch screen, where focusing pops up the keyboard: there you tap the text to edit it. */
export const canAutoFocus = () => typeof matchMedia !== 'undefined' && !isCoarsePointer()

/** The note's text in its editor, with the two versions to choose from after a conflict. */
/** `reveal`: a line to show, briefly highlighted (what follows `#` in a link to it: a heading, or ^ and a block id). */
/** `plain`: only its text for now, laid out the same (PostEditor.tsx: a post far from the screen). */
export function NoteBody({ s, autoFocus, onEscape, reveal, plain, shortQuotes }: { s: NoteSession; autoFocus: boolean; onEscape?: () => void; reveal?: string; plain?: boolean; shortQuotes?: boolean }) {
  return (
    <>
      {s.conflict && (
        <div ref={s.choice} className="mb-3 scroll-mt-[calc(var(--pane-header)+3rem)] space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm">
          <p className="font-medium">This note changed somewhere else while you were writing.</p>
          <p className="text-muted-foreground">Your text is still here, below. What differs:</p>
          <VersionDiff mine={s.mine} file={s.conflict.body} />
          <details>
            <summary className="cursor-pointer text-muted-foreground">The whole version in the file</summary>
            <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 text-[13px] whitespace-pre-wrap">{s.conflict.body}</pre>
          </details>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" onClick={() => s.resolveConflict('mine')}>
              Keep mine
            </Button>
            <Button size="sm" variant="outline" onClick={() => s.resolveConflict('file')}>
              Use the file’s version
            </Button>
          </div>
        </div>
      )}
      {/* Written in, it's where the mic's Insert goes. Its text can be quoted elsewhere (QuoteSelection). */}
      <div onFocusCapture={s.claimVoice} onKeyDownCapture={s.inUse} onPointerDownCapture={s.inUse} onTouchMove={s.inUse} onWheel={s.inUse} {...quoteAttr({ note: s.note.id, label: s.note.title })}>
      <NoteLinkMenu s={s}>
      <NoteText
        ref={s.editor}
        body={s.note.body}
        html={s.note.html}
        plain={plain}
        initial={s.current}
        note={s.note.id}
        notes={s.notes}
        tags={s.tags}
        drawn={s.note.drawn}
        places={s.places}
        version={s.version}
        onChange={s.onChange}
        onOpenLink={s.openLink}
        onEscape={onEscape}
        autoFocus={autoFocus}
        reveal={reveal}
        todosBelow={s.tidied}
        title={s.note.title}
        shortQuotes={shortQuotes}
      />
      </NoteLinkMenu>
      </div>
    </>
  )
}
