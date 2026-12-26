// Look around, in Finish setting up, where a step is done: its parts, ticked as you do them, then the way to the
// next step. Nothing once it's skipped, or on an install that has none (server/look-around.server.ts).
import { useLoaderData } from '@tanstack/react-router'
import { Circle, CircleCheck } from 'lucide-react'
import { toast } from 'sonner'
import { SetupNext } from '#/components/SetupNext'
import { Button } from '#/components/ui/button'
import { skipWantSteps } from '#/functions/welcome'
import { LOOK_PARTS } from '#/lib/look-around'
import type { LookStep, WantStep } from '#/lib/look-around'
import { failed } from '#/lib/notice'
import { STEPS } from '#/lib/setup-steps'
import { cn } from '#/lib/utils'

/** Skips steps, with Undo. (Open pages follow by themselves.) `here`: this device's own, skipped along (hooks/use-device-steps.ts). */
export async function skipSteps(steps: WantStep[], here?: { names: string[]; set: (skip: boolean) => void }) {
  const names = [...steps.map((s) => STEPS[s].name), ...(here?.names ?? [])]
  const set = async (skip: boolean) => {
    if (steps.length) await skipWantSteps({ data: { steps, skip } })
    here?.set(skip)
  }
  try {
    await set(true)
    toast(names.length > 1 ? 'Skipped' : `Skipped “${names[0]}”`, { action: { label: 'Undo', onClick: () => void set(false).catch(failed) } })
  } catch (e) {
    failed(e)
  }
}

export function LookAround({ step, className }: { step: LookStep; className?: string }) {
  const setup = useLoaderData({ from: '__root__', select: (d) => d.setup })
  if (setup.done.includes(step)) {
    // Every step done: nothing more to say.
    if (!setup.left.length) return null
    return (
      <div className={className}>
        <SetupNext after={step} />
      </div>
    )
  }
  if (!setup.left.includes(step)) return null
  return (
    <section aria-label={STEPS[step].name} className={cn('rounded-xl border bg-card p-3 text-sm', className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{STEPS[step].name}</h2>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => void skipSteps([step])}>
          Skip
        </Button>
      </div>
      <ul className="space-y-1">
        {LOOK_PARTS[step].map((p) => {
          const did = setup.did.includes(p.id)
          return (
            <li key={p.id} className={cn('flex items-center gap-2', did && 'text-muted-foreground')}>
              {did ? <CircleCheck className="size-4 shrink-0 text-success" /> : <Circle className="size-4 shrink-0 text-muted-foreground" />}
              {p.name}
              {did && <span className="sr-only"> (done)</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
