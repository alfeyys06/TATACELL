import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  devtools: {
    apply: "serve",
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "favicon.svg",
        "logo.png",
        "pwa-192x192.png",
        "pwa-512x512.png",
      ],
      manifest: {
        name: "Tata Cell POS & Pembukuan Konter",
        short_name: "Tata Cell POS",
        description:
          "Aplikasi Kasir & Pembukuan Konter Offline-First dengan Sinkronisasi Supabase Cloud",
        lang: "id",
        theme_color: "#8b63f6",
        background_color: "#f5f0ff",
        display: "standalone",
        orientation: "portrait-primary",
        start_url: "/",
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-supabase", test: /@supabase/ },
            {
              name: "vendor-react",
              test: /[\\/]node_modules[\\/](react|react-dom)[\\/]/,
            },
            { name: "vendor-dexie", test: /[\\/]node_modules[\\/]dexie[\\/]/ },
          ],
        },
      },
    },
  },
});
