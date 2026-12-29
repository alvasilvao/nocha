// GET /manifest.webmanifest: what makes Nocha an installable web app. On an iPhone, a Home Screen
// app gets push notifications only if it was added with a manifest saying display: standalone.
// Served rather than static so the icon and colour follow the palette chosen on /settings.
import { createFileRoute } from '@tanstack/react-router'
import { readSettings } from '#/server/settings.server'
import { THEME_COLOR } from '#/lib/settings'
import { iconUrl } from '#/lib/icon-version'

export const Route = createFileRoute('/manifest.webmanifest')({
  server: {
    handlers: {
      GET: () => {
        const { palette, mode } = readSettings()
        const colour = THEME_COLOR[palette][mode === 'dark' ? 'dark' : 'light']
        const manifest = {
          name: 'Nocha',
          short_name: 'Nocha',
          id: '/',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          // Android: Nocha in the share sheet, once installed (routes/share.tsx). iOS ignores it.
          // It can only put it after a ?: the service worker moves it after a # before anything is sent (public/sw.js).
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
