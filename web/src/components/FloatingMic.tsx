// On a phone, the mic at the bottom right of a note or post being edited (on a computer
// the mic is by its 📎). It's the same mic (CaptureButton): its Insert goes into the editor.
// Not on a tab page (the Journal): the tab bar's + is there, and its words go into the editor too.
import { CaptureButton } from '#/components/CaptureButton'
import { isTabPage, useShownPathname } from '#/lib/page-transition'

export function FloatingMic() {
  const pathname = useShownPathname()
  if (isTabPage(pathname)) return null
  return (
    <div className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-40 md:hidden [[data-editor-bar]_&]:bottom-20">
      <CaptureButton floating />
    </div>
  )
}
