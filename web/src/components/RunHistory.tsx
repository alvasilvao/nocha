import { useEffect, useState } from 'react'
import { RunStats, searches } from '#/components/RunStats'
import { getRunHistory } from '#/functions/usage'
import { hm, shortDate } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { modelName, money, runModels } from '#/lib/usage'
import type { Run, RunQuery } from '#/lib/usage'

const PAGE = 10

export function RunHistory({ job, agent, from }: RunQuery) {
  const [data, setData] = useState<Run[] | { error: string } | null>(null)
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => {
    let old = false
    getRunHistory({ data: { job, agent, from } }).then(
      (runs) => !old && setData(runs),
      (e) => !old && setData({ error: errorText(e) }),
    )
    return () => { old = true }
  }, [job, agent, from])

  if (!data) return <p className="text-xs text-muted-foreground">Loading runs…</p>
  if ('error' in data) return <p className="text-xs text-destructive">Couldn’t load runs: {data.error}</p>
  if (!data.length) return <p className="text-xs text-muted-foreground">No recorded runs.</p>
  return (
    <div className="space-y-1 text-xs tabular-nums">
      {from === undefined && <RunStats groups={runModels(data)} />}
      <p className="text-muted-foreground">Newest first · Costs at API prices</p>
      <div className="divide-y">
        {data.slice(0, limit).map((run, i) => (
          <details key={i} className="py-2 wrap-anywhere">
            <summary className="cursor-pointer">
              <span className="float-right pl-2 font-medium">{run.cost === null ? 'Unreported' : money(run.cost)}</span>
              {shortDate(run.t * 1000)} {hm(new Date(run.t * 1000))}
              <span className="block text-muted-foreground">{run.main ? modelName(run.main) : Object.keys(run.models).map(modelName).join(' + ') || 'Model unreported'}</span>
            </summary>
            <div className="mt-2 space-y-2 rounded-md bg-muted p-2">
              <p>{run.engine && `${run.engine} · `}{run.turns} {run.turns === 1 ? 'step' : 'steps'}</p>
              {Object.entries(run.models).map(([id, u]) => (
                <div key={id}>
                  <p className="font-medium">
                    {run.main && (run.main === id ? 'Main · ' : 'Supporting · ')}{id} · ${u.cost.toFixed(6)}
                  </p>
                  {run.searches?.[id] != null && <p>{searches(run.searches[id])}</p>}
                  <p className="text-muted-foreground">
                    {(u.in != null || u.out != null || u.read != null || u.write != null) && 'Tokens · '}
                    {[
                      u.in != null && `${u.in.toLocaleString('en')} input`,
                      u.out != null && `${u.out.toLocaleString('en')} output`,
                      u.read != null && `${u.read.toLocaleString('en')} cache read`,
                      u.write != null && `${u.write.toLocaleString('en')} cache write`,
                    ].filter(Boolean).join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
      {limit < data.length && <button type="button" className="py-1 underline" onClick={() => setLimit(limit + PAGE)}>Show older runs</button>}
    </div>
  )
}
