import type { SettingsProps } from '#/components/settings/props'

/** Daily notes' to-dos at the note's end (server/tidy-todos.server.ts). */
export function TidyTodosChoice({ settings, change }: SettingsProps) {
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 accent-(--primary)"
          checked={settings.tidyTodos === 'on'}
          onChange={(e) => change({ tidyTodos: e.target.checked ? 'on' : 'off' })}
        />
        Keep to-dos at the bottom of daily notes
      </label>
      <p className="pl-6 text-xs text-muted-foreground">
        A few minutes after you stop using a daily note, its open to-dos move under “To do” (dated ones first) and the ticked ones under “Done”, at the
        end. Your words stay as you wrote them.
      </p>
    </div>
  )
}
