// A page, or what opens beside one, with nothing to show: an icon, what happened, and where to go from here.
// RouteError.tsx (it couldn't load) and NotHere (there's nothing at that address).
import { useRouter } from '@tanstack/react-router'
import { CloudOff, SearchX } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { useCanStepBack } from '#/hooks/use-can-step-back'
import { goBack } from '#/lib/page-transition'
import { cn } from '#/lib/utils'

export function PageNotice({ icon, title, children, actions, full = false }: { icon: React.ReactNode; title: string; children: React.ReactNode; actions?: React.ReactNode; full?: boolean }) {
  return (
    <div className={cn('grid place-items-center px-6 text-center', full ? 'min-h-dvh' : 'min-h-[50vh] py-16')}>
      <div className="max-w-sm">
        <div className="mx-auto mb-4 grid size-11 place-items-center rounded-full bg-muted text-muted-foreground">{icon}</div>
        <h1 className="text-base font-semibold">{title}</h1>
        <div className="mt-1.5 text-sm text-muted-foreground">{children}</div>
        {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}

/**
 * Nothing at this address: deleted, or a wrong link. The one way to say it, everywhere (the router's default too).
 * `onClose`: it's beside a page, and Back closes it; null: what it's in has its own way out.
 * `away`: Nocha isn't answering, so it may be there after all.
 */
export function NotHere({ what = 'page', away = false, onClose }: { what?: 'page' | 'note' | 'file' | 'folder' | 'channel' | 'message' | 'post' | 'thread'; away?: boolean; onClose?: (() => void) | null }) {
  const router = useRouter()
  const canStepBack = useCanStepBack()
  const back = onClose ?? (canStepBack ? () => goBack(router, 'arrow') : null)
  return (
    <PageNotice
      icon={away ? <CloudOff className="size-5" /> : <SearchX className="size-5" />}
      title={away ? `This ${what} isn’t saved on this device yet` : `This ${what} isn’t here`}
      actions={
        onClose !== null && (
          <>
            {back && (
              <Button variant="outline" size="sm" onClick={back}>
                Back
              </Button>
            )}
            {!onClose && (
              <Button variant={back ? 'ghost' : 'outline'} size="sm" onClick={() => router.history.push('/')}>
                Home
              </Button>
            )}
          </>
        )
      }
    >
      {away ? 'It opens once Nocha answers.' : 'It may have been deleted, or the link is wrong.'}
    </PageNotice>
  )
}
