// What a post's row offers in any list of them: Catch up, Threads & DMs, the Calendar. (The post itself, drawn in full, has
// its own menu: messages/message-actions.tsx.)
import { useRouter } from '@tanstack/react-router'
import { ListTodo } from 'lucide-react'
import { ChannelIcon } from '#/components/ChannelIcon'
import type { MenuModel } from '#/components/MessageMenu'
import { remindAction } from '#/components/note-actions'
import { changeReminder } from '#/components/reminder-changes'
import { hrefActions } from '#/components/RowMenu'
import { putOnTodo } from '#/components/todo-changes'
import { setReminder } from '#/functions/messages'

/** `where`: its channel in words, "~football", or a DM's agent. `dueAt`: its reminder's time, if the list knows it. `href`: the
 *  address to copy, if not the post's in its channel (its open thread's). */
export function usePostMenu() {
  const router = useRouter()
  return (id: number, where: string | undefined, dueAt: number | null = null, href = `/messages/${id}`): Pick<MenuModel, 'actions' | 'remind'> => ({
    actions: [
      {
        label: !where ? 'Open its channel' : /^[~#]/.test(where) ? `Open in ${where}` : 'Open the DM',
        icon: <ChannelIcon />,
        onSelect: () => router.history.push(`/messages/${id}`),
      },
      { label: 'Add to To-do', icon: <ListTodo />, onSelect: () => void putOnTodo(router, id, { on: true }) },
      remindAction(dueAt),
      // The post's own address, not the list's.
      ...hrefActions(href),
    ],
    remind: { dueAt, set: (at) => void changeReminder((t) => setReminder({ data: { messageId: id, dueAt: t } }), at, () => router.invalidate()) },
  })
}
