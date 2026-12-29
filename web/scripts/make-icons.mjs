#!/usr/bin/env node
// Draws Nocha's icons into public/icons/ and its logo into public/brand/.
// The mark is Nocha's three signs in a row, : ~ @ (notes, channels, agents), on a tile, in the palette's colours (COLOURS).
//   icon-<palette>.svg       browser tab
//   icon-<palette>-dot.svg   browser tab with unread messages (a dot, top right)
//   apple-touch-<palette>.png  iPhone Home Screen, 180×180, full-bleed (iOS rounds the corners)
//   icon-<palette>-192.png / -512.png  the web app manifest (manifest[.]webmanifest.ts), also maskable:
//     the mark stays inside Android's safe zone (the middle 80%), so a circle or squircle crop keeps it whole
//   brand/nocha-mark.svg, nocha-logo.svg, nocha-logo-light.svg  the mark alone, and mark plus wordmark (dark text,
//     and cream for dark backgrounds). The wordmark is Figtree 800 as outlines, so it needs no font.
//   src/lib/icon-version.ts  a hash of all of the above: the app adds it to the icons' URLs (?v=…), so a
//     browser that kept the old icons (they keep their names) fetches the new ones.
// Run from web/: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import sharp from 'sharp'

// Each palette's icon, in its light-mode colours (styles.css) as hex: the tile, the : and the other two signs (~ @).
// Cream & cobalt is Nocha's own: cream, cobalt, orange; Bright cobalt is the same on a cobalt tile.
const CREAM = '#f3ede1'
const INK = '#1a1c2b'
const COBALT = '#2a3fd1'
const ORANGE = '#ff5a36'
const COLOURS = {
  cobalt: { tile: CREAM, colon: ORANGE, signs: COBALT },
  white: { tile: '#f1f2f8', colon: '#1a2366', signs: COBALT },
  ink: { tile: '#ede7da', colon: '#191b2a', signs: COBALT },
  coral: { tile: '#f3ede1', colon: ORANGE, signs: '#191b2a' },
  bright: { tile: '#2839ba', colon: ORANGE, signs: CREAM },
  pine: { tile: '#ebe7d9', colon: '#157a62', signs: '#12372f' },
}
// Unread dot: red, except on coral, where red would not stand out.
const DOT = { coral: COBALT }

const OUT = 'public/icons'
const BRAND = 'public/brand'

// The mark, its left edge at x = 0 and centred on y = 0. `tight` is for the small icons: the signs closer together
// and a little heavier, so they come out larger and clearer at a browser tab's size.
const ROW = { gap: 9, wave: 8, ring: 5.5 }
const TIGHT = { gap: 5.5, wave: 9, ring: 6 }
const rowWidth = ({ gap, wave, ring }) => 12 + gap + 32 + wave + gap + 39 + ring
const ROW_HEIGHT = 39 + ROW.ring
function mark(colon, signs, shape = ROW) {
  const { gap, wave, ring } = shape
  const line = `fill="none" stroke="${signs}" stroke-linecap="round" stroke-linejoin="round"`
  const waveX = 12 + gap + 16 + wave / 2
  const atX = rowWidth(shape) - 19.5 - ring / 2
  return `<g fill="${colon}"><circle cx="6" cy="-11" r="6"/><circle cx="6" cy="11" r="6"/></g>` +
    `<path transform="translate(${waveX} 0)" d="M-16 6C-14 -6.5 -7 -8 0 0S14 6.5 16 -6" ${line} stroke-width="${wave}"/>` +
    `<g transform="translate(${atX} 0)" ${line} stroke-width="${ring}"><circle r="7"/>` +
    `<path d="M7 -7V2.5C7 11 19.5 10.5 19.5 0A19.5 19.5 0 1 0 11.5 15.8"/></g>`
}
// The mark `width` wide, in the middle of a 64×64 tile (or lower, at `y`).
const onTile = (p, width, shape, y = 32) =>
  `<g transform="translate(${32 - width / 2} ${y}) scale(${(width / rowWidth(shape)).toFixed(4)})">${mark(COLOURS[p].colon, COLOURS[p].signs, shape)}</g>`

function svg(palette, { dot = false } = {}) {
  const tile = `<rect width="64" height="64" rx="14" fill="${COLOURS[palette].tile}"/>${onTile(palette, 56, TIGHT, dot ? 41 : 32)}`
  if (!dot) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${tile}</svg>\n`
  // The dot is cut out of the icon with a transparent ring, so it reads on any tab bar. The mark sits lower, clear of it.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<mask id="m"><rect width="64" height="64" fill="#fff"/><circle cx="52" cy="12" r="15" fill="#000"/></mask>` +
    `<g mask="url(#m)">${tile}</g>` +
    `<circle cx="52" cy="12" r="11" fill="${DOT[palette] ?? '#ef4444'}"/></svg>\n`
}

// Home Screen and manifest: a full-bleed square with the mark 50 wide on 64, inside the circle Android may crop to.
function squarePng(palette, size) {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">` +
    `<rect width="64" height="64" fill="${COLOURS[palette].tile}"/>${onTile(palette, 50, ROW)}</svg>`
  return sharp(Buffer.from(s)).png().toBuffer()
}

// Logo: the mark (no tile) and "Nocha" in Figtree 800, set tight, as outlines (52 px, baseline at y = 0).
const WORD = 'M3.5 0V-36.4H12.3L28.3 -14.2V-36.4H36.7V0H28.3L11.9 -22.8V0ZM53.9 0.6Q49.8 0.6 46.6 -1.1Q43.5 -2.9 41.7 -5.9Q39.9 -9 39.9 -13Q39.9 -17 41.7 -20.1Q43.4 -23.1 46.6 -24.9Q49.7 -26.6 53.7 -26.6Q57.8 -26.6 61 -24.9Q64.1 -23.1 65.9 -20.1Q67.6 -17 67.6 -13Q67.6 -9 65.9 -5.9Q64.1 -2.9 61 -1.1Q57.9 0.6 53.9 0.6ZM53.9 -6.9Q55.5 -6.9 56.7 -7.6Q57.9 -8.4 58.6 -9.8Q59.3 -11.2 59.3 -13Q59.3 -14.8 58.6 -16.2Q57.9 -17.6 56.6 -18.4Q55.4 -19.1 53.8 -19.1Q52.1 -19.1 50.9 -18.4Q49.7 -17.6 49 -16.2Q48.3 -14.8 48.3 -13Q48.3 -11.2 49 -9.8Q49.7 -8.4 50.9 -7.6Q52.2 -6.9 53.9 -6.9ZM82.9 0.6Q78.8 0.6 75.5 -1.1Q72.3 -2.9 70.5 -5.9Q68.6 -9 68.6 -13Q68.6 -17 70.5 -20.1Q72.3 -23.1 75.5 -24.9Q78.7 -26.6 82.8 -26.6Q86.9 -26.6 90.2 -24.6Q93.5 -22.6 95 -18.7L87.3 -16.1Q86.7 -17.4 85.4 -18.2Q84 -19 82.4 -19Q80.8 -19 79.6 -18.2Q78.4 -17.5 77.7 -16.1Q77 -14.8 77 -13Q77 -11.2 77.7 -9.9Q78.4 -8.6 79.6 -7.8Q80.9 -7 82.5 -7Q84.1 -7 85.4 -7.8Q86.7 -8.7 87.3 -10L95 -7.4Q93.6 -3.6 90.3 -1.5Q87 0.6 82.9 0.6ZM97 0V-36.4H105.1V-22.9Q106.4 -24.7 108.3 -25.7Q110.1 -26.6 112.3 -26.6Q115.5 -26.6 117.6 -25.4Q119.7 -24.1 120.8 -21.5Q121.9 -18.9 121.9 -14.8V0H113.8V-13.3Q113.8 -15.4 113.3 -16.6Q112.8 -17.8 112 -18.4Q111.1 -19 109.9 -19Q107.5 -19.1 106.3 -17.8Q105.1 -16.4 105.1 -13.7V0ZM133.6 0.6Q129 0.6 126.5 -1.4Q123.9 -3.5 123.9 -7.3Q123.9 -11.4 126.6 -13.5Q129.2 -15.5 134 -15.5H140.3Q140.1 -17.6 139.1 -18.7Q138.2 -19.9 136 -19.9Q134.6 -19.9 133.5 -19.2Q132.4 -18.5 131.6 -17.4L124.5 -19.7Q125.4 -21.6 126.9 -23.2Q128.5 -24.8 130.7 -25.7Q132.9 -26.6 135.9 -26.6Q140 -26.6 142.8 -25.1Q145.6 -23.6 147 -20.9Q148.4 -18.2 148.4 -14.5L148.3 0H140.7L140.6 -2.7Q139.5 -1 137.8 -0.2Q136 0.6 133.6 0.6ZM135.4 -5.5Q136.9 -5.5 138 -6.1Q139.2 -6.8 139.8 -7.8Q140.5 -8.9 140.5 -10.1V-10.3H137Q134.4 -10.3 133.3 -9.6Q132.2 -8.8 132.2 -7.5Q132.2 -6.6 133 -6Q133.9 -5.5 135.4 -5.5Z'
function logo(colon, signs, text) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 282 64" role="img" aria-label="Nocha">` +
    `<g transform="translate(2 32)">${mark(colon, signs)}</g>` +
    `<path transform="translate(131 50)" d="${WORD}" fill="${text}"/></svg>\n`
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
put(join(BRAND, 'nocha-mark.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-ROW_HEIGHT / 2} ${rowWidth(ROW)} ${ROW_HEIGHT}" role="img" aria-label="Nocha">${mark(ORANGE, COBALT)}</svg>\n`)
put(join(BRAND, 'nocha-logo.svg'), logo(ORANGE, COBALT, INK))
put(join(BRAND, 'nocha-logo-light.svg'), logo(ORANGE, CREAM, CREAM))
writeFileSync('src/lib/icon-version.ts',
  '// Written by scripts/make-icons.mjs: a hash of the icons and logo it drew. Don\'t edit.\n' +
  `export const ICON_VERSION = '${hash.digest('hex').slice(0, 10)}'\n\n` +
  '/** An icon\'s URL with the version, so a change to the icons is a new URL (browsers keep icons long). */\n' +
  'export const iconUrl = (path: string) => `${path}?v=${ICON_VERSION}`\n')
console.log(`icons written to ${OUT}/, logo to ${BRAND}/`)
