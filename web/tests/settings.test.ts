import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, PALETTES, STYLES, checkUpdate, cleanSettings, shownTabsOf, tabsOf } from '#/lib/settings'
import { PARTS } from '#/styles'

describe('style setting', () => {
  it('defaults to Default, and falls back to it for an unknown or retired style', () => {
    expect(DEFAULT_SETTINGS.style).toBe('default')
    expect(cleanSettings({}).style).toBe('default')
    expect(cleanSettings({ style: 'nope' }).style).toBe('default')
    expect(cleanSettings({ style: 'paper' }).style).toBe('default')
  })
  it('takes a known style and refuses others', () => {
    expect(checkUpdate({ style: 'default' })).toEqual({ style: 'default' })
    expect(() => checkUpdate({ style: 'nope' })).toThrow()
  })
  it('has a recipe for every style', () => {
    for (const s of STYLES) expect(PARTS[s.id]).toBeDefined()
  })
})

describe('palette setting', () => {
  it('defaults to Cream & cobalt, the first one offered, and keeps a chosen one', () => {
    expect(PALETTES[0].id).toBe('cobalt')
    expect(cleanSettings({}).palette).toBe('cobalt')
    expect(cleanSettings({ palette: 'nope' }).palette).toBe('cobalt')
    expect(cleanSettings({ palette: 'ink' }).palette).toBe('ink')
  })
  it('takes a palette that is gone as the nearest of the ones offered', () => {
    const old = { graphite: 'ink', ocean: 'white', ember: 'coral', rose: 'coral', forest: 'pine' }
    for (const [was, now] of Object.entries(old)) {
      expect(cleanSettings({ palette: was }).palette).toBe(now)
      expect(checkUpdate({ palette: was })).toEqual({ palette: now })
    }
    expect(cleanSettings({ palette: 'toString' }).palette).toBe('cobalt')
  })
})

describe('tab order setting', () => {
  it('defaults to Home, Journal, Projects, Agents, Calendar, To-do, Read later, Search', () => {
    expect(tabsOf(cleanSettings({})).map((t) => t.path)).toEqual(['/', '/channels/journal', '/projects', '/agents', '/calendar', '/todo', '/later', '/search'])
  })
  it('keeps a reordering of every tab', () => {
    const order = 'search,home,later,agents,projects,calendar,todo,journal'
    expect(checkUpdate({ tabOrder: order })).toEqual({ tabOrder: order })
    expect(tabsOf(cleanSettings({ tabOrder: order })).map((t) => t.id)).toEqual(order.split(','))
  })
  it('reads an order saved before Journal, Projects and Agents with them after Home', () => {
    const old = 'search,home,later,calendar,todo'
    expect(cleanSettings({ tabOrder: old }).tabOrder).toBe('search,home,journal,projects,agents,later,calendar,todo')
    expect(tabsOf({ tabOrder: old }).map((t) => t.id)).toEqual(['search', 'home', 'journal', 'projects', 'agents', 'later', 'calendar', 'todo'])
    // One saved with Agents keeps it where it was put.
    expect(cleanSettings({ tabOrder: 'home,calendar,todo,later,search,agents' }).tabOrder).toBe('home,journal,projects,calendar,todo,later,search,agents')
    // A new save must have every tab.
    expect(() => checkUpdate({ tabOrder: old })).toThrow()
  })
  it('refuses a tab missing, twice, or unknown', () => {
    for (const bad of ['home,calendar,todo,later', 'home,agents,home,calendar,todo,later', 'home,agents,calendar,todo,later,nope', 'home,agents,calendar,todo,later,search,home', 3]) {
      expect(() => checkUpdate({ tabOrder: bad })).toThrow()
      expect(cleanSettings({ tabOrder: bad }).tabOrder).toBe(DEFAULT_SETTINGS.tabOrder)
    }
  })
  it('takes any tab but Home out of the bar, its place in the order kept', () => {
    expect(checkUpdate({ tabsOff: 'journal,todo' })).toEqual({ tabsOff: 'journal,todo' })
    expect(shownTabsOf(cleanSettings({ tabsOff: 'journal,todo' })).map((t) => t.id)).toEqual(['home', 'projects', 'agents', 'calendar', 'later', 'search'])
    expect(tabsOf(cleanSettings({ tabsOff: 'journal' })).map((t) => t.id)[1]).toBe('journal')
    expect(checkUpdate({ tabsOff: '' })).toEqual({ tabsOff: '' })
    for (const bad of ['home', 'nope', 'todo,todo', 3]) {
      expect(() => checkUpdate({ tabsOff: bad })).toThrow()
      expect(cleanSettings({ tabsOff: bad }).tabsOff).toBe('')
    }
  })
})
