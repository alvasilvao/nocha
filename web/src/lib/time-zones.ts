// Time zones to pick from: Nocha's (Settings → Profile) and a job's own (the Agents page).

/** 'America/Argentina/Buenos_Aires' as people read it. */
export const named = (zone: string) => zone.replaceAll('_', ' ')

/** Every zone the browser knows, and these, which it may know by another name. */
export const zoneOptions = (...also: (string | null)[]) =>
  [...new Set([...also.filter((z): z is string => !!z), 'UTC', ...Intl.supportedValuesOf('timeZone')])].sort().map((z) => ({ value: z, label: named(z) }))
