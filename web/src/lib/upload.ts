// Sending a picture or file to Nocha (POST /api/upload: it goes in the vault's attachments folder)
// and what to put in the text for it: `![[name.png]]` on its own line. Used by the note editor's paste
// and drop (components/NoteEditor.tsx) and the reply box's 📎 (components/Composer.tsx).
import { spaceFetch } from '#/lib/space'
import { toast } from 'sonner'
import { failed } from '#/lib/notice'

const MAX_UPLOAD = 25 * 1024 * 1024

/** Uploads one file; its `![[…]]`, or null after saying why it failed. */
async function uploadFile(file: File): Promise<string | null> {
  if (file.size > MAX_UPLOAD) {
    toast.error(`${file.name || 'That file'} is too large (25 MB at most)`)
    return null
  }
  try {
    const res = await spaceFetch(`/api/upload?name=${encodeURIComponent(file.name || '')}`, {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream' },
      body: file,
    })
    const r = (await res.json().catch(() => ({}))) as { embed?: string; error?: string }
    if (!res.ok || !r.embed) throw new Error(r.error || `Upload failed (${res.status})`)
    return r.embed
  } catch (e) {
    failed(e)
    return null
  }
}

/** Uploads them in turn (a toast while it takes a moment); their embeds, one a line. */
export async function uploadFiles(files: File[]): Promise<string> {
  if (!files.length) return ''
  const id = toast.loading(files.length === 1 ? 'Adding the file…' : `Adding ${files.length} files…`)
  const out: string[] = []
  for (const f of files) {
    const e = await uploadFile(f)
    if (e) out.push(e)
  }
  toast.dismiss(id)
  return out.join('\n')
}

/** Uploaded, but what it was for closed meanwhile: says so, with what to paste where it should go. */
export function notPlaced(embeds: string) {
  toast('Added to your notes’ attachments, but the text it was for is closed', {
    icon: '📎',
    duration: 20_000,
    action: { label: 'Copy the link', onClick: () => void navigator.clipboard?.writeText(embeds).catch(failed) },
  })
}

/** Where position `at` of `was` is once it has become `now`, by what's the same at its start and its end. */
export function movedTo(was: string, now: string, at: number) {
  const most = Math.min(was.length, now.length)
  let head = 0
  while (head < most && was[head] === now[head]) head++
  if (at <= head) return at
  let tail = 0
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++
  return now.length - Math.min(tail, was.length - at)
}

/** Files in a paste or a drop (not text that happens to come with them). */
export const filesOf = (data: DataTransfer | null) => [...(data?.files ?? [])]
