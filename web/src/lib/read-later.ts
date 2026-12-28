// Which links are on Read later, the same for the whole page: a link's 📖 and its menu's Save or Remove, wherever the link
// is (a post, a note, a saved article, a to-do). Nocha's list comes with the side panel (routes/__root.tsx); a change of
// mine shows at once, and is taken back if Nocha refuses it. Browser only.
import { toast } from 'sonner'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

let listed: ReadonlySet<string> = new Set()
/** Mine that the list may not have yet. `sending`: Nocha hasn't answered. */
const mine = new Map<string, { on: boolean; sending: boolean }>()

export const isSaved = (url: string) => mine.get(url)?.on ?? listed.has(url)

/** The list as Nocha has it now. */
export function setSavedUrls(urls: readonly string[]) {
  listed = new Set(urls)
  for (const [url, m] of mine) if (!m.sending) mine.delete(url)
  draw()
}

/** In a CSS string: an address can be anyone's text. */
const quoted = (s: string) => `"${s.replace(/["\\\p{Cc}]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`

/** The rules that put 📖 after each one's ↗ (styles.css has where). Rules, not marks on the links: an editor redraws its own. */
export function savedCss() {
  const urls = new Set([...listed, ...mine.keys()].filter(isSaved))
  if (!urls.size) return ''
  const rules = [...urls].map((u) => `.md a[href=${quoted(u)}],.text-link[href=${quoted(u)}],.cm-mdlink[data-href=${quoted(u)}]`)
  return `${rules.join(',')}{--link-saved:" 📖"}`
}

let sheet: HTMLStyleElement | undefined
function draw() {
  if (typeof document === 'undefined') return
  if (!sheet?.isConnected) {
    sheet = document.createElement('style')
    sheet.dataset.readLater = ''
    document.head.append(sheet)
  }
  const css = savedCss()
  if (sheet.textContent !== css) sheet.textContent = css
}

/** Saves a link to Read later (`on`) or takes it off, with Undo. `messageId`: the post it's in, which the list then names. */
export async function changeReadLater(url: string, on: boolean, messageId?: number, undoable = true) {
  mine.set(url, { on, sending: true })
  draw()
  // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
  let r: 'sent' | 'queued'
  try {
    r = await enqueue(messageId !== undefined ? { kind: 'later-save', messageId, url, on } : on ? { kind: 'later-add', url } : { kind: 'later-remove', url })
  } catch (e) {
    mine.delete(url)
    draw()
    failed(e, "Couldn't update Read later")
    return
  }
  mine.set(url, { on, sending: false })
  if (r === 'queued') return savedOffline(on ? 'Saved to Read later on this device' : 'Taken off Read later on this device')
  if (undoable)
    toast(on ? 'Saved to Read later' : 'Removed from Read later', {
      icon: '📖',
      action: { label: 'Undo', onClick: () => changeReadLater(url, !on, messageId, false) },
    })
}
