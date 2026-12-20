// The toast after the mic or the typed + added words (components/capture-toast.ts): what it says,
// and that Undo takes the line out (or says why not). sonner and the server call are stand-ins.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Opts = { icon?: string; action?: { label: string; onClick: () => unknown }; cancel?: { label: string; onClick: () => unknown } }
const shown = vi.hoisted(() => [] as { title: string; opts?: Opts }[])
const undo = vi.hoisted(() => ({ ok: true, calls: [] as unknown[] }))
vi.mock('sonner', () => ({ toast: (title: string, opts?: Opts) => shown.push({ title, opts }) }))
vi.mock('#/functions/voice', () => ({
  undoCapture: async (arg: unknown) => {
    undo.calls.push(arg)
    return { ok: undo.ok }
  },
}))

const { preview, toastCaptured } = await import('#/components/capture-toast')

beforeEach(() => {
  shown.length = 0
  undo.calls = []
  undo.ok = true
})

const opts = () => ({ icon: '🎤', open: vi.fn(), refresh: vi.fn() })

describe('toastCaptured', () => {
  it('a line in today: Open and Undo; Undo takes the line out and reloads', async () => {
    const o = opts()
    toastCaptured({ id: 'Daily/2026-12-15', line: '- 10:00 milk' }, 'milk', o)
    expect(shown[0]).toMatchObject({ title: 'Added to today', opts: { icon: '🎤', action: { label: 'Open' }, cancel: { label: 'Undo' } } })
    shown[0].opts!.action!.onClick()
    expect(o.open).toHaveBeenCalled()
    await shown[0].opts!.cancel!.onClick()
    expect(undo.calls).toEqual([{ data: { id: 'Daily/2026-12-15', line: '- 10:00 milk' } }])
    expect(o.refresh).toHaveBeenCalled()
    expect(shown[1].title).toBe('Removed from today')
  })

  it('says so when the line was changed since', async () => {
    undo.ok = false
    toastCaptured({ id: 'Daily/2026-12-15', line: '- 10:00 milk', task: true }, 'task milk', opts())
    expect(shown[0]).toMatchObject({ title: 'Added to To-do', opts: { icon: '✅', action: { label: 'Undo' } } })
    await shown[0].opts!.action!.onClick()
    expect(shown[1].title).toBe('It was changed since, so it stays')
  })

  it('names another day, and offers no Undo without a line', () => {
    toastCaptured({ id: 'Daily/2026-12-14' }, 'late', { ...opts(), day: '2026-12-14' })
    expect(shown[0].title).toBe('Added to 2026-12-14')
    expect(shown[0].opts!.cancel).toBeUndefined()
    toastCaptured({ id: 'Daily/2026-12-14', task: true }, 'late', { ...opts(), day: '2026-12-14' })
    expect(shown[1].title).toBe('Added to To-do (2026-12-14)')
    expect(shown[1].opts!.action).toBeUndefined()
  })
})

describe('preview', () => {
  it('keeps 80 characters', () => {
    expect(preview('short')).toBe('short')
    expect(preview('x'.repeat(100))).toBe('x'.repeat(80) + '…')
  })
})
