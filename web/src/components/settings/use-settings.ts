// The settings as Settings shows them, and changing one: at once on the page, then saved. Not saved, it goes back.
import { useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { updateSettings } from '#/functions/settings'
import { failed } from '#/lib/notice'
import type { Settings } from '#/lib/settings'

export function useSettings(initial: Settings) {
  const router = useRouter()
  const [settings, setSettings] = useState(initial)
  /** As Nocha has them: what a change that isn't saved goes back to. */
  const saved = useRef(initial)

  const show = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }))
    if (patch.style) document.documentElement.dataset.style = patch.style
    if (patch.palette) document.documentElement.dataset.palette = patch.palette
    if (patch.mode) document.documentElement.dataset.mode = patch.mode
  }

  /** Whether it was saved. */
  const change = async (patch: Partial<Settings>) => {
    show(patch)
    try {
      await updateSettings({ data: patch })
    } catch (e) {
      show(Object.fromEntries(Object.keys(patch).map((k) => [k, saved.current[k as keyof Settings]])))
      failed(e, 'Couldn’t save')
      return false
    }
    saved.current = { ...saved.current, ...patch }
    // The root reloads the settings and renders the same attributes.
    void router.invalidate()
    return true
  }
  return { settings, change }
}
