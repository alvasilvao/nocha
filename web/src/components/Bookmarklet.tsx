// Settings → Phone & devices: a bookmark that opens Nocha's share page (routes/share.tsx) with the page
// you're on, for a browser on a computer. It goes to the address this page is open at, where this
// browser is already signed in. Copied, not linked: React won't render a javascript: address.
import { useEffect, useState } from 'react'
import { CopyButton } from '#/components/CopyButton'

export function Bookmarklet() {
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  if (!origin) return null
  const code = `javascript:void(()=>{const selection=String(window.getSelection() || '').trim();const params=new URLSearchParams(selection ? {selection,url:location.href} : {title:document.title,url:location.href});window.open(${JSON.stringify(origin + '/share#')}+params,'_blank','noopener,noreferrer')})()`

  return (
    <>
      <p className="text-muted-foreground">Click this bookmark to open Nocha in a new tab and save the current page. Highlight text first to save the passage with its source link.</p>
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
          Paste the copied code as the bookmark’s <b>URL</b> and save. If you already have the bookmark, replace its URL.
          <div className="mt-1">
            <CopyButton text={code} label="Copy bookmark" />
          </div>
        </li>
      </ol>
    </>
  )
}
