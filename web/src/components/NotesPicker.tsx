// Where the notes are (Welcome's first step): the folder in use, and a browser to pick another one —
// each folder with its note count, Obsidian vaults marked — or make a new one. Using another folder
// restarts Nocha, then the page reloads (server/notes-place.server.ts). In Docker (`mounted`) the notes
// are the folder bin/nocha setup mounted: the page can pick a folder inside it, and says how to use
// another one.
import { ChevronLeft, Folder, FolderPlus, Gem, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import { browseFolders, chooseNotesFolder, makeNotesFolder } from '#/functions/notes-place'
import type { Browse } from '#/functions/notes-place'
import { cn } from '#/lib/utils'

/** Waits for Nocha to answer again after its restart, then reloads the page. */
async function reloadWhenBack() {
  await new Promise((r) => setTimeout(r, 1500))
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch('/', { cache: 'no-store' })
      if (r.ok) break
    } catch {
      // still restarting
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  window.location.reload()
}

export function NotesPicker({ path, shown = path, mounted = false, count }: { path: string; shown?: string; mounted?: boolean; count: number }) {
  const [b, setB] = useState<Browse | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const go = async (dir?: string) => {
    setBusy('browse')
    setError(null)
    try {
      setB(await browseFolders({ data: dir }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const use = async (dir: string) => {
    setBusy('use')
    setError(null)
    try {
      const r = await chooseNotesFolder({ data: dir })
      if (r.restarting) await reloadWhenBack()
      else setB(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(null)
    }
  }

  const make = async () => {
    if (!b) return
    setBusy('make')
    setError(null)
    try {
      setB(await makeNotesFolder({ data: { parent: b.path, name: newName } }))
      setNewName('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  if (busy === 'use')
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Switching to that folder: Nocha restarts, this page comes back in a few seconds.
      </p>
    )

  if (!b)
    return (
      <div className="space-y-2">
        <p>
          {count > 0 ? (
            <>
              {count.toLocaleString()} notes in <code className="break-all">{shown}</code>. Nocha shows and edits them; jobs read them only where their rules say.
            </>
          ) : (
            <>
              An empty folder at <code className="break-all">{shown}</code>. Fine for a fresh start: Nocha writes a note a day in <code>Daily/</code>, and jobs add their own.
            </>
          )}
        </p>
        {mounted && (
          <p className="text-muted-foreground">
            {count > 0 ? 'Another vault?' : 'Your Obsidian vault is somewhere else?'} In a terminal, in the folder you installed
            Nocha from: <code>bin/nocha setup --notes ~/path/to/vault</code>, then <code>bin/nocha start</code>.
          </p>
        )}
        <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-left" onClick={() => go(path)} disabled={busy === 'browse'}>
          {busy === 'browse' ? <Loader2 className="size-4 animate-spin" /> : <Folder className="size-4" />}
          {mounted ? 'Use a folder inside it' : count > 0 ? 'Use another folder' : 'Use my Obsidian vault, or another folder'}
        </Button>
        {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
      </div>
    )

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        {b.parent && (
          <Button size="icon" variant="ghost" className="size-7" aria-label="Up" onClick={() => go(b.parent!)}>
            <ChevronLeft className="size-4" />
          </Button>
        )}
        <code className="truncate">{b.path === path || b.path.startsWith(path + '/') ? shown + b.path.slice(path.length) : b.path}</code>
        {busy === 'browse' && <Loader2 className="size-4 animate-spin" />}
      </div>
      <div className="max-h-72 overflow-auto rounded-lg border">
        {b.folders.length === 0 && <p className="p-3 text-muted-foreground">No folders here.</p>}
        {b.folders.map((f) => (
          <button
            key={f.path}
            type="button"
            onClick={() => go(f.path)}
            className={cn('flex w-full items-center gap-2 border-b px-3 py-1.5 text-left last:border-b-0 hover:bg-accent', f.path === b.current && 'bg-accent')}
          >
            {f.vault ? <Gem className="size-4 text-violet-500" /> : <Folder className="size-4 text-muted-foreground" />}
            <span className="flex-1 truncate">{f.name}</span>
            {f.vault && <span className="text-xs text-violet-600 dark:text-violet-400">Obsidian vault</span>}
            <span className="text-xs text-muted-foreground tabular-nums">{f.notes ? `${f.notes >= 5000 ? '5000+' : f.notes} notes` : ''}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => use(b.path)} disabled={!!busy || b.path === b.current || b.roots.includes(b.path)}>
          {b.path === b.current ? 'In use' : `Use ${b.here.name}${b.here.notes ? ` (${b.here.notes >= 5000 ? '5000+' : b.here.notes} notes)` : ''}`}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setB(null)}>
          Cancel
        </Button>
        <span className="flex-1" />
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New folder"
          className="w-32 rounded-md border bg-background px-2 py-1"
        />
        <Button size="sm" variant="outline" onClick={make} disabled={!!busy || !newName.trim()}>
          <FolderPlus className="size-4" /> Make
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Open a folder to look inside; “Use” takes the one you’re in. Your notes stay where they are: Nocha reads and writes them in place.
      </p>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
