// One pass through the cards of Catch up or New in notes: which card it's at, what was marked on the
// way, and Undo: back a card, unread again if it was marked. Undo in the closing toast opens the page
// again where the pass was. The page moves on at once: marks and undos are sent behind it, in order
// (lib/outbox.ts), and one that fails says so.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { changeKey } from '#/lib/change-key'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { openOver } from '#/lib/overlay'

type Page = '/catch-up' | '/notes-news'
/** For each card gone past: the key its mark can be undone with, or null if it was kept unread. */
type Done = (string | null)[]
/**
 * A pass left: for the history entry it was in (a thread or note opened from it: Back returns to it), or for
 * the page opened next (`again`: Undo in the closing toast).
 */
type Left = { cards: unknown[]; done: Done; y: number; key?: string; again?: boolean }
const left = new Map<Page, Left>()
/** With this many cards left, the page's list, which comes after them, is loaded. */
const LIST_AT = 2
/** A second tap this soon is a double tap: it would act on a card not seen yet. */
const DOUBLE_TAP_MS = 250

async function undoMark(undoKey: string) {
  try {
    if ((await enqueue({ kind: 'reads-undo', undoKey })) === 'queued') savedOffline('Undone on this device')
  } catch (e) {
    failed(e, "Couldn't undo")
  }
}

export function useCardsPass<C>(page: Page, loaded: C[]) {
  const router = useRouter()
  const entry = router.history.location.state.__TSR_key
  const [resumed] = useState(() => {
    const l = left.get(page)
    return l && (l.again || l.key === entry) ? l : null
  })
  useEffect(() => {
    if (left.get(page)?.again) left.delete(page)
  }, [page])
  // A snapshot for this pass: live updates mustn't reshuffle the cards under your thumb.
  const [cards] = useState(() => (resumed?.cards as C[] | undefined) ?? loaded)
  const [done, setDone] = useState<Done>(resumed?.done ?? [])
  const i = done.length

  // Off to anything opened from a card (its thread, a note or a page linked in it): Back returns to it.
  const now = useRef({ cards, done })
  now.current = { cards, done }
  useEffect(
    () =>
      router.subscribe('onBeforeNavigate', ({ fromLocation: from, pathChanged }) => {
        if (from?.pathname !== page || !pathChanged) return
        const pass = now.current
        // Through them all: nothing to come back to.
        if (pass.done.length >= pass.cards.length) return void left.delete(page)
        // The first is the one in front (components/CardsPage.tsx).
        const y = document.querySelector('[data-cards-scroll]')?.scrollTop ?? 0
        left.set(page, { ...pass, key: from.state.__TSR_key, y })
      }),
    [page, router],
  )

  // The list is there as the last card goes, not asked for then. Each mark sent, or a live update, makes what was
  // loaded old (and stops a load under way): again after each, which asks nothing if it's still good.
  const near = cards.length > 0 && cards.length - i <= LIST_AT
  useEffect(() => {
    if (!near) return
    const load = () => {
      if (router.state.location.pathname === page) void router.preloadRoute({ to: page === '/catch-up' ? '/catch-up/all/{-$thread}' : '/notes-news/all' }).catch(() => {})
    }
    load()
    return router.subscribe('onResolved', load)
  }, [near, page, router])

  const moved = useRef(-Infinity)
  const move = (fn: () => void) => {
    const now = Date.now()
    if (now - moved.current < DOUBLE_TAP_MS) return
    moved.current = now
    fn()
  }

  return {
    cards,
    card: cards[i] as C | undefined,
    i,
    marked: done.filter((k) => k !== null).length,
    /** How far down the card starts: where it was left, coming back to it. */
    startAt: resumed?.done.length === i ? resumed.y : 0,
    /** On to the next card; `mark` marks this one meanwhile (false: it couldn't, and said so; it counts as kept unread). */
    next: (mark?: (undoKey: string) => Promise<boolean>) =>
      move(() => {
        const undoKey = mark ? changeKey() : null
        setDone((d) => [...d, undoKey])
        if (mark && undoKey)
          void mark(undoKey).then((ok) => {
            if (!ok) setDone((d) => d.map((k) => (k === undoKey ? null : k)))
          })
      }),
    /** Back to the card before, as it was; undefined on the first. */
    undo:
      i === 0
        ? undefined
        : () =>
            move(() => {
              const last = done[i - 1]
              setDone((d) => d.slice(0, -1))
              if (last !== null) void undoMark(last)
            }),
    /** The closing toast's Undo: of the last card's mark. */
    undoInToast: () => {
      const undoKey = done.at(-1)
      if (!undoKey) return undefined
      return {
        label: 'Undo',
        onClick: () => {
          void undoMark(undoKey)
          if (router.state.location.pathname === page) return // open again already
          left.set(page, { cards, done: done.slice(0, -1), y: 0, again: true })
          // From the page's list, where it ended: it closes back to it again.
          if (router.state.location.pathname === `${page}/all`) openOver(router, page)
          else void router.navigate({ to: page })
        },
      }
    },
  }
}
