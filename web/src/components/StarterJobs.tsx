import type { StarterWords } from '#/lib/starter-parts'

/** Jobs Nocha comes with, told, not chosen: on Welcome and Superpower your notes. */
export function StarterJobs({ parts }: { parts: StarterWords[] }) {
  return (
    <ul className="space-y-3">
      {parts.map((p) => (
        <li key={p.part} className="flex gap-2">
          <span aria-hidden>{p.icon}</span>
          <span>
            <span className="font-medium">{p.title}</span> <span className="text-xs text-muted-foreground">{p.when}</span>
            <span className="block text-muted-foreground">{p.line}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
