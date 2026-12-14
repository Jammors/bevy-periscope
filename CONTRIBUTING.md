# Contributing

## Setup

The repository has two parts:

- `web/` is Periscope itself, built with React, TypeScript and Vite.
- `fixture/` is a headless Bevy app with a wide mix of component and resource types, used for development and tests. It already allows Periscope's address.

Run the fixture:

```sh
cd fixture
cargo run -- [entity_count] [port]   # defaults: 100 entities on port 15702
```

From `web/`:

```sh
bun run test       # unit tests
bun run test:e2e   # browser tests (start the dev server and fixture themselves)
bun run lint
bun run build
```

Before the first browser test run, install Chromium with `bunx playwright install chromium`. The browser tests start their own fixture on port 15702, so stop any fixture you started yourself first. The Globe tests run last and on their own, because drawing WebGL without a GPU is CPU-heavy.

## Pull requests

Work on a branch and open a draft pull request. Commit subjects are plain imperative sentences, such as "Add an Events tab to watch events live".

Periscope has to work with any Bevy app, so code in `web/src` finds everything from the registry and BRP, and never depends on the fixture's types or names. Only the tests and benchmarks may. UI is built from [shadcn](https://ui.shadcn.com) components in `web/src/components/ui/` wherever one fits.

CI runs lint, unit tests, build and the browser tests on pull requests that are ready for review, and on pushes to `main`. A change that only touches Markdown, the licences, the Dependabot config or the issue templates skips them.

If a change is one a user would notice, add a line for it under `## Unreleased` at the top of [CHANGELOG.md](CHANGELOG.md), starting the section if there isn't one. Dependency updates only need a line when they change what Periscope does or which Bevy versions it works with.

## Releasing

Versions follow [semver](https://semver.org). Before 1.0, a change that makes users do something, such as changing their CORS header, raises the minor version (0.1 to 0.2). Anything else raises the patch version.

1. On a branch, rename `## Unreleased` in CHANGELOG.md to the version and date, such as `## 0.2.0 (2026-12-14)`, and add the Bevy version it's tested against below it.
2. Set the same version in `web/package.json` and `fixture/Cargo.toml`, then run `cargo check` in `fixture/` so `Cargo.lock` follows.
3. Commit as "Set the version to 0.2.0", and merge the pull request once CI passes.
4. On `main`, tag the merge and publish the release, with that changelog section as its notes:

   ```sh
   git tag v0.2.0 && git push origin v0.2.0
   gh release create v0.2.0 --title v0.2.0 --verify-tag \
     --notes "$(awk '/^## 0.2.0/{f=1;next} /^## /{if(f)exit} f' CHANGELOG.md)"
   ```

## Bevy versions

Periscope supports Bevy 0.20 and is tested against it. Bevy is still before 1.0 and changes often, so this is how new versions are handled:

- Periscope doesn't depend on Bevy. It's one app that works with whatever connects over BRP. Where a Bevy version changes how BRP behaves, the code in `web/src/brp/` checks what the app supports and handles each version, instead of keeping a branch per version.
- Dependabot checks every week for new versions of Bevy and our other dependencies, and opens PRs for them. Bevy gets its own PR, and CI runs on it, so a new release shows up as a passing or failing PR. A new minor version usually needs the fixture ported before it passes.
- When the fixture moves to a new Bevy version, the previous fixture is kept frozen on a tag, and CI runs a core set of browser tests against it as well. The oldest version is dropped when Periscope stops supporting it.

## Benchmarks

Three scripts in `web/bench/` measure how long views take to load and how long they pause the app. Each starts its own fixture on port 15710, and reads the fixture's `FrameStats` resource for the app's longest frame. Build the fixture first with `cargo build` in `fixture/`.

```sh
bun bench/loaders.ts   # each view's requests, called from Bun
bun bench/views.ts     # each view opened in Chromium, which needs Periscope on localhost:15700
bun bench/trace.ts     # one view in Chromium: its requests over time and the browser's long tasks
```

`loaders.ts` and `views.ts` take world sizes (`1000 10000 50000` by default), `--runs`, `--only` with view names separated by commas, and `--out` to save the results as JSON. `views.ts` is closer to what people see, because the browser sends only about six requests to one server at a time. Run it against `bun run preview` after a build rather than the dev server: in development React runs each load twice, which doubles the requests.

`trace.ts` takes one world size, `--view` with a hash such as `'#/entities'`, `--legend` to time the Spatial legend, and `--profile file.cpuprofile` to save a CPU profile that Chrome DevTools can open. `views.ts` and `trace.ts` take `--gpu` to draw WebGL on the machine's GPU. Without it, headless Chromium draws WebGL on the CPU, so the Globe is much slower than in a normal browser. `trace.ts` prints which renderer it got.
