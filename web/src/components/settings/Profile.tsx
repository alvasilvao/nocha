// Settings → Profile: the name and emoji on my posts, and my time zone.
import { Body, Group, Row, Section } from '#/components/settings/parts'
import { TimeZone } from '#/components/settings/TimeZone'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '#/components/ui/button'
import { IconPick } from '#/components/IconPick'
import { IconTile } from '#/components/IconTile'
import type { SettingsProps } from '#/components/settings/props'
import { MAX_NAME, firstGrapheme } from '#/lib/settings'
import type { Settings } from '#/lib/settings'

const QUICK_EMOJI = ['🙂', '😎', '🧗', '🦊', '🐻', '🌵', '🔥', '⭐️', '🚀', '🎧']

/** `unchosen`: no name chosen yet (Finish setting up), so its box starts empty; `next`: the way on.
 * My name and avatar on my posts; saving renames my earlier posts too (functions/settings.ts updateSettings). */
export function Profile({ settings, change, className, zone, unchosen = false, next }: SettingsProps & { className?: string; zone?: string; unchosen?: boolean; next?: ReactNode }) {
  const [name, setName] = useState(unchosen ? '' : settings.name)
  const [emoji, setEmoji] = useState(settings.emoji)
  const save = async (patch: Partial<Settings>) => {
    if (await change(patch)) return
    setName(unchosen ? '' : settings.name)
    setEmoji(settings.emoji)
  }
  const saveName = () => {
    const n = name.trim()
    if (!n) return setName(unchosen ? '' : settings.name)
    setName(n)
    if (unchosen || n !== settings.name) void save({ name: n })
  }
  const pickEmoji = (e: string) => {
    setEmoji(e)
    if (e !== settings.emoji) void save({ emoji: firstGrapheme(e) })
  }
  return (
    <Section id="profile" title="Profile" about="How your posts are signed, the ones already there too." className={className}>
      <Group>
        <Row before={<IconTile icon={emoji} />} label={<span className="block truncate">{name.trim() || settings.name}</span>} hint="How your posts look" />
        <Row label="Name">
          <input
            className="field h-9 w-56 min-w-0 px-3"
            aria-label="Name"
            placeholder="Your name"
            value={name}
            maxLength={MAX_NAME}
            autoComplete="name"
            onChange={(e) => setName(e.target.value.replace(/[\r\n]/g, ''))}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </Row>
        <Row label="Emoji" />
        <Body>
          <IconPick icon={emoji} onPick={pickEmoji} quick={QUICK_EMOJI} required />
        </Body>
      </Group>
      {unchosen && (
        // Leaving the box saves the name, so pressing this does too.
        <Button disabled={!name.trim()} onClick={saveName}>
          Save
        </Button>
      )}
      {zone && <TimeZone zone={zone} />}
      {next}
    </Section>
  )
}
