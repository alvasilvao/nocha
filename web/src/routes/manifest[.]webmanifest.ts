// GET /manifest.webmanifest: what makes Nocha an installable web app. On an iPhone, a Home Screen
// app gets push notifications only if it was added with a manifest saying display: standalone.
// Served rather than static so the icon and colour follow the palette chosen on /settings.
import { createFileRoute } from '@tanstack/react-router'
import { db } from '#/server/db.server'
import { THEME_COLOR, cleanSettings } from '#/lib/settings'
import { iconUrl } from '#/lib/icon-version'

export const Route = createFileRoute('/manifest.webmanifest')({
  server: {
    handlers: {
      GET: () => {
        const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
        const { palette, mode } = cleanSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])))
        const colour = THEME_COLOR[palette][mode === 'dark' ? 'dark' : 'light']
        const manifest = {
          name: 'Nocha',
          short_name: 'Nocha',
          id: '/',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          // Android: Nocha in the share sheet, once installed (routes/share.tsx). iOS ignores it.
          share_target: { action: '/share', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
          background_color: colour,
          theme_color: colour,
          icons: [192, 512].map((size) => ({
            src: iconUrl(`/icons/icon-${palette}-${size}.png`),
            sizes: `${size}x${size}`,
            type: 'image/png',
            // The mark sits inside the safe zone (scripts/make-icons.mjs), so Android may crop it to its shape.
            purpose: 'any maskable',
          })),
        }
        return new Response(JSON.stringify(manifest), {
          headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' },
        })
      },
    },
  },
})
