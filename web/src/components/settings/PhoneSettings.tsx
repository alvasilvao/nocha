// Settings → Phone & devices: Nocha on other devices, and how to share to it.
import { Group, Section } from '#/components/settings/parts'
import { Bookmarklet } from '#/components/Bookmarklet'
import { HowTo } from '#/components/HowTo'
import { WantEnd } from '#/components/LookAround'
import { PhoneAccess } from '#/components/PhoneAccess'
import { ShareShortcut } from '#/components/ShareShortcut'

/** `open`: it's the section on screen. */
export function PhoneSettings({ open, className }: { open: boolean; className?: string }) {
  return (
    <Section id="phone" title="Phone & devices" about="Open Nocha on your other devices, and send things to it." className={className}>
      <PhoneAccess />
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
      {open && <WantEnd step="phone" />}
    </Section>
  )
}
