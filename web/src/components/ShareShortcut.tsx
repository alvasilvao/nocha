// Settings → Phone & devices: the steps for an iPhone Shortcut in the share sheet. It opens Nocha's
// share page (routes/share.tsx) in Safari, so saving takes the same sign-in as everything else.
import { useEffect, useState, type ReactNode } from 'react'
import { CopyButton } from '#/components/CopyButton'
import { getShareAddress } from '#/functions/share'
import { failed } from '#/lib/notice'

export function ShareShortcut() {
  const [state, setState] = useState<Awaited<ReturnType<typeof getShareAddress>> | null>(null)
  useEffect(() => void getShareAddress().then(setState).catch(failed), [])
  if (!state) return null
  const url = state.address ? `${state.address}/share?text=` : null

  return (
    <div className="space-y-3 pt-3">
      <div>
        <div className="text-sm font-medium">Sharing from iPhone</div>
        <p className="text-sm text-muted-foreground">
          A Shortcut in the share sheet opens what you share in Nocha, where a tap saves it. Do these steps on the iPhone.
        </p>
      </div>
      {!url ? (
        <p className="text-sm text-muted-foreground">Add your phone above first: the Shortcut needs Nocha’s address.</p>
      ) : (
        <div className="max-w-lg space-y-3 rounded-lg border p-3 text-sm">
          <Step title="1. Make the shortcut">
            <li>Open Apple’s <b>Shortcuts</b> app and tap <b>+</b>.</li>
            <li>Tap the name at the top (<b>New Shortcut</b>), tap <b>Rename</b>, type <b>Nocha</b> and tap <b>Done</b> on the keyboard.</li>
          </Step>
          <Step title="2. Put it in the share sheet">
            <li>Tap the back arrow (or <b>Done</b>) until you see all your shortcuts.</li>
            <li>Press and hold the <b>Nocha</b> tile, tap <b>Details</b>, turn on <b>Show in Share Sheet</b>, then tap <b>Done</b>.</li>
            <li>Tap <b>•••</b> on the Nocha tile to edit it again. Tapping the rest of the tile runs it.</li>
          </Step>
          <Step title="3. Choose what it takes">
            <li>In the block at the top, <b>Receive … from Share Sheet</b>, tap the blue words after <b>Receive</b>.</li>
            <li>Tap <b>Clear</b>, turn on <b>Text</b> and <b>URLs</b>, nothing else, then tap <b>Done</b>.</li>
          </Step>
          <Step title="4. Get the text ready for an address">
            <li>Tap <b>Search Actions</b> at the bottom, type <b>url encode</b> and tap <b>URL Encode</b>.</li>
            <li>It should read <b>Encode Shortcut Input</b>. If the last words differ, tap them and choose <b>Shortcut Input</b>.</li>
          </Step>
          <Step title="5. Put Nocha’s address before it">
            <li>Tap <b>Search Actions</b>, type <b>text</b> and tap the action called <b>Text</b>.</li>
            <li>
              Copy this, then paste it in the empty box of the <b>Text</b> block:
              <div className="mt-1 space-y-1">
                <code className="block rounded bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]">{url}</code>
                <CopyButton text={url} label="Copy address" />
              </div>
            </li>
            <li>
              With the cursor right after the <b>=</b>, tap <b>URL Encoded Text</b> in the bar above the keyboard. No space between them.
            </li>
          </Step>
          <Step title="6. Open it">
            <li>Tap <b>Search Actions</b>, type <b>open urls</b> and tap <b>Open URLs</b>.</li>
            <li>It should read <b>Open Text</b>. If the last word differs, tap it and choose <b>Text</b>.</li>
            <li>Tap the back arrow (or <b>Done</b>).</li>
          </Step>
          <Step title="7. Try it">
            <li>In Safari, open any page, tap <b>Share</b>, scroll down and tap <b>Nocha</b>. Allow what iOS asks.</li>
            <li>Nocha opens in Safari. The first time, sign in with your passkey: Safari’s sign-in is separate from the home screen app’s.</li>
            <li>Tap where to save it: <b>Read later</b>, <b>Today</b> or <b>To-do</b>.</li>
          </Step>
          <Step title="8. Make it a favorite, so it’s at the top">
            <li>Tap <b>Share</b> again and scroll to the end of the share sheet (tap <b>View More</b> first if you see it).</li>
            <li>Tap <b>Edit Actions</b>, tap the green <b>+</b> beside <b>Nocha</b>, then tap <b>Done</b>.</li>
          </Step>
        </div>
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
