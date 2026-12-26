type Row = { id: string; title: string; day: string; time: string }

/**
 * A list's rows kept in their order while its data changes (Recent, a note open beside it): each as it is in
 * `now`, in the place and at the time it had; without those gone, and new ones not shown yet. A note's id is its
 * path, so one renamed or moved is one gone and one new since `before`: found by its title, or by being the only one.
 */
export function heldRows<T extends Row>(rows: T[], before: T[], now: T[]): T[] {
  const byId = new Map(now.map((r) => [r.id, r]))
  const had = new Set([...before, ...rows].map((r) => r.id))
  const added = now.filter((r) => !had.has(r.id))
  const gone = rows.filter((r) => !byId.has(r.id))
  const next = (r: T) => {
    if (byId.has(r.id)) return byId.get(r.id)
    const sameTitle = added.findIndex((a) => a.title === r.title)
    if (sameTitle >= 0) return added.splice(sameTitle, 1)[0]
    return gone.length === 1 && added.length === 1 ? added[0] : undefined
  }
  return rows.flatMap((r) => {
    const n = next(r)
    return n ? [{ ...n, day: r.day, time: r.time }] : []
  })
}
