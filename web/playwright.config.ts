import { defineConfig } from '@playwright/test'

const ci = Boolean(process.env.CI)

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:15700' },
  projects: [
    { name: 'app', testIgnore: /globe\.spec/, grepInvert: /@alone/ },
    {
      // Bevy hands each component removal to only one watcher, so a test that waits for one
      // runs once no other page is watching the same fixture.
      name: 'alone',
      testIgnore: /globe\.spec/,
      grep: /@alone/,
      dependencies: ['app'],
      workers: 1,
    },
    {
      // CI has no GPU, and the globe needs WebGL, so Chromium draws it in software.
      // That uses so much CPU that other tests time out, so this runs alone, last,
      // and without the pulse animation.
      name: 'globe',
      testMatch: /globe\.spec/,
      dependencies: ['alone'],
      workers: 1,
      use: {
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
        contextOptions: { reducedMotion: 'reduce' },
      },
    },
  ],
  webServer: [
    { command: 'bun run dev', url: 'http://localhost:15700', reuseExistingServer: true },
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
