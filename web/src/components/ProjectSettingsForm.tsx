import { Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { saveProjectSettings } from '#/functions/projects'
import { errorText } from '#/lib/errors'
import { agentOfDm } from '#/lib/dm'
import type { ProjectSettings } from '#/lib/projects'
import { IconPick } from './IconPick'
import { ProjectControls } from './ProjectControls'
import { OverviewPick } from './ProjectRepair'
import type { Home } from './ProjectHome'
import { Button } from './ui/button'

const field = 'mt-1 block w-full rounded-md border bg-background px-3 py-2'

export function ProjectSettingsForm({ home }: { home: Home }) {
  const { project, settings } = home
  return (
    <div className="space-y-5">
      <ProjectControls project={project} />
      {home.notes.length > 0 && <OverviewPick home={home} />}
      {project.archived ? <p>To edit its settings, restore this project: long-press or right-click it on <Link to="/projects" className="underline">Projects</Link>.</p> : settings ? (
        <Settings key={settings.version} initial={settings} />
      ) : <p>The project agent is unavailable.</p>}
      <div className="space-y-1 border-t pt-4 text-muted-foreground">
        <Link to="/agents" hash={'agent-' + agentOfDm(project.channel)} className="underline">Its agent on the Agents page</Link>
      </div>
    </div>
  )
}

function Settings({ initial }: { initial: ProjectSettings }) {
  const router = useRouter()
  const [draft, setDraft] = useState(initial)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await saveProjectSettings({ data: draft })
      await router.invalidate()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save() }}>
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <div className="flex items-end gap-3">
          <IconPick required icon={draft.icon} onPick={(icon) => setDraft({ ...draft, icon })} quick={['📁', '🌱', '🚲', '💼', '🏠']} />
          <label className="flex-1">Project name<input className={field} required maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
        </div>
        <label className="block">Project description<textarea className={field} rows={2} maxLength={2000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
        <p className="text-xs text-muted-foreground">
          {initial.custom
            ? 'You changed how this agent’s instructions open, so all of them are below. Change the name and description there too. Clear them to go back to the standard ones.'
            : 'These changes update the agent. Your folder and README stay as they are.'}
        </p>
        <label className="block">Agent name<input className={field} required pattern="[a-z0-9][a-z0-9\-]*" maxLength={40} value={draft.agentName} onChange={(e) => setDraft({ ...draft, agentName: e.target.value })} /></label>
        <label className="block">Agent instructions<textarea className={field} rows={6} maxLength={6000} value={draft.instructions} onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} /></label>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <Button type="submit" disabled={JSON.stringify(initial) === JSON.stringify(draft)}>{pending ? 'Saving…' : 'Save changes'}</Button>
      </fieldset>
    </form>
  )
}
