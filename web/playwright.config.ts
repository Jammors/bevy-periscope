import { defineConfig } from '@playwright/test'

const ci = Boolean(process.env.CI)

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:5173' },
  webServer: [
    { command: 'bun run dev', url: 'http://localhost:5173', reuseExistingServer: true },
    {
      command: 'cargo run --manifest-path ../fixture/Cargo.toml',
      port: 15702,
      // A fixture left running may be an old build, which would test the wrong
      // world. Locally this fails instead, so stop it first. CI starts its own.
      reuseExistingServer: ci,
      timeout: 600_000,
    },
  ],
})
