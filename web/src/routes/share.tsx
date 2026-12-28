// What another app shared to Nocha (Android's share sheet, the manifest's share_target): shown to fix,
// then saved with a tap, in a card like the capture sheet's (components/CaptureSheet.tsx). A link goes to Read later, which adds it to today's
// note too; anything else to today's note. Either can be a to-do instead. Once saved it closes, with a toast. Opening it saves nothing: any site can link here.
import { createFileRoute, useRouter, useRouterState } from '@tanstack/react-router'
import { BookOpen, CalendarPlus, ListTodo, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Small } from '#/components/CaptureSheet'
import { preview, toastCaptured } from '#/components/capture-toast'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { saveSharedLink } from '#/functions/saved'
import { saveCapture } from '#/functions/voice'
import { errorText } from '#/lib/errors'
import { readShared } from '#/lib/share'
import { channelLink } from '#/lib/channel-link'

export const Route = createFileRoute('/share')({
  head: () => ({ meta: [{ title: 'Save to Nocha' }] }),
  component: SharePage,
})

type To = 'later' | 'today' | 'task'

const PLACES = {
  later: { name: 'Read later', short: 'Later', icon: <BookOpen /> },
  today: { name: 'Today', short: 'Today', icon: <CalendarPlus /> },
  task: { name: 'To-do', short: 'Task', icon: <ListTodo /> },
} as const

function SharePage() {
  const search = useRouterState({ select: (s) => s.location.searchStr })
  const q = new URLSearchParams(search)
  const shared = readShared({ title: q.get('title'), text: q.get('text'), url: q.get('url') })
  // A second share while this page is open starts over.
  return <ShareForm key={search} shared={shared} />
}

function ShareForm({ shared }: { shared: ReturnType<typeof readShared> }) {
  const router = useRouter()
  const [text, setText] = useState(shared.text)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Read later takes the link, not the words: only while they're as shared.
  const link = shared.link && text === shared.text ? shared.link : null
  const primary: To = link ? 'later' : 'today'
  const places: To[] = [primary, 'task']

  // In place of this page: Back goes to the app or page it was shared from, not to the form again.
  const close = () => router.navigate({ to: '/', replace: true })

  const save = async (to: To) => {
    setBusy(true)
    setError('')
    try {
      if (to === 'later') {
        await saveSharedLink({ data: link! })
        toast('Saved to Read later and today’s note', {
          icon: '🔖',
          description: preview(link!.title || link!.url),
          action: { label: 'Open', onClick: () => void router.navigate({ to: '/later' }) },
        })
      } else {
        const r = await saveCapture({ data: { to, text, at: Date.now() } })
        toastCaptured(r, text, {
          icon: '📝',
          open: () => void router.navigate(channelLink('journal')),
          refresh: () => void router.invalidate(),
        })
      }
      void close().then(() => router.invalidate())
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && void close()}>
      <DialogContent
        showCloseButton={false}
        // A stray tap beside the card mustn't lose what was shared.
        onInteractOutside={(e) => e.preventDefault()}
        // The main button, not the box: the keyboard would cover the buttons.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-primary]')?.focus()
        }}
        className="flex max-h-[calc(100dvh-2rem)] max-w-[min(26rem,calc(100%-2rem))] flex-col gap-0 rounded-2xl border-0 p-5 shadow-2xl sm:max-w-[26rem] md:p-6"
      >
        <div className="flex items-center">
          <DialogTitle className="text-[15px] leading-normal font-bold">Save to Nocha</DialogTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            className="-my-2 -mr-2 ml-auto size-11 text-muted-foreground [&_svg:not([class*=size-])]:size-5"
            aria-label="Close"
            title="Close"
            onClick={() => void close()}
          >
            <X />
          </Button>
        </div>
        <DialogDescription className="sr-only">What another app shared, and where to save it</DialogDescription>

        {!shared.text ? (
          <p className="mt-4 text-sm text-muted-foreground">Nothing to save: share text or a link to Nocha from another app.</p>
        ) : (
          <>
            <textarea
              aria-label="What to save"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="field field-sizing-content mt-4 max-h-[40dvh] min-h-36 w-full resize-none rounded-lg px-3 py-2.5 text-[17px] leading-relaxed [overflow-wrap:anywhere]"
            />
            {error && <p className="mt-2 text-sm text-destructive">Couldn’t save it: {error}</p>}
            <div className="mt-4 flex gap-2.5">
              {places
                .filter((p) => p !== primary)
                .map((to) => (
                  <Small
                    key={to}
                    icon={PLACES[to].icon}
                    name={PLACES[to].short}
                    label={`Save to ${PLACES[to].name}`}
                    title={`Save to ${PLACES[to].name}`}
                    disabled={busy || !text.trim()}
                    onClick={() => void save(to)}
                  />
                ))}
              <Button
                size="lg"
                className="h-12 min-w-0 flex-1 gap-1.5 px-2.5 text-[15px]"
                data-primary
                disabled={busy || !text.trim()}
                onClick={() => void save(primary)}
              >
                {PLACES[primary].icon} {PLACES[primary].name}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
