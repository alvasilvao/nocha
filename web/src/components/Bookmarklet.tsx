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
    <div className="space-y-3 pt-3">
      <div>
        <div className="text-sm font-medium">Saving from a computer</div>
        <p className="text-sm text-muted-foreground">
          A bookmark that opens the page you’re reading in Nocha, where a click saves it. Set it up in the browser you’ll use it in.
        </p>
      </div>
      <div className="max-w-lg space-y-2 rounded-lg border p-3 text-sm">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Show the bookmarks bar: <b>Ctrl+Shift+B</b>, or <b>⌘⇧B</b> on a Mac.
          </li>
          <li>
            Copy this:
            <div className="mt-1 space-y-1">
              <code className="block rounded bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]">{code}</code>
              <CopyButton text={code} label="Copy bookmark" />
            </div>
          </li>
          <li>
            Right-click the bookmarks bar and choose <b>Add page</b> (in Firefox, <b>Add Bookmark</b>).
          </li>
          <li>
            Name it <b>Save to Nocha</b>, paste into <b>URL</b> in place of what’s there, and save.
          </li>
          <li>On any page, click the bookmark, then choose where to save it.</li>
        </ol>
      </div>
    </div>
  )
}
