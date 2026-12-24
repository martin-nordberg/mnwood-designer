import { defineConfig } from "@playwright/test";

/** End-to-end tests run against the production build served by `vite preview` [NFR-52]. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // In CI [DEV-05]: no stray test.only, one retry for timing-sensitive tests on a shared
  // runner, and failures annotated on the commit.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  use: {
    baseURL: "http://localhost:4173",
    // Google Chrome, the target browser [NFR-10]; new headless mode supports service workers.
    channel: "chrome",
  },
  webServer: {
    command: "bunx --bun vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
