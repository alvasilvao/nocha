// A job's time zone: mine, wherever I am, or always one place's (job.toml's timezone).
import { useMemo } from 'react'
import { SearchSelect } from '#/components/ui/search-select'
import { zoneOptions } from '#/lib/time-zones'

export function JobZone({ value, onChange, disabled }: { value: string; onChange: (zone: string) => void; disabled?: boolean }) {
  const options = useMemo(() => [{ value: '', label: 'Yours, wherever you are' }, ...zoneOptions(value)], [value])
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs">
      <span>Time zone</span>
      <SearchSelect label="Time zone" className="h-7 border bg-card text-xs" value={value} disabled={disabled} onChange={onChange} options={options} />
      {value && <span className="text-muted-foreground">Its times and dates stay there when you move.</span>}
    </div>
  )
}
