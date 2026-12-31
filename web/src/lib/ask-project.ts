import type { AnyRouter } from '@tanstack/react-router'
import { DM_CHANNEL } from './dm'
import { hasThreadAt } from './channel-link'
import { keptText, setKeptText } from './kept-text'
import { openOverlay } from './overlay'

export const PROJECT = 'Nocha, help me create a project for '
export const START = 'Nocha, help me create an agent or a job that can '
/** A start with nothing after it: not something to send, or to keep. */
export const ONLY_START = /^Nocha, (help me create a project for|help me create an agent or a job that can|give [^\n]+ a new job:)\s*$/
export function askForProject(router: AnyRouter) {
  const box = `new-thread:${DM_CHANNEL}`
  if (!keptText(box).trim() || ONLY_START.test(keptText(box))) setKeptText(box, PROJECT)
  openOverlay(router, '/dms/nocha/new', { open: hasThreadAt(router.history.location.pathname) })
}
