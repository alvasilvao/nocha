// Settings → Phone & devices: a bookmark that opens Nocha's share page (routes/share.tsx) with the page
// you're on, for a browser on a computer. It goes to the address this page is open at, where this
// browser is already signed in. Copied, not linked: React won't render a javascript: address.
import { useEffect, useState } from 'react'
import { CopyButton } from '#/components/CopyButton'

export function Bookmarklet() {
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  if (!origin) return null
  const code = `javascript:location.href='${origin}/share?title='+encodeURIComponent(document.title)+'&url='+encodeURIComponent(location.href)`

  return (
    <>
      <p className="text-muted-foreground">A bookmark that opens the page you’re reading in Nocha. Set it up in the browser you’ll use it in.</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Show the bookmarks bar: <b>Ctrl+Shift+B</b>, or <b>⌘⇧B</b> on a Mac.
        </li>
        <li>
          Right-click the bar and choose <b>Add page</b> (in Firefox, <b>Add Bookmark</b>).
        </li>
        <li>
          Name it <b>Save to Nocha</b>.
        </li>
        <li>
          Copy this, paste it as the <b>URL</b> and save.
          <div className="mt-1">
            <CopyButton text={code} label="Copy bookmark" />
          </div>
        </li>
      </ol>
    </>
  )
}
