// What every Settings section is made of, so they look alike:
// - Section: the title, a line about it, then its groups.
// - Group: a small heading and a card. In the card, rows with a line between them.
// - Row: what it is on the left (and a hint under it), its control on the right.
// - SwitchRow: a Row to turn on or off, saved at once.
// - Body: anything longer than a row (steps, a form), in a card.
// A list to pick one from is components/ChoiceList.tsx, in a Group too.
import type { ReactNode } from 'react'
import { Switch } from '#/components/ui/switch'
import { cn } from '#/lib/utils'

export function Section({ id, title, about, className, children }: { id: string; title: string; about?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('max-w-2xl space-y-7', className)}>
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {about && <p className="text-sm text-muted-foreground">{about}</p>}
      </div>
      {children}
    </section>
  )
}

/** `list`: its children are <li>. `bare`: no card, for what brings its own. `note`: small print under the card. `id`: for a link straight to it. */
export function Group({ id, title, about, note, list, bare, children }: { id?: string; title?: string; about?: ReactNode; note?: ReactNode; list?: boolean; bare?: boolean; children: ReactNode }) {
  const Card = list ? 'ul' : 'div'
  return (
    <div id={id} className="scroll-mt-20 space-y-2">
      {title && (
        <div>
          <h4 className="text-sm font-medium">{title}</h4>
          {about && <p className="text-xs text-muted-foreground">{about}</p>}
        </div>
      )}
      {bare ? children : <Card className="divide-y rounded-xl border bg-card text-sm">{children}</Card>}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

const row = 'flex min-h-12 items-center gap-3 px-3 py-2'

function Words({ label, hint }: { label: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="font-medium break-words">{label}</div>
      {hint && <div className="text-xs break-words text-muted-foreground">{hint}</div>}
    </div>
  )
}

/** `before`: an icon or a dot at its start. */
export function Row({ label, hint, before, children }: { label: ReactNode; hint?: ReactNode; before?: ReactNode; children?: ReactNode }) {
  return (
    <div className={row}>
      {before}
      <Words label={label} hint={hint} />
      {children}
    </div>
  )
}

export function SwitchRow({ label, hint, checked, disabled, onChange }: { label: string; hint?: ReactNode; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={cn(row, !disabled && 'cursor-pointer')}>
      <Words label={label} hint={hint} />
      <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  )
}

export const Body = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('space-y-3 p-3', className)}>{children}</div>
