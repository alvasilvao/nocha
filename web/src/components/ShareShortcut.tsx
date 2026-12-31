// Settings → Phone & devices: the steps for an iPhone Shortcut in the share sheet. It opens Nocha's
// share page (routes/share.tsx) in Safari, so saving takes the same sign-in as everything else.
import { useEffect, useState, type ReactNode } from 'react'
import { CopyButton } from '#/components/CopyButton'
import { getShareAddress } from '#/functions/share'
import { backgroundFailed } from '#/lib/notice'

export function ShareShortcut() {
  const [state, setState] = useState<Awaited<ReturnType<typeof getShareAddress>> | null>(null)
  useEffect(() => void getShareAddress().then(setState).catch(backgroundFailed), [])
  if (!state) return null
  if (!state.address) return <p className="text-muted-foreground">Add your phone above first: the Shortcut needs Nocha’s address.</p>
  const url = `${state.address}/share#text=`

  return (
    <>
      <p className="text-muted-foreground">A Shortcut in the share sheet. Do these steps on the iPhone.</p>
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
        <li>In <b>Receive … from Share Sheet</b>, tap the blue words after <b>Receive</b>.</li>
        <li>Tap <b>Clear</b>, turn on <b>Text</b> and <b>URLs</b>, then tap <b>Done</b>.</li>
        <li>It should now say <b>Text and URLs</b>.</li>
      </Step>
      <Step title="4. Second block: URL Encode">
        <li>Tap <b>Search Actions</b> at the bottom, type <b>url encode</b> and tap <b>URL Encode</b>.</li>
        <li>It should say <b>URL Encode Shortcut Input</b>. Paste nothing here.</li>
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
      <Step title="6. Share a page">
        <li>In Safari, open any page and tap <b>Share</b>. Scroll down and tap <b>Nocha</b>, and allow what iOS asks.</li>
        <li>Nocha opens in Safari. The first time, sign in with your passkey, even if you already did in the home screen app.</li>
        <li>Tap <b>Read later</b>, which also adds it to today’s note, or <b>Task</b>.</li>
      </Step>
      <Step title="7. Share highlighted text">
        <li>In Safari, touch and hold a word, then drag the handles to select the passage.</li>
        <li>Tap <b>Share</b> in the menu beside the selection, then tap <b>Nocha</b>. Use the menu arrow to see more actions if needed.</li>
        <li>Review the passage in Nocha. Tap <b>Today</b> to add it to today’s note, or <b>Task</b> to create a to-do.</li>
      </Step>
      <Step title="8. Make it a favorite, so it’s at the top">
        <li>Tap <b>Share</b> again and scroll to the end (tap <b>View More</b> first if you see it).</li>
        <li>Tap <b>Edit Actions</b>, tap the green <b>+</b> beside <b>Nocha</b>, then tap <b>Done</b>.</li>
      </Step>
    </>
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
