// Settings → Phone & devices: Nocha on other devices, and what's shared to it.
import { Group, Row, Section } from '#/components/settings/parts'
import { Bookmarklet } from '#/components/Bookmarklet'
import { HowTo } from '#/components/HowTo'
import { PhoneAccess } from '#/components/PhoneAccess'
import { ShareShortcut } from '#/components/ShareShortcut'
import type { SettingsProps } from '#/components/settings/props'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { SHARE_LINK, SHARE_TEXT } from '#/lib/settings'

/** `open`: it's the section on screen. */
export function PhoneSettings({ settings, change, open, className }: SettingsProps & { open: boolean; className?: string }) {
  return (
    <Section id="phone" title="Phone & devices" about="Open Nocha on your other devices, and send things to it." className={className}>
      <PhoneAccess />
      <Group title="Sharing to Nocha" about="What you share opens in Nocha with this picked. A tap saves it.">
        {(
          [
            ['shareLink', 'Links go to', SHARE_LINK],
            ['shareText', 'Text goes to', SHARE_TEXT],
          ] as const
        ).map(([key, label, choices]) => (
          <Row key={key} label={label}>
            <ToggleGroup type="single" variant="outline" value={settings[key]} onValueChange={(v) => v && change({ [key]: v })}>
              {choices.map((c) => (
                <ToggleGroupItem key={c.id} value={c.id} className="px-3">
                  {c.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Row>
        ))}
      </Group>
      {open && (
        <Group title="How to share">
          <HowTo title="From an iPhone">
            <ShareShortcut />
          </HowTo>
          <HowTo title="From Android">
            <p>Install Nocha from Chrome. It’s then in the share sheet.</p>
          </HowTo>
          <HowTo title="From a computer">
            <Bookmarklet />
          </HowTo>
        </Group>
      )}
    </Section>
  )
}
