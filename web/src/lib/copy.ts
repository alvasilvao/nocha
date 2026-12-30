import { toast } from 'sonner'

/** Copies text; false when it couldn't. Browser only. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // navigator.clipboard needs a secure context; the old way works over plain http too.
    const ta = Object.assign(document.createElement('textarea'), { value: text })
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

/** Copies text and says so (`what`: "Link copied"). Browser only. */
export async function copy(text: string, what: string) {
  if (!(await copyText(text))) return void toast.error("Couldn't copy")
  toast(`${what} copied`, { icon: '📋' })
}
