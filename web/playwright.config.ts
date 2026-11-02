import { defineConfig } from '@playwright/test'

const ci = Boolean(process.env.CI)

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:5173' },
  webServer: [
    {
      // Vite only binds one of IPv4 and IPv6 for localhost, which a CI container
      // may not reach. Binding all interfaces is CI only, as it exposes the server.
      command: ci ? 'bun run dev --host' : 'bun run dev',
      url: ci ? 'http://127.0.0.1:5173' : 'http://localhost:5173',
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
