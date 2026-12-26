// Picks an icon: a few emoji to tap, and behind All, every one there is, by group, with a box to find one by name
// (lib/emoji-list.json, loaded when it's first opened). A section's (components/Ask.tsx) and mine (settings/Profile.tsx).
import { ArrowLeft } from 'lucide-react'
import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Button } from '#/components/ui/button'
import { lastEmoji, sameEmoji } from '#/lib/section-icon'
import { fold } from '#/lib/switcher'
import { cn } from '#/lib/utils'

type Emoji = [emoji: string, name: string, words: string]
type Groups = [name: string, emoji: Emoji[]][]

const SECTION_ICONS = ['⭐️', '🏠', '💼', '📚', '✈️', '🚴', '⚽️', '🍳', '💰', '❤️', '🎵', '🌱', '💡']

const tile = 'grid size-9 place-items-center rounded-md border text-lg transition-colors hover:bg-accent max-md:size-11'
const picked = 'border-primary ring-1 ring-primary'

/** `quick`: the few shown first. `required`: one is always picked, so tapping it again doesn't take it off. */
export function IconPick({ icon, onPick, quick = SECTION_ICONS, required = false }: { icon: string; onPick: (icon: string) => void; quick?: string[]; required?: boolean }) {
  const [all, setAll] = useState(false)
  if (all)
    return (
      <AllIcons
        icon={icon}
        onBack={() => setAll(false)}
        onPick={(e) => {
          onPick(e)
          setAll(false)
        }}
      />
    )
  // One from All comes first, so it's seen.
  const shown = icon && !quick.some((e) => sameEmoji(e, icon)) ? [icon, ...quick] : quick
  return (
    <div role="group" aria-label="Icon" className="flex flex-wrap gap-1.5">
      {shown.map((e) => {
        const on = sameEmoji(e, icon)
        return (
          <button key={e} type="button" aria-pressed={on} onClick={() => (on ? !required && onPick('') : onPick(e))} className={cn(tile, on && picked)}>
            {e}
          </button>
        )
      })}
      <Button type="button" variant="outline" className="h-9 px-3 max-md:h-11" onClick={() => setAll(true)}>
        All icons
      </Button>
    </div>
  )
}

function AllIcons({ icon, onPick, onBack }: { icon: string; onPick: (icon: string) => void; onBack: () => void }) {
  const [groups, setGroups] = useState<Groups | 'failed' | null>(null)
  const [q, setQ] = useState('')
  const asked = useDeferredValue(q)
  useEffect(() => {
    let on = true
    void import('#/lib/emoji-list.json').then(
      (m) => on && setGroups(m.default as Groups),
      () => on && setGroups('failed'),
    )
    return () => void (on = false)
  }, [])
  const found = useMemo(() => {
    if (!groups || groups === 'failed') return []
    // One typed or pasted, a skin tone's say, is what's wanted.
    const typed = lastEmoji(asked)
    if (typed) return [['', [[typed, typed, '']]]] as Groups
    const words = fold(asked).split(/\s+/).filter(Boolean)
    if (!words.length) return groups
    const has = (text: string, w: string) => ` ${text}`.includes(` ${w}`)
    // The very name first ("bear"), then a word of it, the start of one ("bearded"), and the other words.
    const ranked = groups.flatMap(([, list]) =>
      list.flatMap((e) => {
        const name = fold(e[1])
        if (name === words.join(' ')) return { e, rank: 0 }
        if (words.every((w) => has(`${name} `, `${w} `))) return { e, rank: 1 }
        if (words.every((w) => has(name, w))) return { e, rank: 2 }
        return words.every((w) => has(`${name} ${fold(e[2])}`, w)) ? { e, rank: 3 } : []
      }),
    )
    return ranked.length ? ([['', ranked.sort((a, b) => a.rank - b.rank).map((r) => r.e)]] as Groups) : []
  }, [groups, asked])
  return (
    <div role="group" aria-label="All icons" className="flex min-h-0 min-w-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button type="button" size="icon" variant="ghost" onClick={onBack} aria-label="Back to a few icons" title="Back" className="shrink-0 max-md:size-11">
          <ArrowLeft />
        </Button>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // Not the form's: it picks the first one found.
            e.preventDefault()
            if (q.trim() && found.length) onPick(found[0][1][0][0])
          }}
          placeholder="Find an icon"
          aria-label="Find an icon"
          autoComplete="off"
          className="field h-9 min-w-0 flex-1 px-3 text-base max-md:h-11 md:text-sm"
        />
      </div>
      <div className="h-64 overflow-y-auto overscroll-contain max-md:h-[34dvh]">
        {found.map(([name, list]) => (
          <Group key={name} name={name} list={list} icon={icon} onPick={onPick} />
        ))}
        {groups === 'failed' ? (
          <p className="p-2 text-sm text-muted-foreground">Couldn’t load the icons. Go back and try again.</p>
        ) : (
          groups && !found.length && <p className="p-2 text-sm text-muted-foreground">No icon by that name.</p>
        )}
      </div>
    </div>
  )
}

const Group = memo(function Group({ name, list, icon, onPick }: { name: string; list: Emoji[]; icon: string; onPick: (icon: string) => void }) {
  return (
    // Drawn as it scrolls into view: there are some 1,900.
    <section aria-label={name || 'Found'} className="[contain-intrinsic-height:auto_800px] [content-visibility:auto]">
      {name && <h3 className="px-1 pt-2 pb-1 text-xs font-semibold text-muted-foreground">{name}</h3>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] max-md:grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]">
        {list.map(([e, label]) => (
          <button
            key={e}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={sameEmoji(e, icon)}
            onClick={() => onPick(e)}
            className={cn('grid h-9 place-items-center rounded-md text-xl hover:bg-accent max-md:h-11', sameEmoji(e, icon) && 'bg-accent ring-1 ring-primary ring-inset')}
          >
            {e}
          </button>
        ))}
      </div>
    </section>
  )
})
