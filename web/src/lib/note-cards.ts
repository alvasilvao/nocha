// The cards in a note's text (a picture, a 📎 file, a quote: ![[…]], components/embeds.ts), as Nocha draws them. Each is
// also kept on this device, so a note opened offline shows them; the files themselves are the service worker's
// (public/sw.js). Signing out drops both (server/auth-pages.server.ts). Browser only.
import { getEmbeds } from '#/functions/notes'
import { MAX_CARDS } from '#/lib/drawn-blocks'
import { isUnavailable } from '#/lib/errors'
import { idbStore } from '#/lib/idb'
import { aside } from '#/lib/server-fetch'

type Cards = Record<string, string>
type Kept = { id: string; html: string; at: number }

/** How long Nocha has to answer before the kept ones are shown. */
const WAIT_MS = 1000
const MAX_KEPT = 500 // the oldest dropped first

const store = idbStore('nocha-saved-cards', 'cards')

async function keep(cards: Cards) {
  const all = Object.entries(cards)
  if (!all.length) return
  const at = Date.now()
  await store('readwrite', (s) => all.map(([id, html]) => s.put({ id, html, at } satisfies Kept)).at(-1)!)
  if ((await store('readonly', (s) => s.count())) <= MAX_KEPT) return
  const old = ((await store('readonly', (s) => s.getAll())) as Kept[]).sort((a, b) => b.at - a.at).slice(MAX_KEPT)
  await store('readwrite', (s) => old.map((k) => s.delete(k.id)).at(-1)!)
}

async function kept(targets: string[]): Promise<Cards> {
  const wanted = new Set(targets)
  const all = (await store('readonly', (s) => s.getAll()).catch(() => [])) as Kept[]
  return Object.fromEntries(all.filter((k) => wanted.has(k.id)).map((k) => [k.id, k.html]))
}

/** All of them, as many at a time as Nocha draws in one request. */
async function fetchCards(targets: string[]): Promise<Cards> {
  const parts = Array.from({ length: Math.ceil(targets.length / MAX_CARDS) }, (_, i) => targets.slice(i * MAX_CARDS, (i + 1) * MAX_CARDS))
  return Object.assign({}, ...(await Promise.all(parts.map((data) => getEmbeds({ data, fetch: aside })))))
}

/** Gives `show` the cards of these targets: Nocha's, and the kept ones (`copy`) while it doesn't answer. */
export async function loadCards(targets: string[], show: (cards: Cards, copy: boolean) => void) {
  let answered = false
  const copies = async () => {
    const cards = await kept(targets)
    if (!answered) show(cards, true)
  }
  const slow = setTimeout(() => void copies(), WAIT_MS)
  try {
    const cards = await fetchCards(targets)
    answered = true
    show(cards, false)
    void keep(cards).catch(() => {})
  } catch (e) {
    if (isUnavailable(e)) await copies()
  } finally {
    clearTimeout(slow)
  }
}
