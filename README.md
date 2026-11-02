# Bevy Periscope

A locally hosted web tool for viewing, querying and editing the components and resources of a running [Bevy](https://bevy.org) app.

Periscope is a static web app that talks directly to your app through the [Bevy Remote Protocol](https://docs.rs/bevy_remote) (BRP). It has no backend, and your app doesn't depend on Periscope.

**Status:** early development. You can connect to an app, browse its entities and resources, inspect component values, and run live queries. Editing isn't built yet.

## Query performance

BRP queries pause your app while they run. Filtering on a component's presence is cheap, but filtering or sorting on values has to fetch every matching value: on a test world of 100,000 entities, that froze the app for about half a second per query. Live queries slow down automatically to limit this, and pause when you leave the Query tab.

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

Run `bunx playwright install chromium` once before the browser tests.

## License

Licensed under either of [Apache License 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), at your option.
