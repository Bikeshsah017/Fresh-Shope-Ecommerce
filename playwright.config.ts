import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: "http://127.0.0.1:4063",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
    viewport: { width: 1440, height: 1000 },
  },
  webServer: {
    command: "node scripts/browser-fixture.mjs",
    url: "http://127.0.0.1:4063/ready",
    timeout: 120000,
    reuseExistingServer: false,
  },
  globalTeardown: "./tests/teardown.ts",
});
