// What another app shared to Nocha (Android's share sheet, the manifest's share_target): shown to fix,
// then saved with a tap. Where it goes is preselected (Settings → Phone & devices). Opening it saves
// nothing: any site can link here.
import { createFileRoute, Link, useRouter, useRouterState } from '@tanstack/react-router'
import { BookOpen, CalendarPlus, ListTodo } from 'lucide-react'
import { useState } from 'react'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { getSettings, saveSharedLink } from '#/functions/nocha'
import { saveCapture } from '#/functions/voice'
import { errorText } from '#/lib/errors'
import { readShared } from '#/lib/share'

export const Route = createFileRoute('/share')({
  loader: () => getSettings(),
  head: () => ({ meta: [{ title: 'Save to Nocha' }] }),
  component: SharePage,
})

type To = 'later' | 'today' | 'task'

const PLACES = {
  later: { name: 'Read later', icon: <BookOpen />, link: { to: '/later' } },
  today: { name: 'Today', icon: <CalendarPlus />, link: { to: '/c/$channel/{-$thread}', params: { channel: 'journal', thread: undefined } } },
  task: { name: 'To-do', icon: <ListTodo />, link: { to: '/todo' } },
} as const

function SharePage() {
  const settings = Route.useLoaderData()
  const search = useRouterState({ select: (s) => s.location.searchStr })
  const q = new URLSearchParams(search)
  const shared = readShared({ title: q.get('title'), text: q.get('text'), url: q.get('url') })
  // A second share while this page is open starts over.
  return <ShareForm key={search} shared={shared} first={shared.link ? settings.shareLink : settings.shareText} />
}

function ShareForm({ shared, first }: { shared: ReturnType<typeof readShared>; first: To }) {
  const router = useRouter()
  const [text, setText] = useState(shared.text)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<To | null>(null)
  const [error, setError] = useState('')
  // Read later takes the link, not the words: only while they're as shared.
  const link = shared.link && text === shared.text ? shared.link : null
  const places: To[] = link ? ['later', 'today', 'task'] : ['today', 'task']
  const primary = places.includes(first) ? first : 'today'

  const save = async (to: To) => {
    setBusy(true)
    setError('')
    try {
      if (to === 'later') await saveSharedLink({ data: link! })
      else await saveCapture({ data: { to, text, at: Date.now() } })
      setSaved(to)
      void router.invalidate()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PaneHeader title="Save to Nocha" />
      <div className="max-w-lg space-y-3 px-4 py-5 md:px-8">
        {saved ? (
          <>
            <p className="font-medium">Saved to {PLACES[saved].name}. Go back to return to the app you were in.</p>
            <Button asChild variant="outline">
              <Link {...PLACES[saved].link}>Open {PLACES[saved].name}</Link>
            </Button>
          </>
        ) : !shared.text ? (
          <p className="text-muted-foreground">Nothing to save: share text or a link to Nocha from another app.</p>
        ) : (
          <>
            <textarea
              aria-label="What to save"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="field field-sizing-content max-h-[40dvh] min-h-28 w-full resize-none px-3 py-2.5 text-[17px] leading-relaxed [overflow-wrap:anywhere]"
            />
            {error && <p className="text-sm text-destructive">Couldn’t save it: {error}</p>}
            <div className="flex flex-col gap-2">
              {[primary, ...places.filter((p) => p !== primary)].map((to) => (
                <Button
                  key={to}
                  size="lg"
                  variant={to === primary ? 'default' : 'outline'}
                  className="h-12"
                  disabled={busy || !text.trim()}
                  onClick={() => void save(to)}
                >
                  {PLACES[to].icon} {PLACES[to].name}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
