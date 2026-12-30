import { DailyNotesPlace } from '#/components/settings/DailyNotesPlace'
import { Group, SwitchRow } from '#/components/settings/parts'
import type { SettingsProps } from '#/components/settings/props'

/** Daily notes: where they are, and their to-dos at the note's end (server/tidy-todos.server.ts). */
export function TidyTodosChoice({ settings, change }: SettingsProps) {
  return (
    <Group title="Daily notes">
      <DailyNotesPlace />
      <SwitchRow
        label="Keep to-dos at the bottom"
        hint="A few minutes after you stop using a daily note, its open to-dos move under “To do” (dated ones first) and the ticked ones under “Done”, at the end. Your words stay as you wrote them."
        checked={settings.tidyTodos === 'on'}
        onChange={(on) => change({ tidyTodos: on ? 'on' : 'off' })}
      />
    </Group>
  )
}
