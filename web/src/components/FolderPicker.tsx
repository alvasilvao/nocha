// "Move to folder": the notes folders as a list to tap, the top level first, and a box for a new one.
// pickFolder() opens it from anywhere (a menu that has closed by then); FolderPickerHost, mounted once
// (__root.tsx), shows it.
import { Check, Folder, FolderPlus } from 'lucide-react'
import { FolderSign } from '#/components/FolderSign'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { getFolders } from '#/functions/notes'
import { errorText } from '#/lib/errors'

type Ask = { title: string; current: string; done: (folder: string | null) => void }

let ask: Ask | null = null
const listeners = new Set<() => void>()
const set = (next: Ask | null) => {
  ask = next
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The folder picked for the note `title`, now in `current` ('' is the top level). Null: closed, or left where it is. */
export const pickFolder = (title: string, current: string) =>
  new Promise<string | null>((done) => {
    ask?.done(null)
    set({ title, current, done })
  })

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
// Segment by segment, so a folder's own folders stay right under it.
const byPath = (a: string, b: string) => {
  const x = a.split('/')
  const y = b.split('/')
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = collator.compare(x[i], y[i])
    if (d) return d
  }
  return x.length - y.length
}

export function FolderPickerHost() {
  const open = useSyncExternalStore(subscribe, () => ask, () => null)
  const close = (folder: string | null) => {
    const a = ask
    set(null)
    a?.done(folder === a.current ? null : folder)
  }
  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && close(null)}>
      {/* The content takes the focus, not the new folder's box: no keyboard until it's tapped. */}
      <DialogContent
        variant="top"
        className="flex max-h-[75dvh] flex-col gap-2 p-4 sm:max-w-md"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
      >
        {open && <Folders title={open.title} current={open.current} onPick={close} />}
      </DialogContent>
    </Dialog>
  )
}

function Folders({ title, current, onPick }: { title: string; current: string; onPick: (folder: string) => void }) {
  const [folders, setFolders] = useState<string[] | null>(null)
  const [name, setName] = useState('')
  useEffect(() => {
    getFolders().then(setFolders, (e) => {
      setFolders([])
      toast.error(`Couldn’t list the folders: ${errorText(e)}`)
    })
  }, [])
  const added = name.trim().replace(/^\/+|\/+$/g, '')
  return (
    <>
      <DialogTitle className="shrink-0 truncate pr-8 text-[15px] leading-normal font-bold">Move “{title}” to…</DialogTitle>
      <DialogDescription className="sr-only">Pick a folder, or name a new one</DialogDescription>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (added) onPick(added)
        }}
      >
        <FolderPlus className="size-4 shrink-0 text-muted-foreground" />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New folder…"
          aria-label="New folder"
          className="field h-10 min-w-0 flex-1 px-3 text-base"
        />
        {added && (
          <Button type="submit" className="h-10">
            Move
          </Button>
        )}
      </form>
      <ul className="-mx-2 min-h-0 overflow-y-auto overscroll-contain">
        {folders === null && <li className="px-2 py-2 text-sm text-muted-foreground">Loading…</li>}
        {folders &&
          ['', ...[...folders].sort(byPath)].map((f) => (
            <li key={f}>
              <button
                type="button"
                disabled={f === current}
                onClick={() => onPick(f)}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2 text-left text-[15px] hover:bg-accent disabled:text-muted-foreground disabled:hover:bg-transparent"
                style={f ? { paddingLeft: `${0.5 + (f.split('/').length - 1) * 1.25}rem` } : undefined}
              >
                {f ? <FolderSign aria-hidden folder={f} className="size-4 shrink-0 text-muted-foreground" /> : <Folder className="size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1 truncate">{f ? f.split('/').pop() : 'Top level (no folder)'}</span>
                {f === current && <Check className="size-4 shrink-0" aria-label="It’s here now" />}
              </button>
            </li>
          ))}
      </ul>
    </>
  )
}
