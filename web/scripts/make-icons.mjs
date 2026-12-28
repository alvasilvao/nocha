#!/usr/bin/env node
// Draws Nocha's icons into public/icons/ and its logo into public/brand/.
// The mark is Cards: two rounded cards, one over the other, with a gap cut between them, on a tile.
// All three take the palette's colours (COLOURS).
//   icon-<palette>.svg       browser tab
//   icon-<palette>-dot.svg   browser tab with unread messages (a dot, top right)
//   apple-touch-<palette>.png  iPhone Home Screen, 180×180, full-bleed (iOS rounds the corners)
//   icon-<palette>-192.png / -512.png  the web app manifest (manifest[.]webmanifest.ts), also maskable:
//     the mark stays inside Android's safe zone (the middle 80%), so a circle or squircle crop keeps it whole
//   brand/nocha-mark.svg, nocha-logo.svg, nocha-logo-light.svg  the mark alone, and mark plus wordmark (dark text,
//     and cream for dark backgrounds). The wordmark is live text in Lato Black: it needs Lato where it is shown.
//   src/lib/icon-version.ts  a hash of all of the above: the app adds it to the icons' URLs (?v=…), so a
//     browser that kept the old icons (they keep their names) fetches the new ones.
// Run from web/: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import sharp from 'sharp'

// Each palette's icon, in its light-mode colours (styles.css) as hex: the tile (--subtle), the card behind
// (--primary) and the one in front (--sidebar, the panel). Cream & cobalt is Nocha's own: cream, cobalt, orange;
// Bright cobalt is the same on a cobalt tile.
const CREAM = '#f3ede1'
const INK = '#1a1c2b'
const COBALT = '#2a3fd1'
const ORANGE = '#ff5a36'
const COLOURS = {
  cobalt: { tile: CREAM, back: COBALT, front: ORANGE },
  white: { tile: '#f1f2f8', back: COBALT, front: '#1a2366' },
  ink: { tile: '#ede7da', back: COBALT, front: '#191b2a' },
  coral: { tile: '#f3ede1', back: ORANGE, front: '#191b2a' },
  bright: { tile: '#2839ba', back: CREAM, front: ORANGE },
  pine: { tile: '#ebe7d9', back: '#157a62', front: '#12372f' },
}
// Unread dot: red, except on coral, where red would not stand out.
const DOT = { coral: COBALT }

const OUT = 'public/icons'
const BRAND = 'public/brand'

// The mark on a 64×64 grid: the back card 32 square at (11, 11), the front card 29 square at (24, 24), both radius 9.
// A rounded square a little bigger than the front card is masked out of the back card, so a gap shows
// whatever is behind (the tile, or the page) between the two.
function mark(a, b, id = 'gap') {
  return `<mask id="${id}"><rect width="64" height="64" fill="#fff"/><rect x="20" y="20" width="37" height="37" rx="12" fill="#000"/></mask>` +
    `<rect x="11" y="11" width="32" height="32" rx="9" fill="${a}" mask="url(#${id})"/>` +
    `<rect x="24" y="24" width="29" height="29" rx="9" fill="${b}"/>`
}
const cards = (p) => mark(COLOURS[p].back, COLOURS[p].front)

function svg(palette, { dot = false } = {}) {
  const tile = `<rect width="64" height="64" rx="14" fill="${COLOURS[palette].tile}"/>${cards(palette)}`
  if (!dot) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${tile}</svg>\n`
  // The dot is cut out of the icon with a transparent ring, so it reads on any tab bar.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<mask id="m"><rect width="64" height="64" fill="#fff"/><circle cx="52" cy="12" r="15" fill="#000"/></mask>` +
    `<g mask="url(#m)">${tile}</g>` +
    `<circle cx="52" cy="12" r="11" fill="${DOT[palette] ?? '#ef4444'}"/></svg>\n`
}

// Home Screen and manifest: a full-bleed square with the mark a little smaller (10 units of margin on 64),
// so iOS's rounded corners and Android's masks don't crowd it.
function squarePng(palette, size) {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 84 84" width="${size}" height="${size}">` +
    `<rect x="-10" y="-10" width="84" height="84" fill="${COLOURS[palette].tile}"/>${cards(palette)}</svg>`
  return sharp(Buffer.from(s)).png().toBuffer()
}

// Logo: the mark (no tile) and "Nocha" in Lato Black, set tight.
function logo(a, b, text) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 212 64" role="img" aria-label="Nocha">` +
    `<g transform="translate(-8 0)">${mark(a, b)}</g>` +
    `<text x="60" y="50" font-family="Lato, sans-serif" font-weight="900" font-size="52" letter-spacing="-1.7" fill="${text}">Nocha</text></svg>\n`
}

const hash = createHash('sha256')
function put(path, data) {
  writeFileSync(path, data)
  hash.update(path).update(data)
}

mkdirSync(OUT, { recursive: true })
mkdirSync(BRAND, { recursive: true })
for (const p of Object.keys(COLOURS)) {
  put(join(OUT, `icon-${p}.svg`), svg(p))
  put(join(OUT, `icon-${p}-dot.svg`), svg(p, { dot: true }))
  for (const [size, name] of [[180, `apple-touch-${p}.png`], [192, `icon-${p}-192.png`], [512, `icon-${p}-512.png`]]) {
    put(join(OUT, name), await squarePng(p, size))
  }
}
put(join(BRAND, 'nocha-mark.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="9 9 46 46" role="img" aria-label="Nocha">${mark(COBALT, ORANGE)}</svg>\n`)
put(join(BRAND, 'nocha-logo.svg'), logo(COBALT, ORANGE, INK))
put(join(BRAND, 'nocha-logo-light.svg'), logo(CREAM, ORANGE, CREAM))
writeFileSync('src/lib/icon-version.ts',
  '// Written by scripts/make-icons.mjs: a hash of the icons and logo it drew. Don\'t edit.\n' +
  `export const ICON_VERSION = '${hash.digest('hex').slice(0, 10)}'\n\n` +
  '/** An icon\'s URL with the version, so a change to the icons is a new URL (browsers keep icons long). */\n' +
  'export const iconUrl = (path: string) => `${path}?v=${ICON_VERSION}`\n')
console.log(`icons written to ${OUT}/, logo to ${BRAND}/`)
