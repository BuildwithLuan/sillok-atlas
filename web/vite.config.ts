import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const base = (process.env.BASE_PATH || '/').replace(/\/?$/, '/'); // GitHub Pages면 /sillok-atlas/

export default defineConfig({
  base,
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: '실록지도',
        short_name: '실록지도',
        lang: 'ko',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#efe4c6',
        theme_color: '#d8cfb4',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png}', 'basemap/*.geojson', 'data/counties.json', 'data/counts.json', 'data/stats.json', 'data/search-index.json'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallbackDenylist: [/\/goeul\//, /\/event\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/data\/(county|province|today)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'sillok-data', expiration: { maxEntries: 800 } },
          },
        ],
      },
    }),
  ],
});
