// Settings → Phone & devices: the key and the steps for an iPhone Shortcut that sends to Nocha from the
// share sheet (routes/api/capture.ts). The key is shown only when it's made.
import { useEffect, useState, type ReactNode } from 'react'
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
              <p>
                Do this on the iPhone. You’ll go back and forth between Shortcuts and this page, copying one value at a time.
                The key is shown only here: if it’s gone when you come back, make a new one.
              </p>
              <Step title="1. Make the shortcut">
                <li>Open Apple’s <b>Shortcuts</b> app.</li>
                <li>Tap <b>+</b>. An empty shortcut opens.</li>
                <li>Tap the name at the top (<b>New Shortcut</b>), tap <b>Rename</b>, type <b>Nocha</b> and tap <b>Done</b> on the keyboard.</li>
              </Step>
              <Step title="2. Put it in the share sheet">
                <li>Tap the back arrow (or <b>Done</b>) until you see all your shortcuts.</li>
                <li>Press and hold the <b>Nocha</b> tile until a menu opens, and tap <b>Details</b>.</li>
                <li>Turn on <b>Show in Share Sheet</b>, then tap <b>Done</b>.</li>
                <li>Tap <b>•••</b> on the Nocha tile to edit it again. Tapping the rest of the tile runs it.</li>
              </Step>
              <Step title="3. Choose what it takes">
                <li>
                  There’s now a block at the top: <b>Receive … from Share Sheet</b>. Tap the blue words after <b>Receive</b>.
                </li>
                <li>
                  Tap <b>Clear</b> to turn everything off. Turn on <b>Text</b> and <b>URLs</b>, nothing else, then tap <b>Done</b>.
                </li>
                <li>Leave <b>If there’s no input</b> on <b>Continue</b>.</li>
              </Step>
              <Step title="4. Send it to Nocha">
                <li>
                  Tap <b>Search Actions</b> at the bottom, type <b>get contents</b> and tap <b>Get Contents of URL</b>.
                </li>
                <li>
                  Copy the address:
                  <Value text={url} label="Copy address" />
                </li>
                <li>
                  In Shortcuts, look at the block after <b>Get contents of</b>. If it says <b>Shortcut Input</b>, tap that and choose{' '}
                  <b>Clear</b>. Then tap the empty <b>URL</b> box and paste.
                </li>
                <li>Tap the round arrow beside the address to show more.</li>
                <li>Next to <b>Method</b>, tap <b>GET</b> and choose <b>POST</b>.</li>
                <li>Tap <b>Headers</b>, then <b>Add new header</b>.</li>
                <li>Under <b>Key</b>, type <b>Authorization</b>, spelled exactly like that.</li>
                <li>
                  Copy the key, then paste it in the box beside <b>Authorization</b>. It starts with <b>Bearer</b> and a space: keep both.
                  <Value text={`Bearer ${key}`} label="Copy key" />
                </li>
                <li>
                  Next to <b>Request Body</b>, leave <b>JSON</b>. Tap <b>Add new field</b> and choose <b>Text</b>.
                </li>
                <li>Under <b>Key</b>, type <b>text</b>, all lowercase.</li>
                <li>
                  Tap the box beside <b>text</b> and, in the bar above the keyboard, tap <b>Shortcut Input</b>. Don’t type the words. If it
                  isn’t there, tap <b>Select Variable</b>, then the blue <b>Shortcut Input</b> that appears above the block.
                </li>
              </Step>
              <Step title="5. Add the notification, so you see that it saved">
                <li>
                  Tap <b>Search Actions</b> again, type <b>notification</b> and tap <b>Show Notification</b>.
                </li>
                <li>
                  It goes under the other blocks and should read <b>Show notification Contents of URL</b>. If it says something else, tap
                  the words after <b>Show notification</b>, clear them and choose <b>Contents of URL</b>.
                </li>
                <li>Tap the back arrow (or <b>Done</b>). Don’t test with ▶: with nothing shared, it answers <b>Nothing to save</b>.</li>
              </Step>
              <Step title="6. Try it">
                <li>In Safari, open any page and tap <b>Share</b>.</li>
                <li>Scroll down the share sheet and tap <b>Nocha</b>. Allow what iOS asks.</li>
                <li>You should see <b>Saved to Read later</b>.</li>
              </Step>
              <Step title="7. Make it a favorite, so it’s at the top">
                <li>Tap <b>Share</b> again, and scroll to the end of the share sheet (tap <b>View More</b> first if you see it).</li>
                <li>Tap <b>Edit Actions</b>.</li>
                <li>Tap the green <b>+</b> beside <b>Nocha</b> to move it to <b>Favorites</b>, then tap <b>Done</b>.</li>
              </Step>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="font-medium">{title}</div>
      <ul className="list-disc space-y-2 pl-5">{children}</ul>
    </div>
  )
}

// A value to paste into Shortcuts, beside the step that asks for it.
function Value({ text, label }: { text: string; label: string }) {
  return (
    <div className="mt-1 space-y-1">
      <code className="block rounded bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]">{text}</code>
      <CopyButton text={text} label={label} />
    </div>
  )
}
