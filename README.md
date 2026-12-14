<img src="web/src/assets/brand/bird-2048.png" alt="" width="128">

# Bevy Periscope

Periscope is a browser-based inspector for running [Bevy](https://bevy.org) apps. You can browse entities and resources, run queries, edit values, watch and send events, see which systems touch what data, and plot your world on a map, all while the app runs.

It's a static web app that talks to your app over the [Bevy Remote Protocol](https://docs.rs/bevy_remote) (BRP). There's no server to run alongside it and no crate to add to your app: if your app has BRP turned on, Periscope can connect to it.

> [!NOTE]
> Periscope is in early development. Expect rough edges and breaking changes.

[![Bevy Periscope's title card, with a button to watch the three-minute demo](https://jammor.com/assets/bevy-periscope/periscope-demo-preview.jpg?v=3)](https://jammor.com/assets/bevy-periscope/periscope-demo.mp4)

[Watch the three-minute demo](https://jammor.com/assets/bevy-periscope/periscope-demo.mp4): connecting to an app, inspecting and editing it live, running a query, browsing the hierarchy and archetypes, seeing which systems use a resource, watching and sending events, and zooming into a detailed globe.

## Features

- **Entities and resources:** browse, search and inspect them, with values that update as your app changes them.
- **Editing:** change any value in place, add and remove components, and spawn, duplicate and despawn entities.
- **Query:** build queries one component at a time, with value filters, live results and JSON or CSV export.
- **Watch:** pin values to a sidebar that stays visible and live on every tab.
- **Systems:** see which systems read and write each component and resource, schedule by schedule.
- **Events and messages:** watch events as they fire, trigger your own, and write messages for your systems.
- **Visualize:** your world as a hierarchy, by archetype, on a 2D map, or on a 3D globe.
- **Types:** every registered type, with its fields and the systems that use it.
- **Search:** `Ctrl K` finds entities, resources, components and commands, and the URL keeps your place.
- **Ask:** chat about your game with a model running on your own machine.

Periscope asks your app which BRP methods it supports and hides anything that needs a missing one.

## Getting started

### Requirements

| | |
| --- | --- |
| Bevy | 0.20, with the `bevy_remote` and `http` features. See [Bevy versions](CONTRIBUTING.md#bevy-versions). |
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
                .with_header("Access-Control-Allow-Origin", "http://localhost:15700")
                .with_header("Access-Control-Allow-Headers", "Content-Type"),
        )
        .run();
}
```

Without the two headers, the browser blocks Periscope's requests. Before you ship anything with BRP turned on, read [Security](SECURITY.md).

### 2. Run Periscope

```sh
cd web
bun install
bun run dev
```

Open <http://localhost:15700> and click **Connect**. The default address is `http://127.0.0.1:15702`, which is BRP's own default.

Periscope remembers the last app it connected to. If the app stops, Periscope notices, and it reconnects when the app comes back.

## Known limitations

Periscope can only do what BRP allows. For example, removing a list item rewrites the whole component, and types without serde support can't be read. The [user guide](docs/GUIDE.md#known-limitations) lists each limit and what Periscope does about it.

## Documentation

- [User guide](docs/GUIDE.md): each tab, editing, keyboard shortcuts, and setting up Ask.
- [Performance](docs/PERFORMANCE.md): how Periscope avoids pausing your app, with load times on large worlds.
- [Security](SECURITY.md): how to report a vulnerability, and what to know before turning BRP on.
- [Contributing](CONTRIBUTING.md): running the fixture, tests and benchmarks, how Bevy versions are supported, and releasing.
- [Changelog](CHANGELOG.md): what changed in each version.

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.

The Globe uses [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), and country outlines from [Natural Earth](https://www.naturalearthdata.com), as prepared by [world-atlas](https://github.com/topojson/world-atlas) (ISC). The outlines are included in `web/src/assets/world`, with world-atlas's licence.
