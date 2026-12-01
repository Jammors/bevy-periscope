<img src="web/src/assets/brand/bird-2048.png" alt="" width="128">

# Bevy Periscope

Periscope is a browser-based inspector for running [Bevy](https://bevy.org) apps. You can browse entities and resources, run queries, edit values, watch and send events, see which systems touch what data, and plot your world on a map, all while the app runs.

It's a static web app that talks to your app over the [Bevy Remote Protocol](https://docs.rs/bevy_remote) (BRP). There's no server to run alongside it and no crate to add to your app: if your app has BRP turned on, Periscope can connect to it.

> [!NOTE]
> Periscope is in early development. Expect rough edges and breaking changes.

![Periscope connecting to a Bevy app, inspecting a unit live, moving it on the map, running a query, browsing the hierarchy and archetypes, showing which systems use a resource, watching and sending events, and zooming into a detailed globe](https://jammor.com/assets/bevy-periscope/periscope-demo.gif)

## Contents

- [Getting started](#getting-started)
- [Features](#features)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Ask: a local model for your game](#ask-a-local-model-for-your-game)
- [Known limitations](#known-limitations)
- [Performance](#performance)
- [Security](#security)
- [Development](#development)
- [License](#license)

## Getting started

### Requirements

| | |
| --- | --- |
| Bevy | 0.20, with the `bevy_remote` and `http` features. See [Bevy versions](#bevy-versions). |
| [Bun](https://bun.sh) | to install and run Periscope |
| Browser | any recent one. The Globe view needs WebGL. |

### 1. Turn on BRP in your app

Add Bevy's remote plugins, and allow Periscope's address to call the app:

```rust
use bevy::{
    prelude::*,
    remote::{RemotePlugin, http::RemoteHttpPlugin},
};

fn main() {
    App::new()
        .add_plugins(DefaultPlugins)
        .add_plugins(RemotePlugin::default())
        .add_plugins(
            RemoteHttpPlugin::default()
                .with_header("Access-Control-Allow-Origin", "http://localhost:5173")
                .with_header("Access-Control-Allow-Headers", "Content-Type"),
        )
        .run();
}
```

Without the two headers, the browser blocks Periscope's requests. Before you ship anything with BRP turned on, read [Security](#security).

### 2. Run Periscope

```sh
cd web
bun install
bun run dev
```

Open <http://localhost:5173> and click **Connect**. The default address is `http://127.0.0.1:15702`, which is BRP's own default.

Periscope remembers the last app it connected to. If the app stops, Periscope notices, and it reconnects when the app comes back.

## Features

Periscope asks your app which BRP methods it supports (`rpc.discover`) and hides any feature that needs a missing one. The Home page lists what's unavailable and why.

The tabs are grouped by what they're about: **World** for what's in your app (Entities, Resources, Query and Types), and **Behaviour** for what it does (Systems, Events and Messages), between Home and Visualize.

### Home

Home shows your app at a glance: how many entities have each of your components, which of your resources exist, and how many matches each saved query has. Click a row to open it.

### Entities and resources

Browse, search and sort entities and resources. Your own entities are listed separately from the ones Bevy uses for resources, systems and observers.

The inspector follows the selected entity or resource live. When the app changes a value, the value is highlighted. When it adds or removes a component, the component appears or disappears. Turn on **Live** to keep the entity list itself up to date.

### Query

Build a query one component at a time, with `with`, `without` and value filters. Results are paged and can refresh live. Saved queries are kept per app, and you can export every match as JSON or CSV.

### Editing

- Every value you can change sits in a box. Click it, or anywhere on its row, to change it where it stands. Enter or clicking away saves it, and Escape puts it back. Each value saves on its own.
- ↑ and ↓ move between values, and Enter edits the one you're on.
- The pencil, or `e`, adds controls to add, remove and rename items in lists, sets and maps.
- Enums change from a dropdown, and their data is edited like any other value. Entities read and can be typed as Bevy prints them, such as `37v0`.
- Values with no type information to go by, such as a type that only has serde support, are edited as JSON.
- Long lists and maps start folded, and show 100 items at a time.
- Add and remove components and resources.
- Spawn, duplicate and despawn entities.
- Copy a component, resource or whole entity as JSON, and spawn a new entity from that JSON, in the same run of your app or a later one.

[Known limitations](#known-limitations) covers what BRP can and can't do here.

### Watch

Pin entities, components and resources to a sidebar that stays visible on every tab. Pinned values update live and can be edited there. Pins are kept per app.

### Systems

See which systems read and write each component and resource, one schedule at a time. There are two views:

- **Flow:** the systems that write each type on the left, the type in the middle, and the systems that read it on the right, so data flows left to right. A system that does both shows on both sides. Rows are ordered so the lines cross as little as possible. Systems are grouped by module, and with more than 20 systems the groups start folded, with one line per type labelled with how many of the group's systems touch it.
- **Matrix:** systems as rows and types as columns, with W or R where one touches the other. It has no lines, so it stays readable for big schedules.

A message's queue, which `MessageReader` reads and `MessageWriter` writes, shows as the message type with a MSG tag. Hover a system or type to see what connects to it, and click to keep it selected. Each node counts what it writes and reads, and types that systems contend for, so they can't run in parallel, are marked. You can search, show only reads or writes, show only conflicts, or show only the selection and its neighbours. The URL keeps the schedule, view and selection.

### Visualize

Visualize shows your world in four views:

- **Hierarchy:** entities as a parent and child tree. Each column is as wide as the longest name in it, up to 40 characters. Longer names are cut in the middle, keeping both ends, and show in full when you hover or focus them.
- **Archetypes:** entities grouped by the set of components they share.
- **Spatial:** entities plotted by position on a 2D plane, which you can switch.
- **Globe:** entities on a 3D globe or a flat world map.

Selecting something shows its live details in a sidebar, with links to open it in Entities or Query.

#### Plotting positions

Spatial and Globe can read positions from any component, not only `Transform`. Pick one of the sources Periscope finds, or choose **Custom…** to name a component and field.

Turn on **Parent links** to draw a line from each entity to its parent. They're off by default, since on a crowded map they cost more to redraw as you drag.

The Globe reads fields named `lat` and `lng`. It also treats `x` as longitude and `y` as latitude, the way `geo_types::Point` stores them. If your data has them the other way round, use **Swap lat and lng**. Any value that can't be a coordinate is counted under **Not plotted** instead of being drawn in the wrong place.

#### Choosing what to plot

Use **Show** above Spatial and Globe to plot only entities with a component, or without one. Bevy applies the filter, so entities left out aren't sent at all. Spatial and Globe share the filter, and the URL keeps it. Click a type in the legend to hide or show its points. That only hides them in the browser, so the legend still counts them.

On a world with more than 75,000 positioned entities, Spatial and Globe plot about 50,000 and offer **Load all**, and **Only yours** leaves out entities that have none of your app's own components. [Performance](#performance) explains both.

#### Globe

The Globe can show each entity as its own point, group nearby entities with a count, or draw a heat map. As points, entities that would cover each other on screen are drawn as one slightly larger marker with a ring, in the colour most of them have. Hover it to see how many it holds, and click it to zoom in until they separate. Zoomed in far enough, every entity is drawn on its own. **Follow** keeps the selected entity in view as it moves, and **Measure** gives the distance between two points along the Earth's surface.

**Parent links** are off by default, as on Spatial, since they slow moving the globe.

While it loads, the Globe shows a loading panel instead of the map, and the map appears once its points are on it and framed, so it doesn't jump about as they arrive. The panel comes back for **Load all** and for a new source or filter, though not for **Refresh** or live updates.

By default the Globe draws country outlines that ship with Periscope, so it works offline and contacts no map service. Set **Map** to **Detailed** for roads and place names from [OpenFreeMap](https://openfreemap.org). That needs internet access, and it requests map tiles for the area you're viewing. None of your app's data is sent.

### Events

The Events tab shows events (`derive(Event)`), which observers see as they're triggered. Watch up to three event types at once, and each event appears in a live log as it fires, with its value. You can pause the log, search it, and open any event to see its full value. The types you're watching are kept in the link. You can also trigger any event type, starting from a value Periscope fills in from the type's schema. The form stays filled in so you can trigger it again.

Periscope can only see event types registered with `#[reflect(Event)]`. See [Known limitations](#known-limitations) for what Bevy does with the events it keeps for Periscope.

### Messages

The Messages tab shows messages (`derive(Message)`), which systems send with `MessageWriter` and read with `MessageReader`. BRP doesn't report which types are messages, so Periscope finds them in the schedules: every type a `MessageReader` or `MessageWriter` uses is listed, with the systems that write and read it. **Systems** on a row shows that message on the Systems tab.

Click a message to write one for your systems to read on their next run. Periscope fills in a starting value from its schema, and keeps the form filled in so you can send it again. A message no system uses isn't listed, but you can type its name. The chosen message is kept in the link.

BRP can't stream messages, so there's no live log as there is for events, and it can't see a system read one. Instead, after you write a message, Periscope checks the resources its readers write and tells you which changed, which is a good sign the message was read. It shows each of those resources' value below, and clicking a resource's name opens it on the Resources tab to edit.

### Types

The Types tab lists every component, resource, event and message type, by crate, with Bevy's own crates folded. **Show every type** adds the rest of the registry, such as the structs that fields hold. Messages come from the schedules, since the registry doesn't say which types are messages.

Each type has a page showing:

- What it is, and the crate it comes from.
- Its fields, an enum's variants, or what a list or map holds. Each links to that type's own page.
- For a component, how many entities have it and the first few of them, with links to list them in Query or show them on Spatial.
- For a resource, its current value.
- For an event or message, a link to watch it or write one.
- The systems that write and read it, in each schedule, with links to the Systems tab.

The shapes button beside a component or resource in the inspector, on Resources and on Home opens its page. So do a type's name on Archetypes, **About this type** on Systems, and **About** followed by its name in the search (`Ctrl K`).

### Search and links

`Ctrl K` (`⌘K` on macOS) opens one search across entities, resources, components, saved queries, views and commands.

The URL records the connected app, the open tab, the selection, the Visualize view and the current query. That means reloading, the Back button and bookmarks all work. If you open a link in another browser, Periscope connects to the app the link names.

## Keyboard shortcuts

Press `?` in Periscope to see the full list. These are the main ones:

| Key | Action |
| --- | --- |
| `Ctrl K` / `⌘K` | Search everything and run commands |
| `0` | Home |
| `1` – `8` | The tabs in order: Entities, Resources, Query, Types, Systems, Events, Messages, Visualize |
| `/` | Search the current page |
| `r` | Refresh Home, Entities or Resources |
| `b` | Switch Entities between your entities and Bevy's |
| `w` | Show or hide the Watch sidebar |
| `a` | Show or hide Ask |
| `j` `k` or `↓` `↑` | Next or previous row or component |
| `gg` `G` | First or last row |
| `l` `h` or `→` `←` | Open or close a row or component |
| `e` | Turn on edit mode |
| `p` | Pin or unpin |
| `y` | Copy as JSON |
| `d` | Delete, after you confirm with `y` |
| `[` `]` | Previous or next page |

## Ask: a local model for your game

Ask lets you chat about your game with a language model running on your own machine or network. Periscope uses the OpenAI-compatible chat API and calls your server straight from the browser, so nothing goes to a hosted service.

At the moment the model knows the names of your game's components and resources, but it can't read entities or values. It's told to say so rather than guess. Tools that let it inspect the world are planned, and will come from a separate MCP server. Ask is already set up for them: every tool call is shown in the conversation, and any tool not marked read-only waits for your approval before it runs.

### Setting up a model server

**llama.cpp:** start `llama-server` with `--jinja`, which it needs for tool calls, and pick a model that supports tool calls:

```sh
llama-server -m your-model.gguf --jinja --port 8080
```

**vLLM:** turn on tool calls with the parser that matches your model, for example `hermes` for Qwen. vLLM rejects requests from web pages by default, so allow Periscope's address:

```sh
vllm serve Qwen/Qwen3-8B --enable-auto-tool-choice --tool-call-parser hermes \
  --allowed-origins '["http://localhost:5173"]'
```

Then open Ask and set the server address: `http://localhost:8080/v1` for llama-server, or `http://localhost:8000/v1` for vLLM. If you leave the model blank, Periscope uses the first model the server lists.

Other OpenAI-compatible servers work too, as long as they accept requests from Periscope's address. If your server needs an API key, the key is stored in your browser and sent only to that server.

Some models, such as Qwen3, think before they answer. Periscope folds the thinking away above each answer. To skip it and get much faster answers from small models, turn off **Let the model think first** in Ask's settings.

## Known limitations

- **Shortening lists:** BRP can't shorten a list in place, so removing a list item replaces the whole component or resource. If that would reset fields that serde skips, Periscope asks first.
- **Immutable components:** these are replaced instead of edited in place, so their hooks run.
- **Maps and sets:** BRP paths can't reach inside a map or set, so changing anything in one writes the whole map or set.
- **Duplicating and pasting:** a copy leaves out `Children`, so no other entity loses its children. Other references to entities, such as `ChildOf`, are kept as they are. If you paste JSON from an earlier run of your app, those references point at whichever entity has that ID now. If your app rejects a component, Periscope adds the rest and tells you which ones it skipped.
- **Removals across tabs:** Bevy delivers each component removal to only one watcher. If Periscope is open in more than one tab on the same app, a tab can miss a removal made by your app until you click **Refresh**.
- **Watching events:** each watched type holds a connection open, and browsers allow about six per server, so Periscope watches up to three types at once. Periscope won't watch an event type that might not serialize, because Bevy stops the app when it observes one it can't serialize.
- **Events Bevy keeps:** once a type has been watched, Bevy keeps collecting its events in the app, even after the watch stops, until the next watch collects them. Periscope marks these as **KEPT**. Each event's time is when Periscope received it, since BRP doesn't say when it fired. If two tabs watch the same type, each event reaches only one of them.
- **Types without serde support:** BRP can't read or write a type that doesn't support serde, or any component or resource that holds one, even deep inside. Periscope names the fields at fault and shows the type's fields and their types, but can't show the values.

## Performance

BRP requests run inside your app's frame, so a slow request pauses the app while it runs.

Filtering on which components an entity has is cheap. Filtering or sorting on values is not, because every matching value has to be fetched. In a test world of 100,000 entities, one such query paused the app for about half a second. Live queries slow down on their own to limit this, and they pause when you leave the Query tab.

Spatial and Globe read every position on each update, so they work the same way. Live updates start at once per second for up to 20,000 entities, and are off by default above that.

Each tab reads the world the first time you open it, not when Periscope connects, so opening one tab doesn't pause your app for all of them. Views that need many requests show what they have as it arrives: Archetypes draws its blocks as its sample comes in, and Home shows its totals before each component's count. Home's component counts and the Spatial legend read only entity IDs, one query per component, and for a component most entities have, they ask for the entities without it instead. The queries go in rounds of about 20,000 expected IDs, so the app answers them over several short frames instead of one long one: the many rare components share a frame, and common ones go alone.

A read that returns more than 15,000 entities, as Entities, Hierarchy, Spatial and Globe make on a large world, is sent in parts of about 12,500, one after another, and at most 10 parts. Periscope picks the parts from the components of up to 30 sampled entities, as those with a component and those without it, so they never overlap. Entities that all have the same components can't be split this way, so a part is never smaller than the largest group of those. The first load reads the matching IDs and that sample, which costs about 150ms at 50,000 entities; later loads reuse the parts. An entity that gains or loses one of those components between two parts can be missing until the next load.

Entities and Hierarchy show their rows and trees as the parts arrive. Spatial reads positions first and draws each part as it arrives, then reads names and parent links for the same entities, so the points show before their labels. The Globe draws once, so it reads them together. Above 75,000 entities both stop at about 50,000, reading the parts the sample says are smallest first so that as many kinds of entity as possible appear, and says how many it left out, with **Load all** to read the rest. What's shown is then a set of groups of entities, not an even spread of the world. Narrow it with **Show** to choose which.

Above that size, **Only yours** is on by default: Spatial and Globe plot only entities with at least one of your app's own components, leaving out Bevy's, such as the meshes of a loaded model. BRP's filters can't say "any of these", so Periscope reads those entities as parts that don't overlap: those with your first component, those with your second but not the first, and so on. When positions come from one of your components, every plotted entity is already yours, and the option does nothing.

The Globe animates its pulse only while something pulses: the selected point, or every point when there are 1,500 or fewer. MapLibre redraws the whole globe for each frame of it, which held a 50,000-point globe at about 6 frames a second even with nothing moving. Grouping, merging and parent links are only worked out while they're shown. The heat map is drawn from the merged points, each weighed by how many it holds, which looks the same and made a 250,000-point heat map smooth to move instead of taking over a second a frame. A second full copy of the points is only kept for the pulse, when 1,500 or fewer pulse. MapLibre cuts each source into tiles again at every zoom, and an unused copy of 250,000 points held up drawing after zooming in by about 2 seconds. Merging is what keeps a large world smooth to move: zoomed out, the fixture's 250,000 points draw as about 70 markers, and in the benchmark a 30-step drag took 2.6s instead of 21s.

Above 15,000 entities, Spatial looks for other position sources only when you open the **Position from** picker, since that reads every entity's ID and a sample of entities. The Globe first looks only in your components whose name, or a field's name, suggests coordinates, such as `GeoPosition` or `Site.location`: it counts each one's entities and reads one value. It does the full search when you open **Coordinates from**, or when none of those holds a position. At 250,000 entities in the fixture, that took about 0.6s off the Globe's load. The IDs read for the component it picks are reused when its positions are read, rather than read again, which saves about another 0.25s. Crowded maps draw their points and parent links straight into pixels. Points that would cover each other are merged into one ringed marker, in the colour most of them have, as on the Globe; hover it for how many it holds, and click it to zoom in. Parent links are drawn once between any two small areas of the map. With all 250,000 of the fixture's points at a 2x pixel ratio, a drag's longest frame went from about 150ms to 60ms, or from about 230ms to 80ms with links on. With tens of thousands of links, each redraw while dragging still takes about 65ms at a 2x pixel ratio, which is why **Parent links** starts off.

These figures are from the fixture in Chromium on a production build, including the frame that draws the view. "Longest frame" is the app's longest frame while the view loaded. The Spatial legend is timed from asking for it, once Spatial has finished loading. An idle frame is about 16ms at 50,000 entities and 70ms at 250,000.

| View | 50,000 entities | Longest frame | 250,000 entities | Longest frame |
| --- | --- | --- | --- | --- |
| Entities | 440ms for the first rows, 670ms for all | 35ms | 1.0s for the first rows, 2.5s for all | 155ms |
| Resources | 180ms | 20ms | | |
| Hierarchy | 450ms for the first trees, 770ms for all | 40ms | 1.0s for the first trees, 3.3s for all | 170ms |
| Archetypes | 300ms for the first blocks, 1s for the whole sample | 24ms | 650ms for the first blocks, 3.1s for the whole sample | 116ms |
| Home | 250ms for the totals, 610ms for every count | 26ms | 470ms for the totals, 2.1s for every count | 118ms |
| Spatial | 360ms for the first points, 670ms for all | 33ms | 840ms for the first points, 1.35s for the first 50,000 | 120ms |
| Spatial legend | 350ms | 19ms | 1.2s | 78ms |
| Globe | 1.4s | 48ms | 1.85s for the first 50,000 | 119ms |

The Globe's figures are from `trace.ts --gpu`, which draws WebGL on the GPU, here an RTX 2060. Headless Chromium without it draws WebGL on the CPU and took about twice as long.

`web/bench/` has the scripts that measure these, described under [Development](#development).

## Security

BRP has no authentication. Anything that can reach its port can read and change your running app.

- Only turn on BRP in development builds.
- Set `Access-Control-Allow-Origin` to Periscope's address, never `*`. With `*`, any website you visit can read your app's data.
- That header doesn't stop a website from sending write requests it can't read the answer to. That's one more reason to keep BRP out of release builds.

## Development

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

CI runs lint, unit tests, build and the browser tests on pull requests that are ready for review, and on pushes to `main`. A change that only touches Markdown, the licences or the Dependabot config skips them.

### Bevy versions

Periscope supports Bevy 0.20 and is tested against it. Bevy is still before 1.0 and changes often, so this is how new versions are handled:

- Periscope doesn't depend on Bevy. It's one app that works with whatever connects over BRP. Where a Bevy version changes how BRP behaves, the code in `web/src/brp/` checks what the app supports and handles each version, instead of keeping a branch per version.
- Dependabot checks every week for new versions of Bevy and our other dependencies, and opens PRs for them. Bevy gets its own PR, and CI runs on it, so a new release shows up as a passing or failing PR. A new minor version usually needs the fixture ported before it passes.
- When the fixture moves to a new Bevy version, the previous fixture is kept frozen on a tag, and CI runs a core set of browser tests against it as well. The oldest version is dropped when Periscope stops supporting it.

### Benchmarks

Three scripts in `web/bench/` measure how long views take to load and how long they pause the app. Each starts its own fixture on port 15710, and reads the fixture's `FrameStats` resource for the app's longest frame. Build the fixture first with `cargo build` in `fixture/`.

```sh
bun bench/loaders.ts   # each view's requests, called from Bun
bun bench/views.ts     # each view opened in Chromium, which needs Periscope on localhost:5173
bun bench/trace.ts     # one view in Chromium: its requests over time and the browser's long tasks
```

`loaders.ts` and `views.ts` take world sizes (`1000 10000 50000` by default), `--runs`, `--only` with view names separated by commas, and `--out` to save the results as JSON. `views.ts` is closer to what people see, because the browser sends only about six requests to one server at a time. Run it against `bun run preview` after a build rather than the dev server: in development React runs each load twice, which doubles the requests.

`trace.ts` takes one world size, `--view` with a hash such as `'#/entities'`, `--legend` to time the Spatial legend, and `--profile file.cpuprofile` to save a CPU profile that Chrome DevTools can open. `views.ts` and `trace.ts` take `--gpu` to draw WebGL on the machine's GPU. Without it, headless Chromium draws WebGL on the CPU, so the Globe is much slower than in a normal browser. `trace.ts` prints which renderer it got.

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.

The Globe uses [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), and country outlines from [Natural Earth](https://www.naturalearthdata.com), as prepared by [world-atlas](https://github.com/topojson/world-atlas) (ISC). The outlines are included in `web/src/assets/world`, with world-atlas's licence.
