// Checklists (`- ( ) milk`): not to-dos; the editor's line changes and Enter; how a post shows them.
import { describe, expect, it } from 'vitest'
import { nextCheckItem, setBlock } from '#/lib/editor-blocks'
import { doneTarget, isEmptyItem } from '#/lib/task-lines'
import { renderMarkdown } from '#/server/markdown.server'
import { allTodos } from '#/server/todos.server'
import { vault } from './helpers'

describe('checklists', () => {
  it('are not to-dos', () => {
    vault({ Shop: '- ( ) milk\n- (x) eggs\n- [ ] call' })
    expect(allTodos().map((t) => t.text)).toEqual(['call'])
  })

  it('turn a line into each kind and back', () => {
    expect(setBlock('milk', 'check')).toBe('- ( ) milk')
    expect(setBlock('  - [x] milk', 'check')).toBe('  - ( ) milk')
    expect(setBlock('- ( ) milk', 'todo')).toBe('- [ ] milk')
    expect(setBlock('- ( ) milk', 'check', true)).toBe('milk')
    expect(setBlock('- milk', 'heading')).toBe('## milk')
    expect(setBlock('', 'bullet')).toBe('- ')
  })

  it('go on with Enter, and end from an empty item', () => {
    expect(nextCheckItem('- (x) milk')).toBe('- ( ) ')
    expect(nextCheckItem('  2. ( ) milk')).toBe('  3. ( ) ')
    expect(nextCheckItem('- ( ) ')).toBe('')
    expect(nextCheckItem('- milk (x)')).toBeNull()
  })

  it('gather the ticked at the end, and hide empty ones', () => {
    expect(doneTarget(['- (x) a', '- ( ) b'], 0)).toBe(1)
    expect(isEmptyItem('- ( ) ')).toBe(true)
  })

  it('show as boxes in a post; brackets elsewhere stay', () => {
    const html = renderMarkdown('- ( ) milk\n- (x) eggs\n\nsee (x) here')
    expect(html.match(/class="checklist"/g)).toHaveLength(2)
    expect(html).not.toContain('( ) milk')
    expect(html).toContain('see (x) here')
  })
})
