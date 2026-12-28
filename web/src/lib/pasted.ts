// What was pasted in this page, so the Activity page can tell it from what was written. Kept in memory, never sent:
// only how many words of a text were pasted go with it when it's saved or sent. Browser only.
import { countWords, wordsAdded } from '#/lib/words'

/** Shorter pastes count as written: a name, a few words. */
const MIN_WORDS = 8
const KEPT = 20

let pastes: { text: string; words: number }[] = []
let cut = ''

const lines = (s: string) => s.replace(/\r\n?/g, '\n').trim()

/** Text pasted. What was cut just before is only moved. */
export function notePaste(given: string) {
  const text = lines(given)
  if (!text || text === cut || pastes.some((p) => p.text === text)) return
  const words = countWords(text)
  if (words >= MIN_WORDS) pastes = [...pastes, { text, words }].slice(-KEPT)
}

export function noteCut(given: string) {
  cut = lines(given)
}

export function forgetPastes() {
  pastes = []
  cut = ''
}

const times = (text: string, part: string) => text.split(part).length - 1

/** How many of the words an edit added were pasted; below 0, when it takes a paste out again (Undo). */
export function pastedWords(before: string, after: string) {
  let added = 0
  let gone = 0
  for (const p of pastes) {
    const n = times(after, p.text) - times(before, p.text)
    if (n > 0) added += n * p.words
    else gone -= n * p.words
  }
  // One that's only edited isn't found any more either, but its words are still there.
  return added - (gone ? Math.min(gone, Math.max(0, -wordsAdded(before, after))) : 0)
}

/** What's selected, in a box or on the page. */
function selected(e: ClipboardEvent) {
  const el = e.target
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0)
  return String(window.getSelection() ?? '')
}

/** Hears every paste and cut. Captured: an editor may keep the event to itself. */
export function watchPastes() {
  const onPaste = (e: ClipboardEvent) => notePaste(e.clipboardData?.getData('text/plain') ?? '')
  const onCut = (e: ClipboardEvent) => noteCut(selected(e))
  document.addEventListener('paste', onPaste, true)
  document.addEventListener('cut', onCut, true)
  return () => {
    document.removeEventListener('paste', onPaste, true)
    document.removeEventListener('cut', onCut, true)
  }
}
