// A link pasted anywhere one writes gets its page's title a moment later: `[title](url)` in place of the bare
// address, unless it was changed or sent by then. Offline, or with no title to be had, it stays as pasted.
import type { ClipboardEvent, Dispatch, SetStateAction } from 'react'
import { getLinkTitle } from '#/functions/link-title'
import { onlyUrl, titleEdit } from '#/lib/link-title'

/** The link pasted, with its title; null when it's anything else, or has none. */
export async function pastedLink(data: DataTransfer | null) {
  const url = onlyUrl(data?.getData('text/plain') || data?.getData('text/uri-list') || '')
  if (!url) return null
  const title = (await getLinkTitle({ data: url }).catch(() => null))?.title
  return title ? { url, title } : null
}

/** For a textarea's onPaste (the reply box, a to-do's words): the browser pastes, this names the link after. */
export async function titlePasted(e: ClipboardEvent<HTMLTextAreaElement>, setText: Dispatch<SetStateAction<string>>) {
  const el = e.currentTarget
  const at = el.selectionStart
  const link = await pastedLink(e.clipboardData)
  if (!link) return
  const edit = titleEdit(el.value, link.url, link.title, at)
  if (!edit) return
  // The cursor stays by the same words: a new value would send it to the end.
  const move = (p: number) => (p <= edit.from ? p : Math.max(edit.from + edit.insert.length, p + edit.insert.length - (edit.to - edit.from)))
  const [start, end] = [move(el.selectionStart), move(el.selectionEnd)]
  setText((t) => {
    const now = titleEdit(t, link.url, link.title, at)
    return now ? t.slice(0, now.from) + now.insert + t.slice(now.to) : t
  })
  requestAnimationFrame(() => document.activeElement === el && el.setSelectionRange(start, end))
}
