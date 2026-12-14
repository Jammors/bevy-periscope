# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Bevy Periscope

A browser-based inspector for running Bevy apps. It talks to them over the Bevy Remote Protocol (BRP), with no server and no crate to add.

## Layout
- `web/`: the app itself (React 19, TypeScript, Vite, Tailwind, shadcn/base-ui, maplibre-gl). It uses **Bun**, not npm: `bun install`, `bun run …`.
- `fixture/`: a headless Bevy 0.20 app with a wide mix of component and resource types, used for development and e2e tests. BRP runs on port 15702.

## Commands
From `web/`:
- `bun run dev`: dev server at http://localhost:15700
- `bun run test`: unit tests (`bun test src`). One file: `bun test src/schema/tree.test.ts`. By name: `bun test src -t 'fills structs'`.
- `bun run test:e2e`: Playwright. It starts its own dev server and fixture on 15702, so **stop any running fixture first**. Globe tests run last and alone, because WebGL without a GPU is CPU-heavy. One spec: `bunx playwright test e2e/query.spec.ts`. The first run needs `bunx playwright install chromium`. `reuseExistingServer` is only on when `CI` is set, so `CI=1 bunx playwright test …` runs against a fixture that's already running. Tests change the fixture's state (renames, resets, added items), so a second run against the same fixture can fail; judge a failure on a fresh one.
- `bun run lint` (oxlint) and `bun run build` (`tsc -b && vite build`)
- `bun bench/loaders.ts` and `bun bench/views.ts`: benchmarks of how long each view takes to load and how long it pauses the app, at several world sizes. They start their own fixture on 15710 (build it first with `cargo build` in `fixture/`). `views.ts` drives Chromium against `localhost:15700`; run it on `bun run preview` after a build, since dev mode runs each load twice. `bun bench/trace.ts` shows one view's requests over time and the browser's long tasks, with `--profile` for a CPU profile. Results go in `web/bench/results/`, which git ignores. Measure before and after a performance change.

From `fixture/`: `cargo run -- [entity_count] [port]`. The defaults are 100 entities on port 15702.

Before calling a change done, run lint, test and build, plus the e2e specs that cover the area you touched (`web/e2e/*.spec.ts`).

## Architecture
Everything runs in the browser. `App.tsx` shows `views/Connect` until a connection is made, then `views/Workspace`, which holds the tabs and the providers they share.

- `src/brp/`: the BRP layer. `client.ts` speaks JSON-RPC over `fetch`. `callAll` sends separate requests rather than a JSON-RPC batch, because BRP runs a batch one item per frame. `watch` reads `+watch` streams as server-sent events over `fetch`, since `EventSource` can't POST. `world.ts` wraps the `world.*` methods. Its `Connection` carries the client, the methods the app supports, and the type registry. `events.ts` handles observing and triggering events and writing messages, which have separate tabs (`views/EventsView`, `views/MessagesView`). `parts.ts` reads a query that returns many entities in parts that don't overlap, chosen from a sample of entities, so the app answers them over several frames instead of pausing for one long one.
- `src/schema/`: everything is driven by the app's `registry.schema`. Nothing is special-cased per Rust type, because Periscope can't know which types an app uses. `tree.ts` turns a value plus its schema into the editable value tree, `edit.ts` builds defaults, enum variants and BRP paths, and `preview.ts` makes one-line previews. `testSchema.ts` is the shared registry for unit tests.
- `src/lib/route.tsx`: the URL hash (`#/tab?params`) holds the open tab and what each tab has open, so reload, Back and links work. Old hashes (`#/map`) are redirected there. `savedConnection.ts` handles `?app=` links.
- `src/lib/worldChanges.tsx`: a write in one view announces the changed type, so other views showing it reload. `useLive.ts` polls live views (1s by default, slower when loads are slow, opt-in above 20k entities).
- `src/query/`: the query model, running it against `world.query`, and JSON/CSV export.
- `src/map/` has the pure logic for the Visualize and Systems tabs (spatial layout, archetypes, data flow layout, geo, topojson decoding). `src/views/map/` has their React views, including the MapLibre globe.
- `src/ask/`: the Ask panel. `llm.ts` streams from an OpenAI-compatible server such as llama-server, and `agent.ts` runs the tool loop, giving the model BRP tools.
- `src/components/ui/` are shadcn components. `src/components/` are Periscope's own.
- `src/components/ValueTree.tsx` shows and edits a value tree, and every editor in it writes through its `prepare`, which picks a path write or a replacement of the whole value (a list that gets shorter, an immutable component). After a write it shows the written value until the app's next read, so nothing flashes back. An open input holds the value from when editing began, so live updates don't move it under the caret.

Pure logic lives in `.ts` files with a `.test.ts` beside them. Hooks and components are mostly covered by e2e. Imports use the `@/` alias for `src/`.

The dev server's port is fixed (`strictPort`), because Bevy apps allow that exact origin in their CORS headers.

## Fixture and e2e
- The fixture is one example app with a spread of use cases, not the app Periscope is built for. Periscope has to work with any Bevy app, so the code in `web/src` must not depend on the fixture's types, names, components or resources. Find things from the registry and BRP instead. Only tests and dev tools (`web/e2e`, `web/bench`) may rely on the fixture.
- The e2e tests depend on the fixture's names and ordering. For example, resources sort A to Z with `Difficulty` first. `awkward.rs` (hard-to-show values), `busy.rs` (a 30-system `Simulation` schedule) and `signals.rs` (messages and observers, logged to `SignalLog`) keep their resource names sorting after it. Change the fixture and the specs together.
- Specs share one fixture, and files run in parallel. A test that changes the world either works from the value it finds or puts things back afterwards (see the list and checkbox tests in `edit.spec.ts`).
- Playwright projects: `app`, then `alone` (tests tagged `@alone`, one worker, because Bevy hands each component removal to only one watcher), then `globe`.

## Conventions
- Keep dependencies minimal. topojson-client was replaced with ~100 lines of our own code, which is the bar to meet.
- Features must work for any type, from the registry or BRP in general. No per-type widgets or previews.
- Build UI from shadcn components (`src/components/ui/`, added with `bunx shadcn@latest add <name>`) wherever one does what the feature needs, rather than writing our own or using the browser's native control. Leave the generated files as they are unless one has a real bug, and say in the PR when one is changed.
- Reuse our wrappers around shadcn before writing new ones: `Hint` (Tooltip, for controls; text that's only cut short keeps the browser's `title`), `Dropdown` (Select), `Segmented` (ToggleGroup, one choice from a few) and `Suggest` (Base UI's Autocomplete, since shadcn has none that takes free text).
- If the shadcn component is missing something the feature needs, or does it wrongly for this case, don't work around it quietly. Stop and tell the user what's missing or wrong and why it matters, along with the options (accept it, wrap or extend the component, or build our own) and what each costs, and let them choose.
- The only network access at runtime is BRP, the OpenFreeMap tiles for the map, and the local model server for Ask (localhost:8080 by default). Don't add other outbound requests.
- Docs are plain, factual and human-sounding. The README is a short overview: what Periscope is, a feature list, getting started and links. The detail lives elsewhere: `docs/GUIDE.md` (each tab, editing, shortcuts, Ask, and Known limitations, which lists what BRP can't do; keep it current when behaviour changes), `docs/PERFORMANCE.md`, `CONTRIBUTING.md` and `SECURITY.md`. Markdown files have capital names.

## Git and CI
- Remotes: `origin` is GitHub (Jammors/bevy-periscope), where PRs go.
- Work on feature branches and open **draft** PRs on GitHub. Commit subjects are plain imperative sentences (for example "Add an Events tab to watch events live"), not conventional commits.
- CI (`.github/workflows/ci.yml`) **skips draft PRs**. It runs on push to main and on non-draft PRs, so a draft PR shows no checks. Marking a PR ready (`gh pr ready`) starts a run, since the workflow triggers on `ready_for_review`. It runs lint, unit tests, build and e2e against `vite preview` and a prebuilt fixture. A first `changes` job skips the rest when only Markdown, the licences, `.github/dependabot.yml` or the issue templates changed. The jobs skip rather than the workflow not running, so they can be required checks.
- Dependabot (`.github/dependabot.yml`) opens weekly PRs: one grouped PR per ecosystem for minor and patch bumps, a PR per major version, Bevy on its own, and all CI action bumps together. Releases wait a 7-day cooldown.
