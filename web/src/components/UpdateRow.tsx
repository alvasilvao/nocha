// The left panel's row about a new version of Nocha: there's one, or it's going in. Settings → About.
import { Link, useRouter } from '@tanstack/react-router'
import { CircleArrowUp, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageMenu } from '#/components/RowMenu'
import { rowMenuLook, sidebarIcon } from '#/components/sidebar-styles'
import { getUpdate } from '#/functions/update'
import { cn } from '#/lib/utils'

export function UpdateRow({ update, className }: { update: 'available' | 'updating'; className: string }) {
  const router = useRouter()
  // Updated under this page: nothing to say, until the page is the new version's.
  const [over, setOver] = useState(false)
  const updating = update === 'updating'
  useEffect(() => {
    if (!updating) return
    const t = setInterval(() => {
      getUpdate().then(
        (s) => {
          // It failed, or went in.
          if (s.run?.state !== 'updating') void router.invalidate({ filter: (m) => m.routeId === '__root__' })
        },
        // Away while it switches. Back, but not answering this page: it's the new version (__root.tsx reloads).
        () => void fetch('/api/health').then((res) => res.ok && setOver(true), () => {}),
      )
    }, 3000)
    return () => clearInterval(t)
  }, [updating, router])

  if (updating && over) return null
  const Icon = updating ? LoaderCircle : CircleArrowUp
  return (
    <PageMenu title={updating ? 'Updating Nocha…' : 'Update available'}>
      {(ref, menuOpen) => (
        <Link ref={ref} to="/settings/{-$section}" params={{ section: 'about' }} activeProps={{ 'data-status': undefined }} data-menu={menuOpen ? '' : undefined} className={cn(className, rowMenuLook)}>
          <Icon className={cn(sidebarIcon, updating && 'animate-spin')} />
          <span className="flex-1 truncate">{updating ? 'Updating Nocha…' : 'Update available'}</span>
        </Link>
      )}
    </PageMenu>
  )
}
