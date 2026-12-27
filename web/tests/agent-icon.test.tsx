// @vitest-environment happy-dom
// The default agent's icon (components/AgentIcon.tsx): Nocha's own, in the palette; every other one is its emoji.
import './ui'
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { AgentIcon, PaletteContext, WithIcon } from '#/components/AgentIcon'
import { DEFAULT_AGENT } from '#/lib/dm'

it('draws Nocha’s own icon for the default agent, alone or before its name', () => {
  const { container } = render(
    <PaletteContext value="forest">
      <AgentIcon icon={DEFAULT_AGENT.icon} />
      <WithIcon text={`${DEFAULT_AGENT.icon} Nocha`} />
    </PaletteContext>,
  )
  expect([...container.querySelectorAll('img')].map((i) => i.getAttribute('src')!.split('?')[0])).toEqual(['/icons/icon-forest.svg', '/icons/icon-forest.svg'])
  expect(container.textContent).toBe(' Nocha')
})

it('leaves the others as they are', () => {
  const { container } = render(<><AgentIcon icon="🎓" /><WithIcon text="🎓 Tutor" /></>)
  expect(container.innerHTML).toBe('🎓🎓 Tutor')
})
