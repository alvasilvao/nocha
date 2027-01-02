// Where the notes are (Settings → Notes): the folder in use, and a browser to pick another one —
// each folder with its note count, Obsidian vaults marked — or make a new one. Using another folder
// restarts Nocha, then the page reloads (server/notes-place.server.ts). In Docker (`mounted`) the notes
// are the folder bin/nocha setup mounted. With the updater (`host`: that folder's path), any folder in your
// home can be picked (HostPicker). Without it, show the local command.
import { SPACE } from '#/lib/space'
import { ChevronLeft, Folder, FolderPlus, Gem, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { askConfirm } from '#/components/Ask'
import { CopyButton } from '#/components/CopyButton'
import { Button } from '#/components/ui/button'
import { browseFolders, browseHostFolders, chooseHostFolder, chooseNotesFolder, hostSwitchState, makeNotesFolder } from '#/functions/notes-place'
import type { Browse, FolderEntry, HostBrowse } from '#/functions/notes-place'
import { getSetupState } from '#/functions/welcome'
import { cn } from '#/lib/utils'

/** Waits for Nocha to answer again after its restart, then reloads the page. */
export async function reloadWhenBack() {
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

/** For a shell: in single quotes, whatever is in it. */
const quoted = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

const switchWarning = SPACE
  ? 'Nocha will restart with this folder and create .nocha inside it. Your current notes, conversations and jobs stay in the previous space. Your AI sign-ins aren’t in a space, so they work in both; other keys (voice, calendar, Tailscale) are added again for the new one. To open an existing space, confirm trust on this computer with nocha space DIR.'
  : [
      'Nocha will restart with the new folder. Your notes stay where they are. If a note is missing from the new folder, Nocha hides its channel post.',
      'Your agents and jobs can read or change notes in the new folder according to their existing permissions. Scheduled jobs will keep running as usual.',
      'Nocha keeps your conversations, saved job results and run logs. They may contain information from your previous folder.',
    ].join('\n\n')

const confirmSwitch = (name: string) =>
  askConfirm({
    title: `Use “${name}” as your space?`,
    body: switchWarning,
    action: 'Change space',
  })

/** In Docker, Nocha sees only the folder it was started with, and a browser never says where a chosen folder
 * is: a command opens the computer's own window to choose one. This page follows once it's done. */
function OtherNotes({ shown, count, code }: { shown: string; count: number; code: string | null }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => {
      getSetupState().then(
        (s) => s.notes.shown !== shown && window.location.reload(),
        () => {}, // starting again
      )
    }, 3000)
    return () => clearInterval(t)
  }, [open, shown])
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Folder className="size-4" /> {count > 0 ? 'Change space' : 'I already have notes'}
      </Button>
    )
  const command = `${code ? `cd ${quoted(code)} && ` : ''}bin/nocha space --choose`
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="whitespace-pre-line">{switchWarning}</p>
      <p>Run this in a terminal{code ? '' : ', in the folder you installed Nocha from'}, and choose the new folder.</p>
      <pre className="rounded-md bg-muted p-2 text-xs break-all whitespace-pre-wrap">{command}</pre>
      <CopyButton text={command} label="Copy command" />
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 shrink-0 animate-spin" /> This page will reload when Nocha restarts.
      </p>
    </div>
  )
}

const notesSaid = (n: number | null) => (n ? `${n >= 5000 ? '5000+' : n} ${n === 1 ? 'note' : 'notes'}` : '')

function FolderList({ folders, current, open }: { folders: FolderEntry[]; current: string; open: (path: string) => void }) {
  return (
    <div className="max-h-72 overflow-auto rounded-lg border">
      {folders.length === 0 && <p className="p-3 text-muted-foreground">No folders here.</p>}
      {folders.map((f) => (
        <button
          key={f.path}
          type="button"
          onClick={() => open(f.path)}
          className={cn('flex w-full items-center gap-2 border-b px-3 py-1.5 text-left last:border-b-0 hover:bg-accent', f.path === current && 'bg-accent')}
        >
          {f.vault ? <Gem className="size-4 text-violet-500" /> : <Folder className="size-4 text-muted-foreground" />}
          <span className="flex-1 truncate">{f.name}</span>
          {f.vault && <span className="text-xs text-violet-600 dark:text-violet-400">Obsidian vault</span>}
          <span className="text-xs text-muted-foreground tabular-nums">{notesSaid(f.notes)}</span>
        </button>
      ))}
    </div>
  )
}

/** The folder being looked in (`at`, as it's shown), with the way up, its folders, and Use. `unusable`: what Use says when it can't be. */
function FolderBrowser({ b, at, current, busy, usable, unusable, go, use, cancel, children }: {
  b: Pick<Browse, 'path' | 'parent' | 'folders' | 'here'>
  at: string
  current: string
  busy: string | null
  usable: boolean
  unusable?: string
  go: (path: string) => Promise<void>
  use: (path: string, name: string) => Promise<void>
  cancel: () => void
  children?: ReactNode
}) {
  const { path, parent, here } = b
  const useIt = !usable && unusable ? unusable : `Use ${here.name}${here.notes ? ` (${notesSaid(here.notes)})` : ''}`
  return (
    <>
      <div className="flex items-center gap-1">
        {parent && (
          <Button size="icon" variant="ghost" className="size-7" aria-label="Up" onClick={() => void go(parent)}>
            <ChevronLeft className="size-4" />
          </Button>
        )}
        <code className="truncate">{at}</code>
        {busy === 'browse' && <Loader2 className="size-4 animate-spin" />}
      </div>
      <FolderList folders={b.folders} current={current} open={(p) => void go(p)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void use(path, here.name)} disabled={!!busy || !usable || path === current}>
          {path === current ? 'In use' : useIt}
        </Button>
        <Button size="sm" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
        {children}
      </div>
    </>
  )
}

/** This computer's folders, from your home down (the updater lists them); Use switches the notes and restarts Nocha. */
function HostPicker({ shown, current, count }: { shown: string; current: string; count: number }) {
  const [b, setB] = useState<HostBrowse | null>(null)
  const [busy, setBusy] = useState<'browse' | 'use' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const said = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  const go = async (dir?: string) => {
    setBusy('browse')
    setError(null)
    try {
      setB(await browseHostFolders({ data: dir }))
    } catch (e) {
      said(e)
    } finally {
      setBusy(null)
    }
  }

  const use = async (dir: string, name: string) => {
    if (!(await confirmSwitch(name))) return
    setError(null)
    try {
      await chooseHostFolder({ data: dir })
      setBusy('use')
    } catch (e) {
      said(e)
    }
  }

  // Switching: until Nocha is back with the new folder, or says why not.
  useEffect(() => {
    if (busy !== 'use') return
    const t = setInterval(() => {
      getSetupState().then(
        (s) => s.notes.host && s.notes.host !== current && window.location.reload(),
        () => {}, // restarting
      )
      hostSwitchState().then(
        (s) => {
          if (!s.failed) return
          setBusy(null)
          setError(s.failed)
        },
        () => {},
      )
    }, 2000)
    return () => clearInterval(t)
  }, [busy, current])

  const home = (p: string) => (b && (p === b.home || p.startsWith(b.home + '/')) ? '~' + p.slice(b.home.length) : p)

  if (busy === 'use')
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Switching to that folder: Nocha restarts, this page comes back when it’s ready.
      </p>
    )

  return (
    <div className="space-y-2">
      {!b ? (
        <>
          <p>
            <code className="break-all">{shown}</code>{' '}
            <span className="text-muted-foreground">· {count > 0 ? `${count.toLocaleString()} ${count === 1 ? 'note' : 'notes'}` : 'new and empty'}</span>
          </p>
          <Button size="sm" variant="outline" onClick={() => void go()} disabled={busy === 'browse'}>
            {busy === 'browse' ? <Loader2 className="size-4 animate-spin" /> : <Folder className="size-4" />} Change space
          </Button>
        </>
      ) : (
        <>
          <FolderBrowser b={b} at={home(b.path)} current={current} busy={busy} usable={b.usable} unusable="Open a folder" go={go} use={use} cancel={() => setB(null)} />
          <p className="text-xs text-muted-foreground">Open a folder to look inside; “Use” takes the one you’re in. Hidden folders aren’t listed.</p>
        </>
      )}
      {error && <p className="text-destructive">{error}</p>}
    </div>
  )
}

export function NotesPicker({ host = null, ...props }: { path: string; shown?: string; mounted?: boolean; count: number; code?: string | null; host?: string | null }) {
  return host ? <HostPicker shown={props.shown ?? props.path} current={host} count={props.count} /> : <LocalPicker {...props} />
}

function LocalPicker({ path, shown = path, mounted = false, count, code = null }: { path: string; shown?: string; mounted?: boolean; count: number; code?: string | null }) {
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

  const use = async (dir: string, name: string) => {
    if (!(await confirmSwitch(name))) return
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
          <code className="break-all">{shown}</code>{' '}
          <span className="text-muted-foreground">· {count > 0 ? `${count.toLocaleString()} ${count === 1 ? 'note' : 'notes'}` : 'new and empty'}</span>
        </p>
        {mounted && <OtherNotes shown={shown} count={count} code={code} />}
        {!mounted && (
          <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-left" onClick={() => go(path)} disabled={busy === 'browse'}>
            {busy === 'browse' ? <Loader2 className="size-4 animate-spin" /> : <Folder className="size-4" />}
            {count > 0 ? 'Change space' : 'Use my Obsidian vault, or another folder'}
          </Button>
        )}
        {error && <p className="text-destructive">{error}</p>}
      </div>
    )

  return (
    <div className="space-y-2">
      <FolderBrowser
        b={b}
        at={b.path === path || b.path.startsWith(path + '/') ? shown + b.path.slice(path.length) : b.path}
        current={b.current}
        busy={busy}
        usable={!b.roots.includes(b.path)}
        go={go}
        use={use}
        cancel={() => setB(null)}
      >
        <span className="flex-1" />
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New folder"
          className="field w-32 px-2 py-1"
        />
        <Button size="sm" variant="outline" onClick={make} disabled={!!busy || !newName.trim()}>
          <FolderPlus className="size-4" /> Make
        </Button>
      </FolderBrowser>
      <p className="text-xs text-muted-foreground">
        Open a folder to look inside; “Use” takes the one you’re in. Your notes stay where they are: Nocha reads and writes them in place.
      </p>
      {error && <p className="text-destructive">{error}</p>}
    </div>
  )
}
