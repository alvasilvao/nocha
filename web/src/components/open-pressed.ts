// A click on a link in a note's text as the editor draws it: in the editor (NoteEditor.tsx), and in the text the server
// drew that's there until it is (NoteText.tsx).
import type { AnyRouter } from '@tanstack/react-router'
import { openNochaLink } from '#/hooks/use-open-note'
import type { Click } from '#/hooks/use-open-note'
import { openPlace } from '#/hooks/use-places'
import type { FindPlace } from '#/lib/place-links'
import { tagPath } from '#/lib/tags'

/** Opens the link clicked; false if the click wasn't on one. */
export function openPressed(e: Click & { preventDefault: () => void }, { router, find, openLink }: { router: AnyRouter; find: FindPlace; openLink: (target: string, click: Click) => void }) {
  const at = (selector: string) => (e.target as HTMLElement).closest<HTMLElement>(selector)?.dataset
  const target = at('.cm-wikilink')?.target
  if (target) {
    e.preventDefault()
    openLink(target, e)
    return true
  }
  // A #tag: its notes, beside.
  const tag = at('.cm-tag')?.tag
  if (tag) {
    e.preventDefault()
    void openNochaLink(router, tagPath(tag), e)
    return true
  }
  // A ~channel or /folder.
  const place = at('.cm-place')?.place
  const found = place && find(place)
  if (found) {
    e.preventDefault()
    openPlace(router, found)
    return true
  }
  // [name](url): a message (/messages/…), a note or a tag opens beside, another Nocha page in place, another site in a new tab.
  const href = at('.cm-mdlink')?.href
  if (!href) return false
  e.preventDefault()
  // Only Nocha paths (not //host or /\\host, another site) and web or mail links: notes can hold
  // text from the web (jobs write them), and a javascript: link would run in Nocha.
  if (/^\/(?![/\\])/.test(href)) void openNochaLink(router, href, e)
  else if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
  return true
}
