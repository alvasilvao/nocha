import { spaceKey } from '#/lib/space'
// Which build of Nocha this code is (vite.config.ts `define`). The server says its build on
// /api/events; a page from an older build reloads itself at a safe moment (src/routes/__root.tsx),
// since the old build's server functions and scripts are gone after a deploy.
//
// In the page it's read from the <meta name="nocha-build"> the server put in it (__root.tsx), not
// built into the scripts: an id in the main script would change its name with every build, and with
// it every script that imports it, so a deploy would make the phone download and compile them all
// again. The page's HTML names the scripts of its own build, so its meta is theirs.
declare const __NOCHA_BUILD__: string | undefined

const builtIn = (): string => (typeof __NOCHA_BUILD__ === 'undefined' ? 'dev' : __NOCHA_BUILD__)

export const BUILD: string = import.meta.env.SSR
  ? builtIn()
  : (typeof document !== 'undefined' && document.querySelector<HTMLMetaElement>('meta[name="nocha-build"]')?.content) || 'dev'

/** Whether a note has text not saved yet (components/NoteSession.tsx keeps it as a draft). */
export function hasUnsavedDraft() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      // Not one that waits for me on the Drafts page (lib/unsent-notes.ts).
      if (k?.startsWith(spaceKey('note-draft:')) && !localStorage.getItem(k)?.includes('"stuck":')) return true
    }
  } catch {}
  return false
}
