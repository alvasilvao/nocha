// The styles, by id (lib/settings.ts STYLES). To add one: a recipe (default.ts) and its values (default.css,
// imported in styles.css), here and in STYLES.
import { getRouteApi } from '@tanstack/react-router'
import { DEFAULT_SETTINGS } from '#/lib/settings'
import type { Style } from '#/lib/settings'
import type { Parts } from '#/styles/parts'
import { defaultStyle } from '#/styles/default'

export type { Parts }

export const PARTS: Record<Style, Parts> = { default: defaultStyle }

const rootApi = getRouteApi('__root__')

/** The chosen style's recipe (it comes with the page, as the palette does). */
export function useParts(): Parts {
  const style = rootApi.useLoaderData({ select: (d) => d?.settings?.style }) ?? DEFAULT_SETTINGS.style
  return PARTS[style]
}
