// Settings → Instructions: what Nocha's answers follow in my notes. Nocha's default until I change it.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Body, Group, Row } from '#/components/settings/parts'
import { Button } from '#/components/ui/button'
import { bringBackInstructions, changeInstructions, dropMyInstructions, getInstructions, keepMyInstructions } from '#/functions/instructions'
import type { Instructions as Loaded } from '#/functions/instructions'
import { failed } from '#/lib/notice'

export function Instructions() {
  const [now, setNow] = useState<Loaded | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const show = (i: Loaded) => {
    setNow(i)
    setText(i.text)
  }
  useEffect(() => {
    getInstructions().then(show, (e: unknown) => failed(e, 'Couldn’t read your instructions'))
  }, [])
  /** False when it failed: what's typed stays. */
  const run = async (job: () => Promise<Loaded>, orElse: string, then = show) => {
    setBusy(true)
    try {
      then(await job())
      return true
    } catch (e) {
      failed(e, orElse)
      return false
    } finally {
      setBusy(false)
    }
  }
  if (!now) return null

  const changed = text !== now.text
  const bringBack = () => run(() => bringBackInstructions(), 'Couldn’t bring yours back')
  const save = async () => {
    if (await run(() => changeInstructions({ data: { text, hash: now.hash } }), 'Couldn’t save them')) toast('Saved: the next answer follows them')
  }
  const reset = async () => {
    if (await run(() => dropMyInstructions({ data: now.hash }), 'Couldn’t reset them'))
      toast('Back to Nocha’s default', { action: { label: 'Undo', onClick: () => void bringBack() } })
  }

  return (
    <>
      {now.newDefault !== null && (
        <Group title="Nocha has a new default" about="You keep yours until you say otherwise. Copy what you like from the new one, or reset to it.">
          <Body>
            <details>
              <summary className="cursor-pointer text-sm">Show the new default</summary>
              <pre className="mt-2 max-h-96 overflow-auto font-sans text-sm whitespace-pre-wrap">{now.newDefault}</pre>
            </details>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              // What's typed and not saved stays.
              onClick={() => void run(() => keepMyInstructions(), 'Couldn’t do that', setNow)}
            >
              Keep mine
            </Button>
          </Body>
        </Group>
      )}
      <Group
        title={now.file ? 'Yours' : 'Nocha’s default'}
        about={now.file ? 'In place of Nocha’s default.' : 'It gets better with Nocha’s updates. Change it, and your text is used instead.'}
        note={
          <>
            {now.file ? (
              <>
                Kept in your notes folder, in <code>{now.file}</code>.{' '}
              </>
            ) : null}
            {now.also ? (
              <>
                <code>{now.also}</code> there is followed too.{' '}
              </>
            ) : null}
            Agents read this but can’t change it.
          </>
        }
      >
        <Body>
          <textarea
            aria-label="Instructions"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={22}
            maxLength={30_000}
            className="field w-full px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !changed || !text.trim()} onClick={() => void save()}>
              Save
            </Button>
            {changed && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setText(now.text)}>
                Cancel
              </Button>
            )}
            {now.file && !changed && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reset()}>
                Reset to default
              </Button>
            )}
          </div>
        </Body>
      </Group>
      {now.canRestore && (
        <Group>
          <Row label="Your earlier instructions" hint="Kept from before you went back to the default.">
            <Button size="sm" variant="outline" disabled={busy || changed} onClick={() => void bringBack()}>
              Use them again
            </Button>
          </Row>
        </Group>
      )}
    </>
  )
}
