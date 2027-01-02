// @vitest-environment happy-dom
// Jotting something down (components/CaptureButton.tsx), typed or spoken: where the words go, and that none
// are lost when the live text, the saving or the connection fails. The microphone, the live text and the
// browser's database are stand-ins.
import { root, router, server, toast } from './ui'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ymd } from '#/lib/dates'
import { isUnavailable } from '#/lib/errors'
import type { Pending } from '#/lib/voice-queue'

const store = vi.hoisted(() => ({ all: new Map<number, Record<string, unknown>>(), next: 1, broken: false }))
vi.mock('#/lib/idb', () => ({
  idbStore: () => async (_m: string, f: (s: unknown) => unknown) => {
    if (store.broken) throw new Error('private mode')
    return f({
      getAll: () => [...store.all.values()].map((o) => ({ ...o })),
      delete: (id: number) => void store.all.delete(id),
      put: (o: { id: number }) => void store.all.set(o.id, o),
      add: (o: object) => (store.all.set(store.next, { ...o, id: store.next }), store.next++),
    })
  },
}))
const mic = vi.hoisted(() => ({ wav: new Blob([new Uint8Array(60_000)]), start: vi.fn(), cancel: vi.fn(), postWav: vi.fn() }))
vi.mock('#/lib/recorder', async (real) => ({ ...(await real<object>()), startRecording: mic.start, postWav: mic.postWav }))
/** The live text: its words at the end, or why it failed. */
const live = vi.hoisted(() => ({ words: '', failed: null as string | null, endFails: false, partial: (_: string) => {}, mode: '', cancelled: 0 }))
vi.mock('#/lib/live', () => ({
  NO_LIVE: 'no live text',
  LiveStream: class {
    constructor(mode: string, onPartial: (t: string) => void) {
      live.mode = mode
      live.partial = onPartial
    }
    get failed() {
      return live.failed
    }
    push() {}
    end = async () => {
      if (live.endFails) throw new Error('stream lost')
      return live.words
    }
    cancel = () => void live.cancelled++
  },
}))
const { CaptureButton } = await import('#/components/CaptureButton')
const { openCapture } = await import('#/lib/open-capture')
const { setKeptText, keptText } = await import('#/lib/kept-text')

const OFFLINE = new TypeError('Failed to fetch')
const offlineWav = () => Object.assign(new TypeError('Failed to fetch'), { status: 0 })
const waiting = () => [...store.all.values()] as Pending[]
const saved = { id: `Daily/${ymd(new Date())}`, line: '- 10:00 milk' }

beforeEach(() => {
  store.all.clear()
  store.broken = false
  Object.assign(live, { words: 'spoken words', failed: null, endFails: false, cancelled: 0 })
  Object.assign(mic, { wav: new Blob([new Uint8Array(60_000)]) })
  mic.cancel.mockReset()
  mic.postWav.mockReset().mockResolvedValue({ ...saved, text: 'from the file' })
  mic.start.mockReset().mockImplementation(async () => ({ startedAt: Date.now(), level: () => 0, stop: () => mic.wav, cancel: mic.cancel }))
  server.saveCapture.mockResolvedValue(saved)
  setKeptText('capture', '')
})

const editor = () => ({ markInsert: vi.fn(), insertAtMark: vi.fn(), clearMark: vi.fn(), setText: vi.fn(), focus: vi.fn(), setPartial: vi.fn() })
const target = (current: ReturnType<typeof editor> | null) => ({ id: 'Trips/Oslo', title: 'Oslo', note: true, editor: { current } })
type Target = React.ComponentProps<typeof CaptureButton>['target']
const show = (props: Partial<React.ComponentProps<typeof CaptureButton>> = {}) => render(<CaptureButton target={null} {...props} />)
const dialog = async () => within(await screen.findByRole('dialog'))
const press = async (name: string) => fireEvent.click((await dialog()).getByRole('button', { name }))
const box = async () => (await dialog()).getByRole<HTMLTextAreaElement>('textbox')
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const agents = () => {
  root.channels = [
    { id: 'dm-tutor', dm: { label: 'Tutor', icon: '🎓' } },
    { id: 'news', dm: null },
    { id: 'dm-chef', dm: { label: 'Chef', icon: '🍳' } },
    { id: 'dm-nocha', dm: { label: 'nocha', icon: '🟧' } },
  ]
}
const openDms = async () => {
  fireEvent.keyDown((await dialog()).getByRole('button', { name: 'DM an agent' }), { key: 'Enter' })
  await screen.findByRole('menu')
}
/** Opens the box and types. */
async function write(text: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Write/ }))
  fireEvent.change(await box(), { target: { value: text } })
}
/** Starts recording, and waits until it does. */
async function speak(name: RegExp = /^Voice/) {
  fireEvent.click(screen.getByRole('button', { name }))
  await (await dialog()).findByText('Voice note')
  await waitFor(async () => expect((await dialog()).getByRole<HTMLButtonElement>('button', { name: 'Type instead' }).disabled).toBe(false))
}

describe('typed', () => {
  it('goes in today, and the sheet closes at once', async () => {
    show({ compose: true })
    await write('  milk  ')
    await press('Add to today')
    await closed()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Added to today', expect.anything()))
    expect(server.saveCapture).toHaveBeenCalledExactlyOnceWith({ data: { to: 'today', text: 'milk', at: expect.any(Number), key: expect.any(String) } })
    expect(waiting()).toEqual([])
    expect(keptText('capture')).toBe('')
  })

  it('as a task', async () => {
    show({ compose: true })
    await write('milk')
    await press('Save as a task')
    await waitFor(() => expect(server.saveCapture.mock.lastCall![0].data).toMatchObject({ to: 'task', text: 'milk' }))
  })

  it('to the only agent: its thread opens; no DM where nothing answers', async () => {
    server.ask.mockResolvedValue({ id: 41, error: null })
    const { rerender } = show({ compose: true })
    await write('why?')
    await press('DM nocha')
    await waitFor(() => expect(router.history.push).toHaveBeenCalledWith(expect.stringMatching(/\/41$/), expect.anything()))
    expect(server.ask).toHaveBeenCalledExactlyOnceWith({ data: { text: 'why?', channel: 'dm-nocha', key: expect.any(String) } })
    root.runner = false
    rerender(<CaptureButton target={null} compose />)
    await write('why?')
    expect((await dialog()).queryByRole('button', { name: /^DM/ })).toBeNull()
  })

  it('DM lists the agents, Nocha first, and a tap on one sends it there', async () => {
    agents()
    server.ask.mockResolvedValue({ id: 41, error: null })
    show({ compose: true })
    await write('why?')
    await openDms()
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['nocha', '🍳Chef', '🎓Tutor'])
    expect(server.ask).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Tutor' }))
    await closed()
    await waitFor(() => expect(server.ask).toHaveBeenCalledExactlyOnceWith({ data: { text: 'why?', channel: 'dm-tutor', key: expect.any(String) } }))
    await waitFor(() => expect(router.history.push).toHaveBeenCalledWith(expect.stringMatching(/\/41$/), expect.anything()))
  })

  it('a question kept from before the DM button still goes to Nocha', async () => {
    server.ask.mockResolvedValue({ id: 41, error: null })
    store.all.set(1, { id: 1, key: 'old', text: 'why?', to: 'claude', at: 1 })
    show({ compose: true })
    await waitFor(() => expect(server.ask).toHaveBeenCalledExactlyOnceWith({ data: { text: 'why?', channel: 'dm-nocha', key: 'old' } }))
  })

  it('offline, it waits here and goes when the connection is back, with the same key', async () => {
    server.saveCapture.mockRejectedValueOnce(OFFLINE)
    show({ compose: true })
    await write('milk')
    await press('Add to today')
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('Your note is kept'), expect.anything()))
    expect(waiting()).toMatchObject([{ text: 'milk', to: 'today' }])
    expect(screen.getByRole('button', { name: /1 waiting to send/ })).toBeTruthy()
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(waiting()).toEqual([]))
    const keys = server.saveCapture.mock.calls.map((c) => c[0].data.key)
    expect(keys).toEqual([keys[0], keys[0]])
  })

  it('opening another page retries a waiting note without announcing it again offline', async () => {
    store.all.set(1, { id: 1, key: 'saved', text: 'milk', to: 'today', at: Date.now() })
    server.saveCapture.mockRejectedValueOnce(OFFLINE)
    show({ compose: true })
    await waitFor(() => expect(server.saveCapture).toHaveBeenCalledOnce())
    expect(waiting()).toHaveLength(1)
    expect(toast).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('refused, the words are back in the box, ahead of what’s typed since', async () => {
    server.saveCapture.mockRejectedValue(new Error('disk full'))
    show({ compose: true })
    await write('milk')
    await press('Add to today')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Couldn’t save it: disk full. The text is back in the box.'))
    expect(keptText('capture')).toBe('milk')
    expect(waiting()).toEqual([])
  })

  it('without the browser’s database it’s sent directly', async () => {
    store.broken = true
    server.saveCapture.mockResolvedValueOnce(saved).mockRejectedValueOnce(OFFLINE)
    show({ compose: true })
    await write('milk')
    await press('Add to today')
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Added to today', expect.anything()))
    await write('bread')
    await press('Add to today')
    await waitFor(() => expect(keptText('capture')).toBe('bread'))
  })

  it('closed without saving, it stays for next time', async () => {
    show({ compose: true })
    await write('half a tho')
    await press('Close')
    await closed()
    fireEvent.click(screen.getByRole('button', { name: /^Write/ }))
    expect((await box()).value).toBe('half a tho')
  })

  it('the + key opens it, but not in a text box or with a dialog open', async () => {
    const { unmount } = render(<div role="dialog">other</div>)
    render(<input aria-label="other" />)
    show({ compose: true })
    fireEvent.keyDown(screen.getByLabelText('other'), { key: '+' })
    fireEvent.keyDown(document.body, { key: '+' })
    expect(screen.queryByText('Add a note')).toBeNull()
    unmount()
    fireEvent.keyDown(document.body, { key: '+' })
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('asked for from elsewhere: Write opens it, Speak records and again saves; not over another dialog', async () => {
    const { unmount } = render(<div role="dialog">other</div>)
    show({ compose: true })
    act(() => openCapture('speak'))
    expect(mic.start).not.toHaveBeenCalled()
    unmount()
    act(() => openCapture('write'))
    fireEvent.change(await box(), { target: { value: 'milk' } })
    act(() => openCapture('speak'))
    await (await dialog()).findByText('Voice note')
    await waitFor(async () => expect((await dialog()).getByRole<HTMLButtonElement>('button', { name: 'Type instead' }).disabled).toBe(false))
    act(() => openCapture('speak'))
    await closed()
    await waitFor(() => expect(server.saveCapture.mock.lastCall![0].data).toMatchObject({ to: 'today', text: 'milk spoken words' }))
    expect(mic.start).toHaveBeenCalledTimes(1)
  })

  it('no voice key: the box without a mic, and no mic button', async () => {
    root.voice = false
    const { unmount } = show()
    expect(screen.queryByRole('button')).toBeNull()
    unmount()
    show({ compose: true })
    await write('milk')
    expect((await dialog()).queryByRole('button', { name: 'Speak' })).toBeNull()
  })
})

describe('into the editor on screen', () => {
  it('goes at its cursor, marked as the sheet opened', async () => {
    const e = editor()
    show({ compose: true, target: target(e) as unknown as Target })
    await write('milk')
    expect(e.markInsert).toHaveBeenCalledOnce()
    // Which note: with its folder, as one named by its date reads as the day's.
    expect((await dialog()).getByText('Trips / Oslo')).toBeTruthy()
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenCalledExactlyOnceWith('milk'))
    expect(server.saveCapture).not.toHaveBeenCalled()
  })

  it('today’s own note: with its time, typed or spoken, as Today writes it', async () => {
    const e = editor()
    const id = `Daily/${ymd(new Date())}`
    show({ compose: true, target: { ...target(e), id } as unknown as Target })
    await write('milk\nand bread')
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenLastCalledWith(expect.stringMatching(/^- \d\d:\d\d milk and bread$/)))
    show({ target: { ...target(e), id } as unknown as Target })
    await speak()
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenLastCalledWith(expect.stringMatching(/^- \d\d:\d\d spoken words$/)))
  })

  it('a to-do word makes it a to-do in today’s own note only', async () => {
    const e = editor()
    const { unmount } = show({ compose: true, target: { ...target(e), id: `Daily/${ymd(new Date())}` } as unknown as Target })
    await write('Task: buy milk')
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenLastCalledWith('- [ ] Buy milk'))
    unmount()
    show({ compose: true, target: target(e) as unknown as Target })
    await write('Task: buy milk')
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenLastCalledWith('Task: buy milk'))
  })

  it('sent to today instead, its mark goes', async () => {
    const e = editor()
    show({ compose: true, target: target(e) as unknown as Target })
    await write('milk')
    await press('Add to today')
    await waitFor(() => expect(server.saveCapture).toHaveBeenCalled())
    expect(e.clearMark).toHaveBeenCalled()
    expect(e.insertAtMark).not.toHaveBeenCalled()
  })

  it('gone meanwhile: at the end of its note; offline too, it waits for that note', async () => {
    server.appendDictation.mockResolvedValueOnce({ id: 'Trips/Oslo' }).mockRejectedValue(OFFLINE)
    show({ compose: true, target: target(null) as unknown as Target })
    await write('milk')
    await press('Write in this note')
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Added to the end of “Oslo”', expect.anything()))
    expect(server.appendDictation.mock.lastCall![0].data).toMatchObject({ id: 'Trips/Oslo', text: 'milk' })
    await write('bread')
    await press('Write in this note')
    await waitFor(() => expect(waiting()).toMatchObject([{ text: 'bread', to: 'append', noteId: 'Trips/Oslo' }]))
    await waitFor(() => expect(toast).toHaveBeenLastCalledWith(expect.stringContaining('The words for “Oslo” are kept'), expect.anything()))
    expect(keptText('capture')).toBe('')
  })

  it('its note gone and its editor too: the words go to today’s', async () => {
    server.appendDictation.mockRejectedValue(new Error('No such note'))
    show({ target: target(null) as unknown as Target })
    await speak()
    await press('Write in this note')
    await waitFor(() => expect(server.saveCapture).toHaveBeenCalled())
    expect(server.saveCapture.mock.lastCall![0].data).toMatchObject({ text: 'spoken words' })
    await waitFor(() => expect(waiting()).toEqual([]))
  })

  it('signed out meanwhile: the words wait', async () => {
    server.appendDictation.mockRejectedValue(new Error('NOCHA_SIGNED_OUT'))
    show({ target: target(null) as unknown as Target })
    await speak()
    await press('Write in this note')
    await waitFor(() => expect(waiting().filter((p) => !p.held)).toMatchObject([{ text: 'spoken words', noteId: 'Trips/Oslo' }]))
    expect(server.saveCapture).not.toHaveBeenCalled()
  })

  it('spoken: the live words go in', async () => {
    const e = editor()
    show({ target: target(e) as unknown as Target })
    await speak()
    expect(live.mode).toBe('note')
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenCalledExactlyOnceWith('spoken words'))
    await waitFor(() => expect(waiting()).toEqual([]))
  })

  it('spoken, the live text lost: written out from the recording; offline, the recording waits for its note', async () => {
    live.endFails = true
    mic.postWav.mockResolvedValueOnce({ text: 'written out' }).mockRejectedValue(offlineWav())
    const e = editor()
    show({ target: target(e) as unknown as Target })
    await speak()
    await press('Write in this note')
    await waitFor(() => expect(e.insertAtMark).toHaveBeenCalledExactlyOnceWith('written out'))
    expect(mic.postWav.mock.calls[0][0]).toBe('/api/voice/transcribe')
    await speak()
    await press('Write in this note')
    await waitFor(() => expect(waiting()).toMatchObject([{ wav: mic.wav, to: 'append', noteId: 'Trips/Oslo' }]))
    expect(waiting()[0].held).toBeUndefined()
    expect(e.clearMark).toHaveBeenCalled()
  })
})

describe('spoken', () => {
  it('shows the words as they come and saves them; the recording kept meanwhile goes', async () => {
    let done = (_: unknown) => {}
    server.saveCapture.mockReturnValue(new Promise((r) => (done = r)))
    show()
    await speak()
    act(() => live.partial('spoken wo'))
    expect((await box()).value).toBe('spoken wo')
    await press('Add to today')
    await closed()
    await waitFor(() => expect(server.saveCapture).toHaveBeenCalled())
    expect(waiting()).toMatchObject([{ wav: mic.wav, held: expect.any(String) }])
    expect(server.saveCapture.mock.lastCall![0].data).toMatchObject({ to: 'today', text: 'spoken words', key: waiting()[0].key })
    await act(async () => done(saved))
    await waitFor(() => expect(waiting()).toEqual([]))
    expect(mic.postWav).not.toHaveBeenCalled()
  })

  it.each([
    ['never came', () => (live.failed = 'no live text')],
    ['is lost at the end', () => (live.endFails = true)],
    ['couldn’t be saved', () => server.saveCapture.mockRejectedValue(new Error('no'))],
  ])('the live text %s: the recording is sent', async (_why, breakIt) => {
    breakIt()
    show()
    await speak()
    await press('Save as a task')
    await waitFor(() => expect(mic.postWav).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/api\/voice\/capture\?to=task&at=\d+&key=/), mic.wav))
    await waitFor(() => expect(waiting()).toEqual([]))
  })

  it('to an agent: recording goes on while picking; then the words, or the recording, go to its DM', async () => {
    agents()
    server.ask.mockResolvedValueOnce({ id: 41, error: null }).mockRejectedValue(OFFLINE)
    show()
    await speak()
    await openDms()
    expect(screen.getByText('Voice note')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Tutor' }))
    await waitFor(() => expect(server.ask).toHaveBeenCalledExactlyOnceWith({ data: { text: 'spoken words', channel: 'dm-tutor', key: expect.any(String) } }))
    await closed()
    await speak()
    await openDms()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Tutor' }))
    await waitFor(() => expect(mic.postWav).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\?to=dm-tutor&at=/), mic.wav))
  })

  it('saved twice at most once: the recording goes with the words’ key', async () => {
    server.saveCapture.mockRejectedValue(OFFLINE)
    show()
    await speak()
    await press('Add to today')
    await waitFor(() => expect(mic.postWav).toHaveBeenCalled())
    expect(mic.postWav.mock.calls[0][0]).toContain(`key=${server.saveCapture.mock.calls[0][0].data.key}`)
  })

  it('offline, the recording waits here', async () => {
    live.failed = 'offline'
    mic.postWav.mockRejectedValue(offlineWav())
    show()
    await speak()
    await press('Add to today')
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('The recording is kept'), expect.anything()))
    expect(toast.error).not.toHaveBeenCalled()
    expect(waiting()).toMatchObject([{ wav: mic.wav, to: 'today' }])
  })

  it('one Nocha won’t ever take is dropped, saying so', async () => {
    live.failed = 'offline'
    mic.postWav.mockRejectedValue(Object.assign(new Error('not a WAV'), { status: 415 }))
    show()
    await speak()
    await press('Add to today')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A recording couldn’t be used: not a WAV'))
    expect(waiting()).toEqual([])
  })

  it('after typed words, joined; the typed ones go alone when it can’t be written out here', async () => {
    show({ compose: true })
    await write('Buy')
    await press('Speak')
    await waitFor(async () => expect((await dialog()).getByRole<HTMLButtonElement>('button', { name: 'Type instead' }).disabled).toBe(false))
    await press('Add to today')
    await waitFor(() => expect(server.saveCapture.mock.lastCall![0].data.text).toBe('Buy spoken words'))
    await closed()
    live.endFails = true
    await write('Buy')
    await press('Speak')
    await waitFor(async () => expect((await dialog()).getByRole<HTMLButtonElement>('button', { name: 'Type instead' }).disabled).toBe(false))
    await press('Add to today')
    await waitFor(() => expect(mic.postWav).toHaveBeenCalled())
    await waitFor(() => expect(server.saveCapture.mock.lastCall![0].data.text).toBe('Buy'))
  })

  it('too short, or nothing said: says so, saves nothing', async () => {
    mic.wav = new Blob(['x'])
    show()
    await speak()
    await press('Add to today')
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Didn’t catch anything', expect.anything()))
    mic.wav = new Blob([new Uint8Array(60_000)])
    live.words = ' '
    await speak()
    await press('Add to today')
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(2))
    expect(server.saveCapture).not.toHaveBeenCalled()
    await waitFor(() => expect(waiting()).toEqual([]))
  })

  it('Type instead puts the words in the box', async () => {
    show({ compose: true })
    await write('Buy')
    await press('Speak')
    await waitFor(async () => expect((await dialog()).getByRole<HTMLButtonElement>('button', { name: 'Type instead' }).disabled).toBe(false))
    await press('Type instead')
    await waitFor(async () => expect((await box()).value).toBe('Buy spoken words'))
    expect(server.saveCapture).not.toHaveBeenCalled()
    await waitFor(() => expect(waiting()).toEqual([]))
  })

  it('Type instead focuses the box in the tap itself, or iOS keeps the keyboard down', async () => {
    show()
    await speak()
    const [d, ta] = [await dialog(), await box()]
    expect(ta.readOnly).toBe(true)
    let editable = false
    ta.addEventListener('focus', () => (editable = !ta.readOnly))
    fireEvent.click(d.getByRole('button', { name: 'Type instead' }))
    // Straight after the tap, before the words are written out.
    expect(document.activeElement).toBe(ta)
    expect(editable).toBe(true)
    await waitFor(() => expect(ta.value).toBe('spoken words'))
    expect(document.activeElement).toBe(ta)
  })

  it('Type instead with nothing to write it out: the recording is kept, for today', async () => {
    live.endFails = true
    mic.postWav.mockRejectedValue(offlineWav())
    show()
    await speak()
    await press('Type instead')
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('The recording is kept and goes to today'), expect.anything()))
    await waitFor(() => expect(waiting()).toMatchObject([{ wav: mic.wav, to: 'today' }]))
  })

  it('cancelled, it’s thrown away; what was typed stays in the box', async () => {
    show({ compose: true })
    await write('Buy')
    await press('Speak')
    await waitFor(async () => expect((await dialog()).getByRole<HTMLButtonElement>('button', { name: 'Type instead' }).disabled).toBe(false))
    await press('Cancel recording')
    expect(mic.cancel).toHaveBeenCalledOnce()
    expect(live.cancelled).toBe(1)
    expect((await box()).value).toBe('Buy')
    expect(waiting()).toEqual([])
  })

  it('the app in the background, or the button gone: kept and sent as a recording', async () => {
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const { unmount } = show()
    await speak()
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(mic.postWav).toHaveBeenCalledOnce())
    hidden.mockRestore()
    await closed()
    await speak()
    unmount()
    await waitFor(() => expect(mic.postWav).toHaveBeenCalledTimes(2))
    expect(server.saveCapture).not.toHaveBeenCalled()
  })

  it('no microphone: says why; from the box, it stays open to type', async () => {
    mic.start.mockRejectedValue(new Error('Microphone blocked'))
    const { unmount } = show()
    fireEvent.click(screen.getByRole('button', { name: /^Voice/ }))
    expect(await (await dialog()).findByText('Microphone blocked')).toBeTruthy()
    unmount()
    show({ compose: true })
    await write('Buy')
    await press('Speak')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Microphone blocked', expect.anything()))
    expect((await box()).value).toBe('Buy')
  })
})

it('every + shows the same count, whichever one sent', async () => {
  server.saveCapture.mockRejectedValueOnce(OFFLINE)
  show({ compose: true })
  show({ compose: true, floating: true })
  fireEvent.click(screen.getAllByRole('button', { name: /^Write/ })[0])
  fireEvent.change(await box(), { target: { value: 'milk' } })
  await press('Add to today')
  await closed()
  await waitFor(() => expect(screen.getAllByRole('button', { name: /1 waiting to send/ })).toHaveLength(2))
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(waiting()).toEqual([]))
  await waitFor(() => expect(screen.queryAllByRole('button', { name: /waiting to send/ })).toEqual([]))
})

it('sending a recording with no connection is offline, not an error', async () => {
  const { postWav } = await vi.importActual<typeof import('#/lib/recorder')>('#/lib/recorder')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  const e = await postWav('/api/voice/capture', mic.wav).catch((x: unknown) => x)
  vi.unstubAllGlobals()
  expect(isUnavailable(e)).toBe(true)
  expect(e).toMatchObject({ status: 0 })
})

it('what waited from before goes out on opening Nocha, oldest first', async () => {
  store.all.set(1, { id: 1, text: 'second', to: 'today', at: 2, key: 'b' })
  store.all.set(2, { id: 2, text: 'first', to: 'note', at: 1, key: 'a' })
  store.all.set(3, { id: 3, text: 'for a note', to: 'append', noteId: 'Gone', title: 'Gone', at: 3, key: 'c' })
  server.appendDictation.mockRejectedValue(new Error('No such note'))
  show()
  await waitFor(() => expect(waiting()).toEqual([]))
  expect(server.saveCapture.mock.calls.map((c) => c[0].data.text)).toEqual(['first', 'second', 'for a note'])
  expect(toast).toHaveBeenLastCalledWith('The note was gone: added to today', expect.anything())
})
