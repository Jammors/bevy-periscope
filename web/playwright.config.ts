import { defineConfig } from '@playwright/test'

const ci = Boolean(process.env.CI)

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:5173' },
  webServer: [
    {
      // A cold Vite dev server never reports ready on GitLab's small runners, so
      // CI tests the production build, which the job has already built.
      command: ci ? 'bun run preview' : 'bun run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      stdout: 'pipe',
    },
    {
      // In CI, the fixture job has already built this binary.
      command: ci
        ? '../fixture/target/debug/periscope_fixture'
        : 'cargo run --manifest-path ../fixture/Cargo.toml',
      port: 15702,
      reuseExistingServer: true,
      timeout: 600_000,
    },
  ],
})
