import { dayOf, modelName, money, percent } from '#/lib/usage'
import type { RunModels } from '#/lib/usage'

export function searches(n: number) {
  return `${n.toLocaleString('en')} web ${n === 1 ? 'search' : 'searches'}`
}

export function RunStats({ groups }: { groups: RunModels[] }) {
  if (!groups.length) return null
  return (
    <div className="space-y-2 text-xs tabular-nums">
      <h5 className="font-medium">Job runs by main model</h5>
      {groups.map(({ main, ids, first, last, runs, cost, average, steps, parts }, i) => (
        <div key={i} className="space-y-1 rounded-lg border bg-background p-2 wrap-anywhere">
          <div className="flex items-baseline justify-between gap-2 font-medium">
            <span>{ids.map(modelName).join(' + ') || 'Model unreported'}{i === 0 && ' · Latest'}</span>
            <span>{cost === null ? 'Cost unreported' : money(cost)}</span>
          </div>
          <p className="text-muted-foreground">
            {dayOf(first)}{dayOf(first) !== dayOf(last) && ` – ${dayOf(last)}`} · {runs} {runs === 1 ? 'run' : 'runs'}
            {average !== null && runs > 1 && ` · ${money(average)} a run`} · {Number(steps.toFixed(1))} steps per run
          </p>
          {parts.map((p) => (
            <div key={p.id} className="flex justify-between gap-2 border-t pt-1">
              <div>
                {main ? (p.id === main ? 'Main' : 'Supporting') : 'Role unknown'} · {modelName(p.id)}
                <p className="text-muted-foreground">
                  {p.runs < runs && `${p.runs} of ${runs} runs · `}
                  {p.searches === null ? 'Web searches unreported' : searches(p.searches)}
                </p>
              </div>
              <span className="shrink-0 text-right">
                {money(p.cost)}
                {parts.length > 1 && cost !== null && cost > 0 && (
                  <span className="block text-muted-foreground">{percent(p.cost / cost)}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      ))}
      <p className="text-muted-foreground">Totals include supporting models. Search counts reflect reported requests only.</p>
    </div>
  )
}
