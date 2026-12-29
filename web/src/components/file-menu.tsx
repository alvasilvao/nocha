// The menu of a file shown in a note (NoteLinkMenu.tsx), or in a folder's list (note-rows.tsx): it replaces the browser's own for a picture or a link,
// so it has what that one had (open, copy, save, share).
import { Copy, Download, ExternalLink, Link2, PanelRight, Share, Unlink } from 'lucide-react'
import { AllNotesMark } from '#/components/AllNotesMark'
import { FolderMark } from '#/components/FolderMark'
import { toast } from 'sonner'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { copy } from '#/lib/copy'
import { downloadFile, fileKind } from '#/lib/note-files'
import type { ShownFile } from '#/lib/note-files'
import { isCoarsePointer, isWide } from '#/lib/viewport'

/** The picture as a PNG, the one kind every browser copies. */
async function asPng(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight })
  canvas.getContext('2d')!.drawImage(img, 0, 0)
  return new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No picture'))), 'image/png'))
}

async function copyPicture(url: string) {
  try {
    // The promise itself goes in: Safari only lets a copy start during the tap.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': asPng(url) })])
    toast('Picture copied', { icon: '📋' })
  } catch {
    toast.error('Couldn’t copy the picture')
  }
}

async function share(file: ShownFile) {
  try {
    const res = await fetch(file.url)
    if (!res.ok) throw new Error(String(res.status))
    const blob = await res.blob()
    await navigator.share({ files: [new File([blob], file.name, { type: blob.type })] })
  } catch (e) {
    // Closed without picking anything.
    if ((e as Error).name !== 'AbortError') toast.error('Couldn’t share the file')
  }
}

/** `beside`: opens it beside the page. `remove`: takes it out of the note, where it can be. */
export function fileMenu(file: ShownFile, { beside, showFolder, remove }: { beside: () => void; showFolder: (path: string) => void; remove?: () => void }): MenuModel {
  const kind = fileKind(file.name)
  const wide = isWide()
  const actions: MenuAction[] = [
    { label: file.folder || 'All notes', icon: file.folder ? <FolderMark /> : <AllNotesMark />, group: 'In folder', onSelect: () => showFolder(file.folder) },
    ...(kind && wide ? [{ label: 'Open beside', icon: <PanelRight />, onSelect: beside }] : []),
    ...(kind ? [{ label: wide ? 'Open in new tab' : 'Open', icon: <ExternalLink />, onSelect: () => void window.open(file.url, '_blank', 'noopener') }] : []),
    ...(kind === 'image' && typeof ClipboardItem !== 'undefined' ? [{ label: 'Copy picture', icon: <Copy />, onSelect: () => void copyPicture(file.url) }] : []),
    // On a phone it's also how a picture gets to Photos.
    ...(isCoarsePointer() && 'canShare' in navigator ? [{ label: 'Share…', icon: <Share />, onSelect: () => void share(file) }] : []),
    { label: 'Download', icon: <Download />, onSelect: () => downloadFile(file) },
    { label: 'Copy ![[link]]', icon: <Link2 />, onSelect: () => void copy(`![[${file.name}]]`, 'Link') },
    ...(remove ? [{ label: 'Remove from the note', hint: 'The file stays', icon: <Unlink />, onSelect: remove }] : []),
  ]
  return { title: file.name, actions, remind: null }
}
