import { useLoaderData, useRouter } from '@tanstack/react-router'
import { openNewProject } from '#/components/SectionDialogs'
import { askForProject } from '#/lib/ask-project'

/** Starts a project, from `folder` if one is named: by telling Nocha about it, or in the form when nothing answers here. */
export function useNewProject() {
  const router = useRouter()
  const runner = useLoaderData({ from: '__root__', select: (d) => d.runner ?? false })
  return (folder = '') => (runner ? askForProject(router, folder) : openNewProject(folder))
}
