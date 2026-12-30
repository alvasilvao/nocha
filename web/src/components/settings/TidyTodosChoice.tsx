import { useLoaderData } from '@tanstack/react-router'
import { Group, SwitchRow } from '#/components/settings/parts'
import type { SettingsProps } from '#/components/settings/props'

/** Daily notes' to-dos at the note's end (server/tidy-todos.server.ts). */
export function TidyTodosChoice({ settings, change }: SettingsProps) {
  const folder = useLoaderData({ from: '__root__', select: (d) => d.dailyFolder ?? 'Daily' })
  const refused = useLoaderData({ from: '__root__', select: (d) => d.dailyNaming?.refused })
  return (
    <Group
      title="Daily notes"
      note={
        refused && (
          <>
            Obsidian names your daily notes <code>{refused.format}</code>, which Nocha can’t do yet
            {refused.why === 'folders' ? ' (a folder for each month or year)' : ''}. It doesn’t show those as days, and what you write in the
            Journal goes in <code>{folder}/YYYY-MM-DD</code>.
          </>
        )
      }
    >
      <SwitchRow
        label="Keep to-dos at the bottom"
        hint="A few minutes after you stop using a daily note, its open to-dos move under “To do” (dated ones first) and the ticked ones under “Done”, at the end. Your words stay as you wrote them."
        checked={settings.tidyTodos === 'on'}
        onChange={(on) => change({ tidyTodos: on ? 'on' : 'off' })}
      />
    </Group>
  )
}
