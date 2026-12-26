// Make a section, a step of Finish setting up: what a section is, an example, and the button that starts one.
import { createFileRoute, useLoaderData } from '@tanstack/react-router'
import { Check, ChevronDown, FileText, Folder, Hash, LayoutList, Plus } from 'lucide-react'
import { skipSteps } from '#/components/LookAround'
import { PaneHeader } from '#/components/PaneHeader'
import { useNewSection } from '#/components/PanelSections'
import { SetupNext } from '#/components/SetupNext'
import { Button } from '#/components/ui/button'

export const Route = createFileRoute('/new-section')({
  head: () => ({ meta: [{ title: 'Make a section · Nocha' }] }),
  component: NewSection,
})

const EXAMPLE = [
  { icon: Hash, name: 'this-weekend', what: 'a channel' },
  { icon: Folder, name: 'Lisbon', what: 'a folder' },
  { icon: FileText, name: 'Packing list', what: 'a note' },
]

export function NewSection() {
  const add = useNewSection()
  const setup = useLoaderData({ from: '__root__', select: (d) => d.setup })
  const done = setup.done.includes('section')
  return (
    <div>
      <PaneHeader title="Make a section" icon={<LayoutList className="size-5" />} />
      <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 pb-[20vh] text-sm">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">Keep together what goes together</h2>
          <p className="text-muted-foreground">
            A section is a group of your own in the side panel. Give it a name, and put in it the channels, folders and notes you use together: for a
            trip, a project, your home.
          </p>
        </div>
        <figure className="space-y-2">
          <figcaption className="text-xs font-medium text-muted-foreground">For example</figcaption>
          <div className="max-w-xs rounded-xl border bg-card p-3">
            <p className="flex items-center gap-2 font-semibold">
              <ChevronDown aria-hidden className="size-4 text-muted-foreground" /> 🧳 Trip to Lisbon
            </p>
            <ul className="mt-1.5 space-y-1.5 pl-6">
              {EXAMPLE.map(({ icon: Icon, name, what }) => (
                <li key={name} className="flex items-center gap-2">
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1 truncate">{name}</span>
                  <span className="text-xs text-muted-foreground">{what}</span>
                </li>
              ))}
            </ul>
          </div>
        </figure>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Your files stay where they are: a section only changes the side panel.</li>
          <li>A channel moves into its section. Folders and notes can be in several.</li>
          <li>Rename it, reorder it or delete it from its ⋯. Deleting it keeps what was in it.</li>
        </ul>
        {done && (
          <p className="flex items-center gap-2 font-medium">
            <Check aria-hidden className="size-4 text-success" /> Your section is in the side panel
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {done && <SetupNext after="section" />}
          <Button variant={done ? 'outline' : 'default'} onClick={() => void add()}>
            <Plus className="size-4" /> {done ? 'Another section' : 'New section'}
          </Button>
          {setup.left.includes('section') && (
            <Button variant="ghost" className="text-muted-foreground" onClick={() => void skipSteps(['section'])}>
              Skip
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
