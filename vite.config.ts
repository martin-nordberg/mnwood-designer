import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    solid(),
    VitePWA({
      registerType: "prompt", // ask before activating a new version [ARCH-07]
      injectRegister: false, // registered from src/app/pwa.ts
      includeAssets: ["icons/favicon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        id: "/",
        name: "Emmenwood Designer",
        short_name: "Emmenwood",
        description: "3-D design for traditional woodworking and cabinetmaking",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#0f1a2b",
        theme_color: "#1b2a41",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        // Open .mnwd files from the OS, one window per file [FILE-07, FILE-11].
        file_handlers: [
          {
            action: "/",
            accept: { "application/vnd.emmenwood.mnwd+json": [".mnwd"] },
          },
        ],
        launch_handler: { client_mode: "navigate-new" },
      },
      workbox: {
        // mnwd: the templates [LIB-01], so New from template works offline.
        globPatterns: ["**/*.{js,css,html,svg,png,wasm,json,mnwd}"],
        // The Sherwin-Williams palette is cached when first used, not precached [MAT-14].
        globIgnores: ["**/sherwin-williams-*.js"],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/sherwin-williams-[^/]*\.js$/,
            handler: "CacheFirst",
            options: { cacheName: "palettes" },
          },
        ],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024, // manifold WASM
        navigateFallback: "/index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: "es2023",
    sourcemap: true,
  },
  worker: {
    format: "es",
  },
});
