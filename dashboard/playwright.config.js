import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 30000,
  use: { baseURL: "http://127.0.0.1:5175", ...devices["Desktop Chrome"], channel: "chrome", headless: true },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5175 --strictPort",
    url: "http://127.0.0.1:5175", reuseExistingServer: false,
    env: { VITE_API_URL: "" },
  },
});
