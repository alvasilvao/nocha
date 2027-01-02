// Appearance settings: shared by the pages and the server. Stored in the settings table.

/**
 * The design: type, shapes, density, where the panel colour goes, how messages look
 * (src/styles/<id>.css). Independent of the palette (colours) and the mode (light or dark).
 */
// Only one, so Settings shows no Style choice (it appears when there are two or more).
export const STYLES = [
  { id: 'default', name: 'Default', description: 'Dark side panel, dense list, bold names, Figtree' },
] as const

export const PALETTES = [
  { id: 'cobalt', name: 'Cream & cobalt', description: 'Cobalt panel, pale cream paper' },
  { id: 'white', name: 'White & cobalt', description: 'Cobalt panel, white paper' },
  { id: 'ink', name: 'Cream & ink', description: 'Ink panel, cobalt accent' },
  { id: 'coral', name: 'Ink & coral', description: 'Ink panel, coral accent' },
  { id: 'bright', name: 'Bright cobalt', description: 'Bright cobalt panel, pale cream paper' },
  { id: 'pine', name: 'Cream & pine', description: 'Pine panel, green accent' },
] as const

/** Palettes offered until 2026-12-28: one still saved, or in a page left open, is the nearest of today's. */
const OLD_PALETTES: Record<string, Palette | undefined> = { graphite: 'ink', ocean: 'white', ember: 'coral', rose: 'coral', forest: 'pine' }

export const MODES = [
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
  { id: 'system', name: 'System' },
] as const

export type Style = (typeof STYLES)[number]['id']
export type Palette = (typeof PALETTES)[number]['id']
export type Mode = (typeof MODES)[number]['id']
/**
 * quietFrom/quietTo: quiet hours for notifications, "HH:MM" in Nocha's time zone, or '' when
 * off. They may cross midnight (22:00 to 07:00).
 */
/**
 * todoRemind: how long before a timed to-do starts its notification comes: minutes ('10'), or
 * 'off'. A to-do's own 🔔 wins (lib/todo-fields.ts). All-day to-dos never notify.
 */
/**
 * name/emoji: who I am on my posts (author 'me'): the name and the avatar. Changing them renames
 * my existing posts too (functions/settings.ts updateSettings).
 */
/**
 * tabOrder: the order of the places in the rail and the phone's tab bar, which a sideways swipe
 * follows too: every TABS id once, joined by commas ('home,journal,projects,agents,calendar,todo,later,search').
 * An order saved before a place was offered (ADDED_TABS) reads with it where it comes by default.
 * tabsOff: the places taken out of the bar, joined by commas; '' for none. They keep their place in tabOrder.
 */
export type Settings = {
  style: Style
  palette: Palette
  mode: Mode
  quietFrom: string
  quietTo: string
  todoRemind: string
  name: string
  emoji: string
  tabOrder: string
  tabsOff: string
  tidyTodos: TidyTodos
}

/** Daily notes' to-dos moved to the note's end once it's left alone (server/tidy-todos.server.ts). */
export type TidyTodos = 'on' | 'off'
const isTidyTodos = (v: unknown): v is TidyTodos => v === 'on' || v === 'off'

/** The places in the rail and the tab bar (components/NavRail.tsx), in their default order. */
export const TABS = [
  { id: 'home', path: '/', name: 'Home' },
  { id: 'journal', path: '/channels/journal', name: 'Journal' },
  { id: 'projects', path: '/projects', name: 'Projects' },
  { id: 'agents', path: '/agents', name: 'Agents' },
  { id: 'calendar', path: '/calendar', name: 'Calendar' },
  { id: 'todo', path: '/todo', name: 'To-do' },
  { id: 'later', path: '/later', name: 'Read later' },
  { id: 'search', path: '/search', name: 'Search' },
] as const
export type TabId = (typeof TABS)[number]['id']
export type TabPath = (typeof TABS)[number]['path']

export const DEFAULT_SETTINGS: Settings = {
  style: 'default',
  palette: 'cobalt',
  mode: 'system',
  quietFrom: '',
  quietTo: '',
  todoRemind: '10',
  name: 'You',
  emoji: '🙂',
  tabOrder: TABS.map((t) => t.id).join(','),
  tabsOff: '',
  tidyTodos: 'on',
}

export const MAX_NAME = 40
/** A name: 1 to MAX_NAME characters, no line breaks, trimmed. */
const isName = (v: unknown): v is string =>
  typeof v === 'string' && v === v.trim() && v.length > 0 && v.length <= MAX_NAME && !/[\r\n]/.test(v)
/** The first character as a person sees it (an emoji with skin tone or ZWJ parts is one). */
export const firstGrapheme = (v: string) => [...new Intl.Segmenter().segment(v.trim())][0]?.segment ?? ''
/** An avatar: one emoji, not a letter, digit or punctuation. */
const isEmoji = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 32 && firstGrapheme(v) === v && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v)

/** A tab order: every tab once, nothing else. */
const isTabOrder = (v: unknown): v is string => {
  if (typeof v !== 'string') return false
  const ids = v.split(',')
  return ids.length === TABS.length && TABS.every((t) => ids.includes(t.id))
}
/** The places that came after orders were first saved. */
const ADDED_TABS: readonly string[] = ['journal', 'projects', 'agents'] satisfies TabId[]
/** A stored order as it reads now: a place it was saved before goes after the one it follows by default. */
const tabOrderOf = (v: unknown): string | null => {
  if (isTabOrder(v)) return v
  if (typeof v !== 'string') return null
  const ids = v.split(',')
  if (!ids.includes('home')) return null
  TABS.forEach((t, i) => {
    if (ADDED_TABS.includes(t.id) && !ids.includes(t.id)) ids.splice(ids.indexOf(TABS[i - 1].id) + 1, 0, t.id)
  })
  return isTabOrder(ids.join(',')) ? ids.join(',') : null
}
/** Places taken out of the bar: each once, never Home (a phone's way to everything else). */
const isTabsOff = (v: unknown): v is string => {
  if (typeof v !== 'string') return false
  const ids = v ? v.split(',') : []
  return new Set(ids).size === ids.length && ids.every((id) => id !== 'home' && TABS.some((t) => t.id === id))
}
/** The places taken out of the bar, by id. */
export const tabsOffOf = (s: Pick<Settings, 'tabsOff'>) => (s.tabsOff ? s.tabsOff.split(',') : []) as TabId[]
/** The stored tab order as the tabs themselves, the ones taken out of the bar too. */
export const tabsOf = (s: Pick<Settings, 'tabOrder'>) =>
  (tabOrderOf(s.tabOrder) ?? DEFAULT_SETTINGS.tabOrder).split(',').map((id) => TABS.find((t) => t.id === id)!)

/** The tabs the bar shows, in order. */
export const shownTabsOf = (s: Pick<Settings, 'tabOrder' | 'tabsOff'>) => {
  const off = tabsOffOf(s)
  return tabsOf(s).filter((t) => !off.includes(t.id))
}

/** The lead times Settings offers for timed to-dos, as stored. */
export const TODO_REMIND_CHOICES = ['off', '0', '5', '10', '15', '30', '60'] as const
const isTodoRemind = (v: unknown): v is string => (TODO_REMIND_CHOICES as readonly unknown[]).includes(v)
/** The stored todoRemind as minutes, or 'off'. */
export const todoRemindOf = (s: Pick<Settings, 'todoRemind'>): number | 'off' => (s.todoRemind === 'off' ? 'off' : Number(s.todoRemind))

/** The Settings page's sections, in order: the side panel lists them, each shown on its own (/settings/<id>).
 * Welcome on top, then two groups, each with its menu: You (your emoji's) and Nocha, this install (the logo's).
 * Nocha's: what it needs first, then what's optional, then looking after it. */
export const SETTINGS_SECTIONS = [
  { id: 'welcome', name: 'Welcome', group: 'start' },
  { id: 'profile', name: 'Profile', group: 'you' },
  { id: 'appearance', name: 'Appearance', group: 'you' },
  { id: 'notifications', name: 'Notifications', group: 'you' },
  { id: 'notes', name: 'Notes', group: 'nocha' },
  { id: 'instructions', name: 'Instructions', group: 'nocha' },
  { id: 'ai', name: 'AI', group: 'nocha' },
  { id: 'voice', name: 'Voice', group: 'nocha' },
  { id: 'calendar', name: 'Calendar', group: 'nocha' },
  { id: 'connectors', name: 'Connectors', group: 'nocha' },
  { id: 'phone', name: 'Phone & devices', group: 'nocha' },
  { id: 'housekeeping', name: 'Housekeeping', group: 'nocha' },
  { id: 'stats', name: 'Stats', group: 'nocha' },
  { id: 'about', name: 'About', group: 'nocha' },
] as const
/** No name: no heading over it. */
export const SETTINGS_GROUPS = [
  { id: 'start', name: null },
  { id: 'you', name: 'You' },
  { id: 'nocha', name: 'Nocha' },
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id']
export const isSettingsSection = (v: unknown): v is SettingsSection => SETTINGS_SECTIONS.some((x) => x.id === v)

const isStyle = (v: unknown): v is Style => STYLES.some((x) => x.id === v)
const isPalette = (v: unknown): v is Palette => PALETTES.some((p) => p.id === v)
const paletteOf = (v: unknown): Palette | undefined =>
  isPalette(v) ? v : typeof v === 'string' && Object.hasOwn(OLD_PALETTES, v) ? OLD_PALETTES[v] : undefined
const isMode = (v: unknown): v is Mode => MODES.some((m) => m.id === v)
/** A time "HH:MM" (24-hour), or '' for none. */
const isTime = (v: unknown): v is string => v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v))

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))

/** Whether `now` falls in the quiet hours (from included, to not). Off when either end is empty or both are equal. */
export function inQuietHours({ quietFrom, quietTo }: Pick<Settings, 'quietFrom' | 'quietTo'>, now: Date) {
  if (!quietFrom || !quietTo || quietFrom === quietTo) return false
  const t = now.getHours() * 60 + now.getMinutes()
  const from = minutes(quietFrom)
  const to = minutes(quietTo)
  return from < to ? t >= from && t < to : t >= from || t < to
}

/** Keeps only known keys with valid values; anything else falls back to the default. */
export function cleanSettings(raw: Record<string, unknown>): Settings {
  return {
    style: isStyle(raw.style) ? raw.style : DEFAULT_SETTINGS.style,
    palette: paletteOf(raw.palette) ?? DEFAULT_SETTINGS.palette,
    mode: isMode(raw.mode) ? raw.mode : DEFAULT_SETTINGS.mode,
    quietFrom: isTime(raw.quietFrom) ? raw.quietFrom : DEFAULT_SETTINGS.quietFrom,
    quietTo: isTime(raw.quietTo) ? raw.quietTo : DEFAULT_SETTINGS.quietTo,
    todoRemind: isTodoRemind(raw.todoRemind) ? raw.todoRemind : DEFAULT_SETTINGS.todoRemind,
    name: isName(raw.name) ? raw.name : DEFAULT_SETTINGS.name,
    emoji: isEmoji(raw.emoji) ? raw.emoji : DEFAULT_SETTINGS.emoji,
    tabOrder: tabOrderOf(raw.tabOrder) ?? DEFAULT_SETTINGS.tabOrder,
    tabsOff: isTabsOff(raw.tabsOff) ? raw.tabsOff : DEFAULT_SETTINGS.tabsOff,
    tidyTodos: isTidyTodos(raw.tidyTodos) ? raw.tidyTodos : DEFAULT_SETTINGS.tidyTodos,
  }
}

/** Validates a partial update from the Settings page. Throws on unknown keys or bad values. */
export function checkUpdate(raw: unknown): Partial<Settings> {
  if (!raw || typeof raw !== 'object') throw new Error('settings: expected an object')
  const out: Partial<Settings> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'style' && isStyle(v)) out.style = v
    else if (k === 'palette' && paletteOf(v)) out.palette = paletteOf(v)
    else if (k === 'mode' && isMode(v)) out.mode = v
    else if ((k === 'quietFrom' || k === 'quietTo') && isTime(v)) out[k] = v
    else if (k === 'todoRemind' && isTodoRemind(v)) out.todoRemind = v
    else if (k === 'name' && isName(v)) out.name = v
    else if (k === 'emoji' && isEmoji(v)) out.emoji = v
    else if (k === 'tabOrder' && isTabOrder(v)) out.tabOrder = v
    else if (k === 'tabsOff' && isTabsOff(v)) out.tabsOff = v
    else if (k === 'tidyTodos' && isTidyTodos(v)) out.tidyTodos = v
    else throw new Error(`settings: bad value for ${k}`)
  }
  return out
}

/** Browser chrome colour (theme-color) per palette: its page background, light and dark. */
export const THEME_COLOR: Record<Palette, { light: string; dark: string }> = {
  cobalt: { light: '#fbf9f4', dark: '#13141c' },
  white: { light: '#ffffff', dark: '#121213' },
  ink: { light: '#f8f4ec', dark: '#121319' },
  coral: { light: '#f8f4ec', dark: '#121319' },
  bright: { light: '#fbf9f4', dark: '#13141c' },
  pine: { light: '#f8f4ec', dark: '#121614' },
}

/** theme-color meta tags for a palette and mode: one, or a light/dark pair when following the system. */
export function themeColorMeta({ palette, mode }: Settings) {
  const c = THEME_COLOR[palette]
  if (mode !== 'system') return [{ name: 'theme-color', content: c[mode] }]
  return [
    { name: 'theme-color', content: c.light, media: '(prefers-color-scheme: light)' },
    { name: 'theme-color', content: c.dark, media: '(prefers-color-scheme: dark)' },
  ]
}
