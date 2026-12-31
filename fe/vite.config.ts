import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'ERP X',
        short_name: 'ERP X',
        description: 'GST-compliant offline-first ERP for Indian SMEs',
        theme_color: '#2563eb',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Enable SW in dev mode so offline behaviour can be tested locally
      devOptions: {
        enabled: true,
        type: 'module',
      },
      workbox: {
        // Pre-cache all built assets so the app shell loads offline
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Never serve index.html for /api/* — let those reach the backend/proxy
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          // API calls — NetworkFirst: fresh data online, cached data offline
          // Only GET requests are cached (POST/PUT/DELETE always go to network)
          {
            urlPattern: /\/api\/v1\/.*/i,
            method: 'GET',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 1600,
  },
  optimizeDeps: {
    include: ['qrcode.react', 'jsbarcode'],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    proxy: {
      "/api": {
        target: process.env.VITE_PROXY_TARGET || "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
});
