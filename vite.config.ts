/// <reference types="vitest" />

import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults } from 'vitest/config';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        minify: false,
        devOptions: {
          enabled: true,
        },
        manifest: {
          theme_color: '#6b7a99',
          icons: [
            {
              src: 'icons/pwa-64x64.png',
              sizes: '64x64',
              type: 'image/png',
            },
            {
              src: 'icons/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'icons/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'icons/maskable-icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: 'screenshots/desktop_home.jpg',
              sizes: '1303x569',
              type: 'image/jpeg',
              form_factor: 'wide',
              label: 'Application',
            },
            {
              src: 'screenshots/mobile_home.jpg',
              sizes: '379x597',
              type: 'image/jpeg',
              form_factor: 'narrow',
              label: 'Application',
            },
          ],
        },
        workbox: {
          // Shows notifications. A change to it has to change the service worker,
          // or browsers would go on with the copy they have
          importScripts: [
            `push-sw.js?v=${createHash('sha256').update(readFileSync('public/push-sw.js')).digest('hex').slice(0, 12)}`,
          ],
          maximumFileSizeToCacheInBytes: 4194304,
          // The app has to start without a server, which takes the
          // translations and the PDF worker as well as the code
          globPatterns: ['**/*.{js,mjs,css,html,json,png,svg,ico,webmanifest}'],
          // Kept by the browser as part of the service worker
          globIgnores: ['push-sw.js'],
          // Don't return index.html for any API calls
          navigateFallbackDenylist: [/^\/api/],

          // API responses are not cached here, the app keeps its own copy of
          // trips. Files it has saved are served from that copy.
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/files/'),
              handler: async ({ request }) => {
                const url = new URL(request.url);
                url.searchParams.delete('download');
                url.searchParams.delete('token');
                const cache = await caches.open('surmai-files');
                return (await cache.match(url.href, { ignoreVary: true })) || fetch(request);
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        // Imports of our own code are written '@src/...' and '@tests/...'
        // rather than walking up with '../../..'.
        '@src': fileURLToPath(new URL('./src', import.meta.url)),
        '@tests': fileURLToPath(new URL('./tests', import.meta.url)),
        ...(mode === 'development' && {
          // See https://github.com/mantinedev/ui.mantine.dev/issues/113
          '@tabler/icons-react': '@tabler/icons-react/dist/esm/icons/index.mjs',
        }),
      },
    },
    server: {
      proxy: {
        '/api': {
          target: process.env.PLAYWRIGHT_TEST_BACKEND || 'http://localhost:9090',
          changeOrigin: false,
        },
        '/site-settings.json': {
          target: process.env.PLAYWRIGHT_TEST_BACKEND || 'http://localhost:9090',
          changeOrigin: false,
        },
        // Surmai's own route for signing an administrator in as their user
        '/impersonate': {
          target: process.env.PLAYWRIGHT_TEST_BACKEND || 'http://localhost:9090',
          changeOrigin: false,
        },
      },
    },
    // The e2e suite serves a build rather than the dev server, so that the
    // browsers are not waiting on modules being compiled on demand.
    preview: {
      proxy: {
        '/api': {
          target: process.env.PLAYWRIGHT_TEST_BACKEND || 'http://localhost:9090',
          changeOrigin: false,
        },
        '/site-settings.json': {
          target: process.env.PLAYWRIGHT_TEST_BACKEND || 'http://localhost:9090',
          changeOrigin: false,
        },
        // Surmai's own route for signing an administrator in as their user
        '/impersonate': {
          target: process.env.PLAYWRIGHT_TEST_BACKEND || 'http://localhost:9090',
          changeOrigin: false,
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      exclude: [...configDefaults.exclude, 'tests/e2e/**'],
      include: ['tests/unit/**/*.{test,spec}.{ts,tsx}'],
      setupFiles: 'vitest.setup.ts',
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.d.ts', 'src/types/**', 'src/main.tsx'],
        reporter: ['text-summary', 'html', 'lcov', 'json-summary'],
        reportsDirectory: 'coverage',
        // Minimum coverage. Raise these as coverage improves, never lower them.
        thresholds: {
          statements: 24,
          branches: 22,
          functions: 16,
          lines: 24,
        },
      },
    },
  };
});
