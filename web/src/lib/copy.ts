import { toast } from 'sonner'

/** Copies text and says so (`what`: "Link copied"). Browser only. */
export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // navigator.clipboard needs a secure context; the old way works over plain http too.
    const ta = Object.assign(document.createElement('textarea'), { value: text })
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    if (!ok) return void toast.error("Couldn't copy")
  }
  toast(`${what} copied`, { icon: '📋' })
}
