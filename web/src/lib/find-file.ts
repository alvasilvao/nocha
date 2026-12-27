import { getEmbeds } from '#/functions/notes'
import { FILE_LINK, fileAt } from '#/lib/note-files'

/** The file a [[target]] names, found as the server does (by name, anywhere in the notes); null if there's none. */
export async function findShownFile(target: string) {
  const html = (await getEmbeds({ data: [target] }).catch(() => null))?.[target]
  const href = html && new DOMParser().parseFromString(html, 'text/html').querySelector(FILE_LINK)?.getAttribute('href')
  return href ? fileAt(href) : null
}
