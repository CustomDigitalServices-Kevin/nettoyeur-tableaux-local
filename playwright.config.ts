import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173/outils/nettoyeur-tableaux/app/";
const engines = ["chromium", "firefox", "webkit"] as const;
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  use: { baseURL, trace: "retain-on-failure" },
  projects: engines.flatMap((browserName) =>
    (browserName === "chromium" ? [390, 820, 1280, 1440] : [390, 820, 1440]).map((width) => ({
      name: browserName + "-" + String(width),
      use: { browserName, viewport: { width, height: 900 } },
    })),
  ),
  webServer: {
    command: "npm run serve:dist",
    url: baseURL,
    reuseExistingServer: false,
  },
});
