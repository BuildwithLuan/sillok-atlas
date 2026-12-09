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
        background_color: '#f4f3ef',
        theme_color: '#f4f3ef',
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
          // 글꼴(Pretendard 조각)은 처음 쓸 때 저장
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.woff2'),
            handler: 'CacheFirst',
            options: { cacheName: 'sillok-fonts', expiration: { maxEntries: 120 } },
          },
          // 배경지도(OpenFreeMap): 본 지역 타일·지도 글꼴을 저장해 오프라인에서도 보이게
          {
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org' && url.pathname.endsWith('.pbf'),
            handler: 'CacheFirst',
            options: { cacheName: 'basemap-tiles', expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 60 }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'basemap-meta', expiration: { maxEntries: 20 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
});
