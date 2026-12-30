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
            <p>Open Nocha in Chrome on your phone and install it from the browser menu. Nocha then appears in the Android share sheet.</p>
            <ul className="list-disc space-y-2 pl-5">
              <li>To save a page, tap <b>Share</b> in Chrome’s menu, choose <b>Nocha</b>, then tap <b>Read later</b> or <b>Task</b>.</li>
              <li>To save a passage, touch and hold a word, drag the handles, then tap <b>Share</b> in the selection menu and choose <b>Nocha</b>. Review it and tap <b>Today</b> or <b>Task</b>.</li>
            </ul>
            <p>A passage includes its source link when the app you share from sends it.</p>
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
