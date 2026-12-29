import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import themePlugin from './themePlugin.mjs';

export default defineConfig({
  // (2026-12-22) Har yig'ilgan versiyaning belgisi — «Posway yangilandi» xabari uchun.
  define: { __BUILD__: JSON.stringify(String(Date.now())) },
  // (2026-12-22) Ikkita sahifa: Posway (index) va mijozlar uchun magazin.
  build: { rollupOptions: { input: { main: 'index.html', magazin: 'magazin.html' } } },
  plugins: [
    themePlugin(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // (2026-12-15) Internetsiz ham ochilishi uchun qurilmada saqlanadi.
      includeAssets: ['icon-192.png', 'logo-wordmark.png', 'apple-touch-icon.png', 'lib/*.js'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,webp,woff2,wasm}'],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // (2026-12-30) Qo'llanmaning harakatli sahifalari: QR orqali ochiladi, qurilmaga saqlanmaydi.
        globIgnores: ['qollanma/**'],
        navigateFallbackDenylist: [/^\/magazin/, /^\/qollanma/],
      },
      manifest: {
        name: 'Posway — Biznes boshqaruvi',
        short_name: 'Posway',
        description: "Posway do'kon va biznes boshqaruv tizimi",
        theme_color: '#0033a0',
        background_color: '#ffffff',
        // (2026-12-05) Vazifalar paneli (taskbar) va sarlavha qatorini ham
        // yashirish uchun ilova ichida "To'liq ekran" tugmasi bor (chap
        // menyuning pastida) — brauzerlar buni faqat tugma bosilganda
        // ruxsat beradi, ilova ochilishi bilan avtomatik qilib bo'lmaydi.
        display: 'standalone',
        start_url: '/',
        // (2026-12-05) Yumaloq ikonka: oq doira, ichida qalin ko'k logo,
        // burchaklari shaffof (Telegram ikonkasi kabi).
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
});
