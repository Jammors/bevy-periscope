import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:5173' },
  webServer: [
    { command: 'bun run dev', url: 'http://localhost:5173', reuseExistingServer: true },
    {
      // In CI, the fixture job has already built this binary.
      command: process.env.CI
        ? '../fixture/target/debug/periscope_fixture'
        : 'cargo run --manifest-path ../fixture/Cargo.toml',
      port: 15702,
      reuseExistingServer: true,
      timeout: 600_000,
    },
  ],
})
