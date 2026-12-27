import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// L'app est publiée sur GitHub Pages à l'adresse /mon-edition/
export default defineConfig({
  base: '/mon-edition/',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Mon Édition',
        short_name: 'Édition',
        description: 'Ma veille personnelle : éducation, IA, formation.',
        lang: 'fr',
        theme_color: '#1f3a5f',
        background_color: '#faf8f3',
        display: 'standalone',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Les articles viennent de Supabase : on ne met en cache que l'app elle-même.
        navigateFallback: 'index.html',
        // Le traducteur (28 Mo) n'est téléchargé que si on l'active, puis gardé sur l'appareil.
        globIgnores: ['traduction/**'],
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/traduction/'),
          handler: 'CacheFirst',
          options: { cacheName: 'traducteur', cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
});
