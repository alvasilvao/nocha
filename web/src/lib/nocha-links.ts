// [text](/address) links in a text to a page of Nocha: which addresses may be one, and which go to another page (drawn as a
// pill) or open beside this one (underlined): hooks/use-open-note.ts opens them. In the page and on the server.

const MESSAGE = /^\/(?:messages|m)\/\d+(?:\?b=[^\s"'<>#]*)?$/
const CALENDAR = /^\/calendar(?:\/[\w-]+){0,2}(?:\?[^\s"'<>#]*)?$/
const SETTINGS = /^\/settings\/[a-z]+$/
/** Things by their name: no ?, as an address could ask for something to be done. */
const THING = /^\/(?:notes|channels|dms|threads|folders|tags)(?:\/[^\s"'<>?#/\\]+)+(?:#[^\s"'<>]*)?$/
const PAGE = /^\/(?:projects(?:\/\d+)?|todo|later|search|agents|threads|folders|tags|starred|reminders|activity|drafts|help)$/
/** `..`, plain or escaped: a browser would follow it to an address that isn't one of these. */
const UP = /\/(?:\.|%2e){1,2}(?:[/?#]|$)/i

/** Whether a post may link there. Its text can be from the web (jobs write it), so only pages, never /api or another site. */
export const isNochaLink = (href: string) => !UP.test(href) && [MESSAGE, CALENDAR, SETTINGS, THING, PAGE].some((r) => r.test(href))

/** The slug and line of the note linked to; null for anything else. Today's note is the Journal, a page. */
export function linkedNote(href: string) {
  const m = /^\/notes\/([^?#]+)(?:\?[^#]*)?(?:#(.*))?$/.exec(href)
  if (!m || m[1] === 'today') return null
  try {
    return { slug: decodeURIComponent(m[1]), line: m[2] ? decodeURIComponent(m[2]) : undefined }
  } catch {
    return null
  }
}

/** What a link opens, so how it looks and what its menu has: a website (underlined, ↗, a new tab), a mail, another page of Nocha
 *  (a pill) or something beside this one (underlined). Null: nothing (javascript:, //host): notes can hold text from the web. */
export function linkKind(href: string): 'website' | 'mail' | 'page' | 'beside' | null {
  if (/^https?:/i.test(href)) return 'website'
  if (/^mailto:/i.test(href)) return 'mail'
  if (!/^\/(?![/\\])/.test(href)) return null
  return goesToPage(href) ? 'page' : 'beside'
}

/** Whether a link to a Nocha address goes to another page: all but a message and a note, which open beside. */
export const goesToPage = (href: string) => /^\/(?![/\\])/.test(href) && !/^\/(?:messages|m)\/\d/.test(href) && !linkedNote(href)
