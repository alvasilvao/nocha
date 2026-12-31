import { useLoaderData } from '@tanstack/react-router'
import type { LucideProps } from 'lucide-react'
import { FolderMark } from '#/components/FolderMark'
import { ProjectMark } from '#/components/ProjectMark'

// Only the project root gets /:. Its parent and its subfolders keep their own signs.
export function FolderSign({ folder, first, ...props }: { folder: string; first?: boolean } & LucideProps) {
  const project = useLoaderData({ from: '__root__', select: (d) => d?.projects?.some((p) => p.folder === folder) ?? false })
  if (project) return <ProjectMark aria-label="Project" {...props} />
  return first ? null : <FolderMark aria-label="Folder" {...props} />
}
