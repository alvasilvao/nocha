// Doing a slash command typed in a reply box or the ask box (lib/commands.ts reads them). Each says
// what it did in a toast, with Undo or Open where that makes sense.
import { channelHref } from '#/lib/channel-link'
import { DM_CHANNEL } from '#/lib/dm'
import { toast } from 'sonner'
import { toastCaptured } from '#/components/capture-toast'
import { changeReminder } from '#/components/reminder-changes'
import { addedToast } from '#/components/todo-changes'
import { ask } from '#/functions/agent'
import { addToToday, runJobNow } from '#/functions/commands'
import { setReminder } from '#/functions/messages'
import { saveMessageNote } from '#/functions/notes'
import { addTodoText } from '#/functions/todos'
import { parseWhen } from '#/lib/commands'
import type { Command } from '#/lib/commands'
import { noteSlug } from '#/lib/note-links'
import { failed } from '#/lib/notice'

export type SlashContext = {
  /** The thread's post (a reply box), for /remind. */
  postId?: number
  /** Opens a page in the app (router.navigate's href). */
  go: (href: string) => void
  /** Reloads the page's data. */
  refresh: () => void
}

/** Does it. True when done (the box is cleared); false leaves the text there to fix. */
export async function runSlash(command: Command, arg: string, ctx: SlashContext): Promise<boolean> {
  try {
    switch (command.name) {
      case 'help':
        ctx.go('/help#commands')
        return true
      case 'todo': {
        if (!arg) return need('What to do? /todo <what>')
        const r = await addTodoText({ data: { text: arg } })
        ctx.refresh()
        addedToast(r, ctx.refresh, arg)
        return true
      }
      case 'note': {
        if (!arg) return need('What to add? /note <text>')
        const r = await addToToday({ data: arg })
        toastCaptured(r, arg, { icon: '📝', open: () => ctx.go('/channels/journal#today'), refresh: ctx.refresh })
        ctx.refresh()
        return true
      }
      case 'save': {
        if (!ctx.postId) return need('/save works in a post’s thread')
        const r = await saveMessageNote({ data: ctx.postId })
        if (!r.ok) return need(r.error)
        ctx.refresh()
        toast(`Saved in ${r.id}`, { icon: '📝', action: { label: 'Open', onClick: () => ctx.go(`/notes/${noteSlug(r.id).split('/').map(encodeURIComponent).join('/')}`) } })
        return true
      }
      case 'remind': {
        if (!ctx.postId) return need('/remind works in a post’s thread')
        const at = parseWhen(arg)
        if (at === null) return need('When? e.g. /remind 2h, /remind tomorrow 9, /remind fri 14:00')
        return await changeReminder((dueAt) => setReminder({ data: { messageId: ctx.postId!, dueAt } }), at, ctx.refresh)
      }
      case 'run': {
        const job = await runJobNow({ data: arg })
        toast(`${job.label} is running`, {
          icon: '▶️',
          description: 'It posts when it’s done.',
          action: { label: 'Open', onClick: () => ctx.go(channelHref(job.channel)) },
        })
        return true
      }
      case 'new':
      case 'ask': {
        if (!arg && command.name === 'new') {
          ctx.go('/new-job')
          return true
        }
        if (!arg) return need('What to ask? /ask <question>')
        const r = await ask({ data: command.name === 'new' ? `Set this up as a job: ${arg}` : arg })
        if (r.error) toast.error(r.error)
        ctx.go(`${channelHref(DM_CHANNEL, r.id)}#m${r.id}`)
        return true
      }
    }
  } catch (e) {
    failed(e)
    return false
  }
}

function need(what: string) {
  toast.error(what)
  return false
}
