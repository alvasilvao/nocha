// Settings → Profile: the name and emoji on my posts.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '#/components/ui/button'
import { IconTile } from '#/components/IconTile'
import type { SettingsProps } from '#/components/settings/props'
import { MAX_NAME, firstGrapheme } from '#/lib/settings'
import type { Settings } from '#/lib/settings'
import { cn } from '#/lib/utils'

const QUICK_EMOJI = ['🙂', '😎', '🧗', '🦊', '🐻', '🌵', '🔥', '⭐️', '🚀', '🎧']

/** `unchosen`: no name chosen yet (Finish setting up), so the one shown can be kept as it is; `next`: the way on.
 * My name and avatar on my posts; saving renames my earlier posts too (functions/settings.ts updateSettings). */
export function Profile({ settings, change, className, unchosen = false, next }: SettingsProps & { className?: string; unchosen?: boolean; next?: ReactNode }) {
  const [name, setName] = useState(settings.name)
  const [emoji, setEmoji] = useState(settings.emoji)
  const save = async (patch: Partial<Settings>) => {
    if (await change(patch)) return
    setName(settings.name)
    setEmoji(settings.emoji)
  }
  const saveName = () => {
    const n = name.trim()
    if (!n) return setName(settings.name)
    setName(n)
    if (n !== settings.name) void save({ name: n })
  }
  const pickEmoji = (raw: string) => {
    // Typing after the emoji that's there replaces it: keep the newest one.
    const segs = [...new Intl.Segmenter().segment(raw.trim())].map((x) => x.segment)
    const e = segs.at(-1) ?? ''
    if (!e || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e)) return setEmoji(raw.trim() ? emoji : settings.emoji)
    setEmoji(e)
    if (e !== settings.emoji) void save({ emoji: firstGrapheme(e), ...(unchosen && { name: name.trim() || settings.name }) })
  }
  return (
    <section id="profile" className={cn('space-y-6', className)}>
      <div>
        <h3 className="text-base font-semibold">Profile</h3>
        <p className="text-sm text-muted-foreground">How your posts are signed, the ones already there too.</p>
      </div>
      <div className="flex max-w-md items-center gap-3 rounded-lg border bg-card p-3">
        <IconTile icon={emoji} />
        <div className="min-w-0 text-sm">
          <div className="truncate font-semibold">{name.trim() || settings.name}</div>
          <div className="text-muted-foreground">How your posts look</div>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,24rem)_auto]">
        <label className="space-y-1.5">
          <div className="text-sm font-medium">Name</div>
          <input
            className="field h-9 w-full px-3 text-sm"
            value={name}
            maxLength={MAX_NAME}
            autoComplete="name"
            onChange={(e) => setName(e.target.value.replace(/[\r\n]/g, ''))}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        <label className="space-y-1.5">
          <div className="text-sm font-medium">Emoji</div>
          <input
            className="field h-9 w-20 px-3 text-center text-lg"
            value={emoji}
            aria-label="Emoji"
            onChange={(e) => pickEmoji(e.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_EMOJI.map((e) => (
          <button
            key={e}
            type="button"
            aria-pressed={emoji === e}
            onClick={() => pickEmoji(e)}
            className={cn(
              'grid size-9 place-items-center rounded-md border text-lg transition-colors hover:bg-accent',
              emoji === e && 'border-primary ring-1 ring-primary',
            )}
          >
            {e}
          </button>
        ))}
      </div>
      {unchosen && (
        // The name is saved when its box is left, so a press here after typing has only the unchanged one to keep.
        <Button onClick={() => void save({ name: name.trim() || settings.name })}>That’s me</Button>
      )}
      {next}
    </section>
  )
}
