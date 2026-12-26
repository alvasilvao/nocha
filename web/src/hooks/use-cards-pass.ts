// One pass through the cards of Catch up or New in notes: which card it's at, what was marked on the
// way, and Undo: back a card, unread again if it was marked. Undo in the closing toast opens the page
// again where the pass was.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { changeKey } from '#/lib/change-key'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

type Page = '/catch-up' | '/notes-news'
/** For each card gone past: the key its mark can be undone with, or null if it was kept unread. */
type Done = (string | null)[]
/**
 * A pass left: for the history entry it was in (a thread opened from it: Back returns to it), or for
 * the page opened next (`again`: Undo in the closing toast).
 */
type Left = { cards: unknown[]; done: Done; y: number; key?: string; again?: boolean }
const left = new Map<Page, Left>()

async function undoMark(undoKey: string) {
  try {
    if ((await enqueue({ kind: 'reads-undo', undoKey })) === 'queued') savedOffline('Undone on this device')
    return true
  } catch (e) {
    failed(e, "Couldn't undo")
    return false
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

  // One at a time: a second tap while the first is being sent would act on a card not shown yet.
  const working = useRef(false)
  const alone = async (fn: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    try {
      await fn()
    } finally {
      working.current = false
    }
  }

  return {
    cards,
    card: cards[i] as C | undefined,
    i,
    marked: done.filter((k) => k !== null).length,
    /** How far down the card starts: where it was left, coming back to it. */
    startAt: resumed?.done.length === i ? resumed.y : 0,
    /** On to the next card; `mark` marks this one first (it says so itself if it can't: false). */
    next: (mark?: (undoKey: string) => Promise<boolean>) =>
      alone(async () => {
        const undoKey = mark ? changeKey() : null
        if (mark && undoKey && !(await mark(undoKey))) return
        setDone((d) => [...d, undoKey])
      }),
    /** Marks everything left, with a key to undo it. */
    all: (mark: (undoKey: string) => Promise<void>) => alone(() => mark(changeKey())),
    /** Back to the card before, as it was; undefined on the first. */
    undo:
      i === 0
        ? undefined
        : () =>
            alone(async () => {
              const last = done[i - 1]
              if (last !== null && !(await undoMark(last))) return
              setDone((d) => d.slice(0, -1))
            }),
    /** The closing toast's Undo: of the last card's mark, or of Mark all (its key). */
    undoInToast: (allKey?: string) => {
      const undoKey = allKey ?? done.at(-1)
      if (!undoKey) return undefined
      return {
        label: 'Undo',
        onClick: async () => {
          if (!(await undoMark(undoKey))) return
          if (router.state.location.pathname === page) return // open again already
          left.set(page, { cards, done: allKey ? done : done.slice(0, -1), y: 0, again: true })
          void router.navigate({ to: page })
        },
      }
    },
    /** Off to something opened from a card: Back returns to it. */
    leave: () => {
      const y = document.querySelector('[data-cards-scroll]')?.scrollTop ?? 0
      left.set(page, { key: entry, cards, done, y })
    },
  }
}
