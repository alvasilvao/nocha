/** When the first of a channel's jobs runs next (its About: server/channel-about.server.ts), or null. */
export function soonest(about: { jobs: { timer: { next: number | null } | null }[] }): number | null {
  const next = about.jobs.map((j) => j.timer?.next).filter((n): n is number => !!n)
  return next.length ? Math.min(...next) : null
}
