// The rows of the pages under Notes (NotesPage.tsx): a folder's, a note's and a tag's, alike. An icon, the name, how many
// notes or when at the end, its star, and its menu (⋯, a long-press or a right-click). Under a note's name, where it is and what it says.
import { Link, useRouter } from '@tanstack/react-router'
import { File, Film, Hash, Image, Music } from 'lucide-react'
import { NoteSign } from '#/components/NoteSign'
import { FolderMark } from '#/components/FolderMark'
import { ChannelIcon } from '#/components/ChannelIcon'
import { JournalMark } from '#/components/JournalMark'
import { NoteListLink } from '#/components/NoteListLink'
import { PageMenu, RowMenu } from '#/components/RowMenu'
import { fileMenu } from '#/components/file-menu'
import { FolderMenu, NoteMenu, StarButton } from '#/components/note-actions'
import type { Notes } from '#/components/note-actions'
import { useTagActions } from '#/components/tag-menu'
import type { FileRef, FolderSort } from '#/functions/notes'
import { inPane, openNochaLink, useOpenFile } from '#/hooks/use-open-note'
import { sizeText } from '#/lib/bytes'
import { fileKind } from '#/lib/note-files'
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { tagPath } from '#/lib/tags'
import { cn } from '#/lib/utils'
import { isWide } from '#/lib/viewport'
import { noteName } from '#/lib/post-title'

export const noteRow =
  'flex rounded-md transition-colors outline-none select-none [-webkit-touch-callout:none] hover:bg-muted/50 focus-within:bg-muted/50 focus-visible:bg-muted/50 data-[menu]:bg-muted/50 data-[pressed]:bg-muted/50 has-[[data-pressed]]:bg-muted/50 data-[open]:bg-primary/10'
const box = `${noteRow} items-center pr-1`
const link = 'flex min-w-0 flex-1 gap-2 px-2 py-2 outline-none'

/** What a row says. `aside`: at the end of its first line. */
function Words({ icon, name, aside, children }: { icon: React.ReactNode; name: string; aside?: string; children?: React.ReactNode }) {
  return (
    <>
      <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
          {aside && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{aside}</span>}
        </span>
        {children}
      </span>
    </>
  )
}

const under = 'text-xs text-muted-foreground'
const howMany = (n: number, files = 0) =>
  [(n || !files) && `${n} ${n === 1 ? 'note' : 'notes'}`, files && `${files} ${files === 1 ? 'file' : 'files'}`].filter(Boolean).join(', ')

/** `where`: the folder it's in, where the page doesn't say. */
export function FolderRow({ path, where, count, files, sort, menus }: { path: string; where?: string; count: number; files?: number; sort?: FolderSort; menus: Notes }) {
  const name = path.split('/').pop()!
  const channel = menus.channels.get(path)?.name
  const mark = channel === 'journal' ? <JournalMark aria-label="Journal" /> : channel ? <ChannelIcon aria-label="Channel" /> : <FolderMark aria-label="Folder" />
  return (
    <FolderMenu<HTMLDivElement> folder={{ name, path }} notes={menus}>
      {(ref, menuOpen, more) => (
        <div ref={ref} data-menu={menuOpen ? '' : undefined} className={box}>
          <Link to="/folders/$" params={{ _splat: noteSlug(path) }} search={(s) => ({ side: s.side, sort })} data-row className={link}>
            <Words icon={mark} name={name} aside={howMany(count, files)}>
              {where && <span className={cn(under, 'truncate')}>{where}</span>}
            </Words>
          </Link>
          <StarButton kind="folder" id={path} name={name} actions={menus.actions} />
          {more}
        </div>
      )}
    </FolderMenu>
  )
}

/**
 * `when`: opened or changed. `where`: its folder, where the page doesn't say; `by`: who changed it, and what. `lines`: its first
 * line, or the ones with the tag, which take two lines each if they need them.
 */
export function NoteRow({ note, when, where, by, lines = [], wrap = false, menus }: { note: NoteRef; when?: string; where?: string; by?: string; lines?: string[]; wrap?: boolean; menus: Notes }) {
  const [first, ...rest] = lines
  const says = [[by, where, first].filter(Boolean).join(' · '), ...rest].filter(Boolean)
  return (
    <NoteMenu<HTMLDivElement> note={note} notes={menus}>
      {(ref, menuOpen, more) => (
        <div ref={ref} data-menu={menuOpen ? '' : undefined} data-open={menus.beside === note.id ? '' : undefined} className={box}>
          <NoteListLink id={note.id} post={menus.tree.posts[note.id]} data-row className={link}>
            <Words icon={<NoteSign id={note.id} aria-label="Note" />} name={noteName(note.title)} aside={when}>
              {says.map((l, i) => (
                <span key={i} className={cn(under, wrap ? 'line-clamp-2' : 'truncate')}>
                  {l}
                </span>
              ))}
            </Words>
          </NoteListLink>
          <StarButton kind="note" id={note.id} name={noteName(note.title)} actions={menus.actions} />
          {more}
        </div>
      )}
    </NoteMenu>
  )
}

const KINDS: [RegExp, React.ReactNode][] = [
  [/^(png|jpe?g|gif|webp|avif|svg|heic)$/, <Image />],
  [/^(mp4|mov)$/, <Film />],
  [/^(mp3|m4a|wav)$/, <Music />],
]

/** A picture, a PDF or another file: on a computer a click opens it beside the list, as a note. On a phone, or with ⌘/Ctrl, it's the
 *  plain link: a new tab, or a download if the browser can't show it (routes/api/file.$.ts). */
export function FileRow({ file, where, menus }: { file: FileRef; where?: string; menus: Notes }) {
  const openFile = useOpenFile()
  const ext = /\.([^.]+)$/.exec(file.name)?.[1] ?? ''
  const icon = KINDS.find(([of]) => of.test(ext.toLowerCase()))?.[1] ?? <File />
  const onClick = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !fileKind(file.name) || !isWide()) return
    e.preventDefault()
    openFile(file, e)
  }
  return (
    <RowMenu<HTMLDivElement> model={fileMenu(file, { beside: () => openFile(file), showFolder: menus.actions.showFolder })}>
    {(ref, menuOpen, more) => (
    <div ref={ref} data-menu={menuOpen ? '' : undefined} data-open={menus.besideFile === file.path ? '' : undefined} className={box}>
      <a href={file.url} target="_blank" rel="noopener" onClick={onClick} data-row className={link}>
        <Words icon={icon} name={file.name} aside={file.when}>
          <span className={cn(under, 'truncate')}>{[where, ext.toUpperCase(), sizeText(file.size)].filter(Boolean).join(' · ')}</span>
        </Words>
      </a>
      {/* No star: its place is kept, so the times line up. */}
      <span aria-hidden className="size-8 shrink-0" />
      {more}
    </div>
    )}
    </RowMenu>
  )
}

/** `name`: as it shows, without its #: a nested tag's last part, in its parent. Beside a page, it opens there too. */
export function TagRow({ tag, name = tag, count, sort }: { tag: string; name?: string; count: number; sort?: FolderSort }) {
  const router = useRouter()
  const actions = useTagActions()
  const onClick = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !inPane(e)) return
    e.preventDefault()
    void openNochaLink(router, tagPath(tag), e)
  }
  return (
    <PageMenu title={`#${tag}`} actions={actions(tag)}>
      {(ref, menuOpen, more) => (
        <div data-menu={menuOpen ? '' : undefined} className={box}>
          <Link ref={ref} to="/tags/$" params={{ _splat: tag }} search={(s) => ({ side: s.side, sort })} onClick={onClick} data-row className={link}>
            <Words icon={<Hash />} name={name} aside={howMany(count)} />
          </Link>
          {/* A tag has no star: its place is kept, so the counts and times line up. */}
          <span aria-hidden className="size-8 shrink-0" />
          {more}
        </div>
      )}
    </PageMenu>
  )
}
