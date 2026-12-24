// Settings → Phone & devices: the key and the steps for an iPhone Shortcut that sends to Nocha from the
// share sheet (routes/api/capture.ts). The key is shown only when it's made.
import { useEffect, useState } from 'react'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { dropCaptureKey, getCapture, newCaptureKey } from '#/functions/capture'
import { failed } from '#/lib/notice'

export function CaptureKey() {
  const [state, setState] = useState<Awaited<ReturnType<typeof getCapture>> | null>(null)
  const [key, setKey] = useState('')
  const load = () => getCapture().then(setState).catch(failed)
  useEffect(() => void load(), [])
  if (!state) return null

  const make = () => newCaptureKey().then((r) => (setKey(r.key), load())).catch(failed)
  const drop = () => dropCaptureKey().then(() => (setKey(''), load())).catch(failed)
  const url = state.address ? `${state.address}/api/capture` : null
  const values = [
    ['Address', url],
    ['Header Authorization', key && `Bearer ${key}`],
  ] as const

  return (
    <div className="space-y-3 pt-3">
      <div>
        <div className="text-sm font-medium">Sharing from iPhone</div>
        <p className="text-sm text-muted-foreground">
          A Shortcut in the share sheet sends to Nocha. Its key can only add, never read.
        </p>
      </div>
      {!url ? (
        <p className="text-sm text-muted-foreground">Add your phone above first: the Shortcut needs Nocha’s address.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => void make()}>
              {state.made ? 'Make a new key' : 'Make a key'}
            </Button>
            {state.made && (
              <>
                <Button size="sm" variant="ghost" onClick={() => void drop()}>
                  Turn off
                </Button>
                <span className="text-xs text-muted-foreground">Made {new Date(state.made).toLocaleDateString('en-GB')}. A new one stops the old.</span>
              </>
            )}
          </div>
          {key && (
            <div className="max-w-lg space-y-3 rounded-lg border p-3 text-sm">
              <p>Copy these now: the key isn’t shown again.</p>
              {values.map(([name, value]) => (
                <div key={name} className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">{name}</div>
                  <code className="block rounded bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]">{value}</code>
                  <CopyButton text={value!} label="Copy" />
                </div>
              ))}
              <ol className="list-decimal space-y-1 pl-5">
                <li>In Shortcuts, make a new shortcut called Nocha.</li>
                <li>In its ⓘ details, turn on Show in Share Sheet, for Text and URLs only.</li>
                <li>Add Get Contents of URL, with the address. Method: POST.</li>
                <li>Add the header Authorization, with the value above.</li>
                <li>Request Body: JSON, with a text field named text, set to Shortcut Input.</li>
                <li>Add Show Notification, with Contents of URL.</li>
              </ol>
            </div>
          )}
        </>
      )}
    </div>
  )
}
