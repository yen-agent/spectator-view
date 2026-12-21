import { defineConfig } from "@playwright/test";

const local = !process.env.BASE_URL;
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 45000,
  webServer: local
    ? [
        {
          command: "npm run backend:dev -- --ip 127.0.0.1 --local",
          url: "http://127.0.0.1:8790/api/health",
          reuseExistingServer: true,
        },
        {
          command: "npm run dev -- --host 127.0.0.1 --strictPort",
          url: "http://127.0.0.1:5190",
          reuseExistingServer: true,
        },
      ]
    : undefined,
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:5190",
    headless: true,
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
      ],
    },
  },
});
