<img src="web/src/assets/brand/bird-2048.png" alt="" width="128">

# Bevy Periscope

A locally hosted web tool for viewing, querying and editing the components and resources of a running [Bevy](https://bevy.org) app.

Periscope is a static web app that talks directly to your app through the [Bevy Remote Protocol](https://docs.rs/bevy_remote) (BRP). It has no backend, and your app doesn't depend on Periscope.

**Status:** early development.

![Periscope connecting to a Bevy app, then browsing entities, switching between map views, running a query and editing a component](https://jammor.com/assets/bevy-periscope/periscope-demo.gif)

## Features

- **Home:** your app at a glance: how many entities have each of your components, your resources, saved queries with their matches, and any feature your app's BRP doesn't offer. Every row opens what it names.
- **Systems:** see which systems read and write each component and resource, schedule by schedule.
- **Visualize:** see your world as a hierarchy, by archetype, as a spatial map, or on a 3D globe or flat world map. Selecting something shows its live details in a sidebar, with a button to open it in Entities or Query.
- **Entities and resources:** browse, search and sort them, and inspect their values. Your own entities are listed apart from Bevy's resource holders, systems and observers. The inspector follows the selected entity or resource live, and **Live** keeps the entity list up to date.
- **Query:** build a query one component at a time, with `with`, `without` and value filters, and paged results that can refresh live. Save a query by name to run it again later. Saved queries are kept for each app. Export every match as JSON or CSV.
- **Watch:** pin entities, components and resources to a sidebar that stays live on every tab, where you can also edit them. Pins are kept for each app.
- **Edit:** change fields, lists, maps and enums, add and remove components and resources, and spawn, duplicate and despawn entities. Values light up when they change, and numbers count to their new value.
- **Copy and paste:** copy a component, resource or whole entity as JSON, from its copy button or with `y`. Spawn an entity from that JSON again, in this app or another run of it, with **Spawn from JSON** or the palette.
- **Ask:** chat with a model on your own server about your game, which it knows by its types' names. It has no tools yet, so it can't look at the world: those are planned to come from a separate MCP server. See [Asking about your game](#asking-about-your-game).
- **Search everything:** `Ctrl K` (`⌘K` on a Mac) opens one search across entities, resources, components, saved queries, views and commands.
- **Links:** the URL keeps the app, the open tab, the selected entity or resource, the map view and the query, so reloading, Back and bookmarks all work. A link opened in another browser connects to the app it names.
- **Keyboard:** move through tables and the inspector with the arrow keys or Vim's `j`, `k`, `gg`, `G`, `h` and `l`. Pin with `p`, edit with `e`, copy with `y`, and delete with `d` after confirming with `y`. Go Home with `0`, switch tabs with `1` to `5`, open Ask with `a`, and press `?` for every shortcut.
- **Reconnect:** Periscope remembers the last app it connected to, notices when your app stops, and reloads when it comes back.

Features your app's BRP doesn't offer are hidden, based on `rpc.discover`.

### Plotting positions

The Spatial and Globe views read positions from any component, not just `Transform`. Pick a detected source, or use **Custom…** to name a component and field.

The Globe reads `lat` and `lng` fields by name, and takes `x` as longitude and `y` as latitude, like `geo_types::Point`. Use **Swap lat and lng** for data stored the other way round. Positions that can't be coordinates are counted under **Not plotted**, instead of being placed on the map.

On the Globe, show entities one by one, grouped where they're close, with a count, or as a heat map of where they gather. Switch to a flat map to see the whole world at once. **Follow** keeps the selected entity in view as it moves, and **Measure** gives the distance between two places or entities, along the Earth's surface.

The Globe needs WebGL. By default it shows country outlines bundled with Periscope, so it doesn't call a map service and works offline. Switch **Map** to **Detailed** for roads and place names from [OpenFreeMap](https://openfreemap.org), which is free and needs no key, but needs internet access and asks OpenFreeMap for the map around where you're looking. No game data is sent.

### What to expect when editing

- BRP can't shorten a list, so removing list items replaces the whole component or resource. Periscope asks first if that would reset fields hidden from serde.
- Immutable components are replaced instead of changed in place, which runs their hooks.
- Duplicating an entity or spawning one from JSON leaves out `Children`, so no other entity loses its children. Entity references, such as `ChildOf`, are kept as they are, so JSON from another run of your app points at whichever entity has that ID now. If your app refuses a component, the others are still added, and Periscope names the ones it left out.
- The inspector shows components your app adds or removes as it happens. Bevy hands each removal to only one watcher, so while another tab watches the same app, a removal made outside Periscope can be missed until **Refresh**.

## Asking about your game

Ask uses a model on your own server, through the OpenAI-compatible chat API, so nothing about your game goes to a hosted service. Periscope calls the server straight from the page.

With [llama.cpp](https://github.com/ggml-org/llama.cpp), start `llama-server` with `--jinja`, which it needs for tool calls, and a model that supports them:

```sh
llama-server -m your-model.gguf --jinja --port 8080
```

With [vLLM](https://docs.vllm.ai), turn on tool calls, with the parser that fits your model, such as `hermes` for Qwen. vLLM refuses requests from any web page unless told otherwise, so allow Periscope's origin too:

```sh
vllm serve Qwen/Qwen3-8B --enable-auto-tool-choice --tool-call-parser hermes \
  --allowed-origins '["http://localhost:5173"]'
```

Then open Ask with `a` or the Ask button, and set the server to `http://localhost:8080/v1` for llama-server, or `http://localhost:8000/v1` for vLLM. Leave the model empty to use the first one the server lists. Other OpenAI-compatible servers work too, as long as they allow requests from Periscope's page. An API key, if your server needs one, is kept in your browser and sent only to that server.

Thinking models, like Qwen3, show their thinking folded away above each answer. Turn **Let the model think first** off in Ask's settings to skip it, which makes small models answer far faster. vLLM's `--reasoning-parser qwen3` sends thinking apart from the answer, but Periscope folds it either way.

The model knows the names of your game's own components and resources, but has no tools, so it can't read entities or values, and is told to say so rather than guess. Tools are planned to come from a separate MCP server. Ask is ready for them: each tool call shows in the conversation, and a tool not marked read-only waits for you to allow it.

## Performance

BRP queries pause your app while they run. Filtering on a component's presence is cheap, but filtering or sorting on values has to fetch every matching value: on a test world of 100,000 entities, that froze the app for about half a second per query. Live queries slow down automatically to limit this, and pause when you leave the Query tab.

The Spatial and Globe views read every position on each update, so they work the same way. Live updates start at 1s for up to 20,000 entities, and are off by default above that.

## Set up your Bevy app

Periscope targets Bevy 0.20. Enable Bevy's `bevy_remote` and `http` features, then add the remote plugins:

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

The two headers let your browser call the app from Periscope's address.

### Security

BRP has no authentication, so anything that can reach the port can change your running app.

- Enable BRP in development builds only.
- Set `Access-Control-Allow-Origin` to Periscope's address, never `*`. Otherwise any website you visit can read your app's data.
- The headers don't stop a website from sending blind write requests to an open BRP port, which is another reason to keep it out of release builds.

## Run Periscope

Requires [Bun](https://bun.sh).

```sh
cd web
bun install
bun run dev
```

Open <http://localhost:5173> and connect. The BRP URL defaults to `http://127.0.0.1:15702`.

## Development

`fixture/` is a headless Bevy app with varied component and resource types. It's for development and tests, and it allows Periscope's origin by default.

```sh
cd fixture
cargo run -- [entity_count] [port]   # defaults: 100 entities on port 15702
```

From `web/`:

```sh
bun run test       # unit tests
bun run test:e2e   # browser tests, which start the dev server and fixture
bun run lint
bun run build
```

Run `bunx playwright install chromium` once before the browser tests, and stop any fixture you started yourself, because the tests start their own.

The globe tests run last, on their own, because drawing WebGL without a GPU uses a lot of CPU.

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.

The Globe uses [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), and country outlines from [Natural Earth](https://www.naturalearthdata.com) through [world-atlas](https://github.com/topojson/world-atlas) (ISC).
