// Whether there's a page of Nocha to step back to. The browser keeps that over a reload, but the server
// can't know it: no until the page is hydrated, so both draw the same at first.
import { useCanGoBack, useHydrated } from '@tanstack/react-router'

export function useCanStepBack() {
  const can = useCanGoBack()
  return useHydrated() && can
}
