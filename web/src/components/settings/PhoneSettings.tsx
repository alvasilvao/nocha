// Settings → Phone & devices: Nocha on other devices, and what's shared to it.
import { Bookmarklet } from '#/components/Bookmarklet'
import { HowTo } from '#/components/HowTo'
import { PhoneAccess } from '#/components/PhoneAccess'
import { ShareShortcut } from '#/components/ShareShortcut'
import type { SettingsProps } from '#/components/settings/props'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { SHARE_LINK, SHARE_TEXT } from '#/lib/settings'
import { cn } from '#/lib/utils'

/** `open`: it's the section on screen. */
export function PhoneSettings({ settings, change, open, className }: SettingsProps & { open: boolean; className?: string }) {
  return (
    <section id="phone" className={cn('space-y-4', className)}>
      <div>
        <h3 className="text-base font-semibold">Phone & devices</h3>
        <p className="text-sm text-muted-foreground">
          Open Nocha on your other devices, and send things to it.
        </p>
      </div>
      <PhoneAccess />
      <div className="space-y-3 pt-3">
        <div>
          <div className="text-sm font-medium">Sharing to Nocha</div>
          <p className="text-sm text-muted-foreground">What you share opens in Nocha with this picked. A tap saves it.</p>
        </div>
        {(
          [
            ['shareLink', 'Links go to', SHARE_LINK],
            ['shareText', 'Text goes to', SHARE_TEXT],
          ] as const
        ).map(([key, label, choices]) => (
          <div key={key} className="flex flex-wrap items-center gap-3">
            <div className="w-24 text-sm">{label}</div>
            <ToggleGroup type="single" variant="outline" value={settings[key]} onValueChange={(v) => v && change({ [key]: v })}>
              {choices.map((c) => (
                <ToggleGroupItem key={c.id} value={c.id} className="px-3">
                  {c.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ))}
      </div>
      {open && (
        <div className="max-w-lg divide-y rounded-lg border text-sm">
          <HowTo title="From an iPhone">
            <ShareShortcut />
          </HowTo>
          <HowTo title="From Android">
            <p>Install Nocha from Chrome. It’s then in the share sheet.</p>
          </HowTo>
          <HowTo title="From a computer">
            <Bookmarklet />
          </HowTo>
        </div>
      )}
    </section>
  )
}
