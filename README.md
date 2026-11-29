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
| Bevy | 0.20, with the `bevy_remote` and `http` features |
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

The Globe reads fields named `lat` and `lng`. It also treats `x` as longitude and `y` as latitude, the way `geo_types::Point` stores them. If your data has them the other way round, use **Swap lat and lng**. Any value that can't be a coordinate is counted under **Not plotted** instead of being drawn in the wrong place.

#### Choosing what to plot

Use **Show** above Spatial and Globe to plot only entities with a component, or without one. Bevy applies the filter, so entities left out aren't sent at all. Spatial and Globe share the filter, and the URL keeps it. Click a type in the legend to hide or show its points. That only hides them in the browser, so the legend still counts them.

#### Globe

The Globe can show each entity as its own point, group nearby entities with a count, or draw a heat map. **Follow** keeps the selected entity in view as it moves, and **Measure** gives the distance between two points along the Earth's surface.

By default the Globe draws country outlines that ship with Periscope, so it works offline and contacts no map service. Set **Map** to **Detailed** for roads and place names from [OpenFreeMap](https://openfreemap.org). That needs internet access, and it requests map tiles for the area you're viewing. None of your app's data is sent.

### Events

The Events tab handles both ways Bevy passes data between systems:

- **Events** (`derive(Event)`), which observers see as they're triggered. Watch up to three event types at once, and each event appears in a live log as it fires, with its value. You can pause the log, search it, and open any event to see its full value. The types you're watching are kept in the link. You can also trigger any event type.
- **Messages** (`derive(Message)`), which systems read with `MessageReader` and send with `MessageWriter`. You can write a message for your systems to read on their next run.

For both, Periscope fills in a starting value from the type's schema, and keeps the form filled in so you can send it again.

Periscope can only see event types registered with `#[reflect(Event)]`. BRP doesn't report which types are messages, so Periscope finds them in the schedules: any type a `MessageReader` or `MessageWriter` uses is listed, with the systems that write and read it. A message no system uses isn't listed, but you can type its name. BRP can't stream messages, so they can't be watched like events, and it can't see a system read one. Instead, after you write a message, Periscope checks the resources its readers write and tells you which changed, which is a good sign the message was read. See [Known limitations](#known-limitations) for what Bevy does with the events it keeps for Periscope.

### Search and links

`Ctrl K` (`⌘K` on macOS) opens one search across entities, resources, components, saved queries, views and commands.

The URL records the connected app, the open tab, the selection, the Visualize view and the current query. That means reloading, the Back button and bookmarks all work. If you open a link in another browser, Periscope connects to the app the link names.

## Keyboard shortcuts

Press `?` in Periscope to see the full list. These are the main ones:

| Key | Action |
| --- | --- |
| `Ctrl K` / `⌘K` | Search everything and run commands |
| `0` | Home |
| `1` – `6` | Entities, Resources, Systems, Query, Visualize, Events |
| `/` | Search the current page |
| `r` | Refresh Home, Entities or Resources |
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

Each tab reads the world the first time you open it, not when Periscope connects, so opening one tab doesn't pause your app for all of them. Views that need many requests show what they have as it arrives: Archetypes draws its blocks as its sample comes in, and Home shows its totals before each component's count. On a large world, Home's component counts and the Spatial legend's queries go a few at a time, so the app answers them over several short frames instead of one long one.

These figures are from the fixture with 50,000 entities, in Chromium on a production build. "Longest frame" is the app's longest frame while the view loaded; an idle frame is about 16ms.

| View | Shows its data after | Longest frame |
| --- | --- | --- |
| Entities | 460ms | 70ms |
| Resources | 190ms | 20ms |
| Hierarchy | 460ms | 80ms |
| Archetypes | 370ms for the first blocks, 1.5s for the whole sample | 25ms |
| Home | 240ms for the totals, 970ms for every count | 85ms |
| Spatial legend | 1.9s | 160ms |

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

### Benchmarks

Two scripts in `web/bench/` measure how long views take to load and how long they pause the app. Each starts its own fixture on port 15710 at several world sizes, and reads the fixture's `FrameStats` resource for the app's longest frame. Build the fixture first with `cargo build` in `fixture/`.

```sh
bun bench/loaders.ts   # each view's requests, called from Bun
bun bench/views.ts     # each view opened in Chromium, which needs Periscope on localhost:5173
```

Both take world sizes (`1000 10000 50000` by default), `--runs`, `--only` with view names separated by commas, and `--out` to save the results as JSON. `views.ts` is closer to what people see, because the browser sends only about six requests to one server at a time. Run it against `bun run preview` after a build rather than the dev server: in development React runs each load twice, which doubles the requests.

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.

The Globe uses [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), and country outlines from [Natural Earth](https://www.naturalearthdata.com), as prepared by [world-atlas](https://github.com/topojson/world-atlas) (ISC). The outlines are included in `web/src/assets/world`, with world-atlas's licence.
