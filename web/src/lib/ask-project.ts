import type { AnyRouter } from '@tanstack/react-router'
import { DM_CHANNEL } from './dm'
import { hasThreadAt } from './channel-link'
import { keptText, setKeptText } from './kept-text'
import { openOverlay } from './overlay'

export const PROJECT = 'Nocha, help me create a project for '
/** From a folder I have: it can be sent as it is. */
const fromFolder = (folder: string) => `Nocha, help me create a project from my folder “${folder}”. `
const FROM_FOLDER = /^Nocha, help me create a project from my folder “([^\n]+?)”\./
export const START = 'Nocha, help me create an agent or a job that can '
/** A start with nothing after it: not something to send. */
export const ONLY_START = /^Nocha, (help me create a project for|help me create an agent or a job that can|give [^\n]+ a new job:)\s*$/
/** Nothing of mine in it, so another start may take its place. */
export const untouched = (text: string) => !text.replace(FROM_FOLDER, '').trim() || ONLY_START.test(text)
/** The folder a message that starts a project names ('' for none); null: it doesn't start one. */
export const projectStart = (text: string) => FROM_FOLDER.exec(text)?.[1] ?? (text.startsWith(PROJECT) ? '' : null)

export function askForProject(router: AnyRouter, folder = '') {
  const box = `new-thread:${DM_CHANNEL}`
  if (untouched(keptText(box))) setKeptText(box, folder ? fromFolder(folder) : PROJECT)
  openOverlay(router, '/dms/nocha/new', { open: hasThreadAt(router.history.location.pathname) })
}
