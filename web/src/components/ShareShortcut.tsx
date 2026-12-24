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
          <div className="space-y-1 rounded-md bg-muted p-3">
            <div className="font-medium">When you’re done, the shortcut has three blocks:</div>
            <ol className="list-decimal pl-5">
              <li>Receive <b>Text and URLs</b> from <b>Share Sheet</b></li>
              <li>URL <b>Encode Shortcut Input</b></li>
              <li>Open <b>Nocha’s address</b> followed by <b>URL Encoded Text</b></li>
            </ol>
          </div>
          <Step title="1. Make a shortcut called Nocha">
            <li>Open Apple’s <b>Shortcuts</b> app and tap <b>+</b>.</li>
            <li>Tap the name at the top (<b>New Shortcut</b>), tap <b>Rename</b>, type <b>Nocha</b> and tap <b>Done</b> on the keyboard.</li>
          </Step>
          <Step title="2. Put it in the share sheet">
            <li>Tap the back arrow (or <b>Done</b>) until you see all your shortcuts.</li>
            <li>Press and hold the <b>Nocha</b> tile and tap <b>Details</b>. Turn on <b>Show in Share Sheet</b>, then tap <b>Done</b>.</li>
            <li>Tap <b>•••</b> on the Nocha tile to open it again.</li>
          </Step>
          <Step title="3. First block: what it takes">
            <li>At the top it says <b>Receive … from Share Sheet</b>. Tap the blue words right after <b>Receive</b> (such as <b>Apps and 18 more</b>).</li>
            <li>Tap <b>Clear</b>. Then turn on <b>Text</b> and <b>URLs</b>, and tap <b>Done</b>.</li>
            <li>Check it: it must now say <b>Text and URLs</b>. If it says anything with <b>Apps</b> or <b>more</b>, do this step again.</li>
          </Step>
          <Step title="4. Second block: URL Encode">
            <li>Tap <b>Search Actions</b> at the bottom, type <b>url encode</b> and tap <b>URL Encode</b>.</li>
            <li>Check it: it says <b>URL Encode Shortcut Input</b>. Don’t paste anything here.</li>
          </Step>
          <Step title="5. Third block: Open URLs">
            <li>Tap <b>Search Actions</b>, type <b>open url</b> and tap <b>Open URLs</b>.</li>
            <li>If its box already says something, tap that and choose <b>Clear</b>.</li>
            <li>
              Copy Nocha’s address:
              <div className="mt-1 space-y-1">
                <code className="block rounded bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]">{url}</code>
                <CopyButton text={url} label="Copy address" />
              </div>
            </li>
            <li>Back in Shortcuts, tap the empty box after <b>Open</b> and paste.</li>
            <li>
              Don’t close the keyboard yet. With the cursor right after the <b>=</b>, tap <b>URL Encoded Text</b> in the bar above the
              keyboard. No space between them.
            </li>
            <li>Tap the back arrow (or <b>Done</b>).</li>
          </Step>
          <Step title="6. Try it">
            <li>In Safari, open any page and tap <b>Share</b>. Scroll down and tap <b>Nocha</b>, and allow what iOS asks.</li>
            <li>Nocha opens in Safari. The first time, sign in with your passkey, even if you already did in the home screen app.</li>
            <li>Tap where to save it: <b>Read later</b>, <b>Today</b> or <b>To-do</b>.</li>
          </Step>
          <Step title="7. Make it a favorite, so it’s at the top">
            <li>Tap <b>Share</b> again and scroll to the end (tap <b>View More</b> first if you see it).</li>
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
