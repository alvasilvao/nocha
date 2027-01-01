import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { archiveProject, newProject, removeProject } from '#/functions/projects'
import { availableAgentName } from '#/lib/dm'
import { errorText } from '#/lib/errors'
import { failed } from '#/lib/notice'
import { askConfirm } from './Ask'
import { projectLink, projectInstructions, type ProjectLink } from '#/lib/projects'
import { IconPick } from './IconPick'
import { SearchSelect } from './ui/search-select'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'

const field = 'mt-1 block w-full rounded-md border bg-background px-3 py-2 font-normal'

export function NewProject({ folders, parent = 'Projects', agentIds, initial = '', close }: { agentIds: string[]; folders: string[]; /** Where a new folder goes. */ parent?: string; initial?: string; close: () => void }) {
  const router = useRouter()
  const [name, setName] = useState(initial.split('/').pop()?.slice(0, 40) ?? '')
  const [customName, setCustomName] = useState<string>()
  const agentName = customName ?? availableAgentName(name, agentIds)
  const [icon, setIcon] = useState('📁')
  const [description, setDescription] = useState('')
  const [existing, setExisting] = useState(initial)
  const [instructions, setInstructions] = useState(projectInstructions)
  const [web, setWeb] = useState(true)
  const [write, setWrite] = useState(true)
  const [remember, setRemember] = useState(true)
  const [sidebar, setSidebar] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (saving) return
    setSaving(true)
    try {
      const result = await newProject({ data: { name, agentName, icon, description, existing, instructions, web, write, sidebar, remember: write && remember } })
      close()
      void router.invalidate().then(() => router.navigate(projectLink(result.id))).catch((e) => failed(e, 'Project created but could not open it'))
    } catch (e) {
      setError(errorText(e))
      setSaving(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) close() }}>
      <DialogContent variant="sheet" className="md:max-w-lg" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>Connect a folder and its README to a dedicated agent.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="space-y-3">
            <label className="block font-medium">Project name
              <input className={field} required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Balcony garden" />
            </label>
            <label className="block font-medium">Agent name
              <input className={field} required maxLength={40} pattern="[a-z0-9][a-z0-9\-]*" title="Use lowercase letters, numbers and hyphens" value={agentName} onChange={(e) => setCustomName(e.target.value)} />
            </label>
            <IconPick icon={icon} onPick={setIcon} quick={['📁', '🌱', '🚲', '💼', '🏠']} required />
          </div>
          <div className="space-y-1">
            <p className="font-medium">Project folder</p>
            <SearchSelect label="Project folder" value={existing} onChange={setExisting} className="w-full justify-between border"
              options={[{ value: '', label: 'Create ' + parent + '/' + (name.trim() || '…') }, ...folders.map((f) => ({ value: f, label: f }))]} />
          </div>
          <label className="block font-medium">What are you working on?
            <textarea className={field} rows={3} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
            <span className="text-xs font-normal text-muted-foreground">Shared with the agent and added to a new README. Existing notes stay as they are.</span>
          </label>
          <details>
            <summary className="cursor-pointer font-medium">Agent instructions</summary>
            <textarea aria-label="Agent instructions" className={field} rows={5} value={instructions} maxLength={3000} onChange={(e) => setInstructions(e.target.value)} />
          </details>
          <div className="space-y-2 rounded-lg bg-muted p-3">
            <p>The agent can read this folder and its own DMs.</p>
            <label className="flex items-center gap-2"><input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} /> Allow web access</label>
            {web && <p className="text-xs text-muted-foreground">A web page could trick the agent into sharing private project notes.</p>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> Allow edits to project notes</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={write && remember} disabled={!write} onChange={(e) => setRemember(e.target.checked)} /> Remember decisions across chats</label>
            {write && remember && <p className="text-xs text-muted-foreground">The agent keeps confirmed decisions and preferences in a new, editable memory note.</p>}
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={sidebar} onChange={(e) => setSidebar(e.target.checked)} /> Show as a sidebar section</label>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={saving || !name.trim()}>{saving ? 'Creating…' : 'Create project'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function useProjectDelete() {
  const router = useRouter()
  return async (p: ProjectLink) => {
    const ok = await askConfirm({
      title: 'Delete ' + p.name + '?',
      body: 'Removes its page, its sidebar section and links to /:' + p.ref + '. The notes, conversations, agent and jobs stay.' +
        (p.archived ? ' Jobs paused when you archived it stay paused.' : ''),
      action: 'Delete project',
      destructive: true,
    })
    if (!ok) return
    try {
      await removeProject({ data: p.id })
      await router.navigate({ to: '/projects' })
      await router.invalidate()
    } catch (e) {
      failed(e, 'Couldn’t delete the project')
    }
  }
}

export function useProjectArchive() {
  const router = useRouter()
  return async (p: ProjectLink) => {
    const action = p.archived ? 'Restore' : 'Archive'
    const ok = await askConfirm({
      title: action + ' ' + p.name + '?',
      body: p.archived
        ? 'Restore the previous sidebar setting and resume only the jobs paused when you archived it.'
        : 'Hide its section and pause its agent’s jobs, and any you give it while it’s archived. Your notes and conversations stay where they are. Restore it from Projects.',
      action,
    })
    if (!ok) return
    try {
      await archiveProject({ data: { id: p.id, archived: !p.archived } })
      await router.invalidate()
    } catch (e) {
      failed(e, 'Couldn’t change the project')
    }
  }
}
