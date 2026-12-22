// Written by scripts/make-icons.mjs: a hash of the icons and logo it drew. Don't edit.
export const ICON_VERSION = '5f3b2b4b7f'

/** An icon's URL with the version, so a change to the icons is a new URL (browsers keep icons long). */
export const iconUrl = (path: string) => `${path}?v=${ICON_VERSION}`
