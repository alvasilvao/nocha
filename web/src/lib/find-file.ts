import { loadCards } from '#/lib/note-cards'
import { FILE_LINK, fileAt } from '#/lib/note-files'

/** The file a [[target]] names, found as the server does (by name, anywhere in the notes); null if there's none. */
export async function findShownFile(target: string) {
  let html: string | undefined
  await loadCards([target], (cards) => (html = cards[target]))
  const href = html && new DOMParser().parseFromString(html, 'text/html').querySelector(FILE_LINK)?.getAttribute('href')
  return href ? fileAt(href) : null
}
