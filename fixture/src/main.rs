//! A headless Bevy app with varied component and resource types, for developing
//! and testing Periscope against a real BRP server.
//!
//! Usage: `cargo run -- [entity_count] [port]`

use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

use bevy::{
    app::ScheduleRunnerPlugin,
    prelude::*,
    remote::{
        RemotePlugin,
        http::{DEFAULT_PORT, RemoteHttpPlugin},
    },
};

const DEFAULT_ENTITY_COUNT: u32 = 100;
const PERISCOPE_ORIGIN: &str = "http://localhost:5173";

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Health {
    current: f32,
    max: f32,
}

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Position(Vec3);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
enum Faction {
    #[default]
    Neutral,
    Player {
        team: u8,
    },
    Enemy(String),
}

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Inventory {
    items: Vec<String>,
    gold: u32,
    stats: HashMap<String, i32>,
}

/// A marker component, for queries that filter on presence alone.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Boss;

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
struct GameClock {
    tick: u64,
    paused: bool,
}

/// Frame times, for measuring how much BRP requests stall the app. Set `max_ms`
/// to 0 over BRP to start a new measurement.
#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
struct FrameStats {
    last_ms: f32,
    max_ms: f32,
}

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
enum Difficulty {
    Easy,
    #[default]
    Normal,
    Custom {
        damage_scale: f32,
    },
}

fn main() {
    let mut args = std::env::args().skip(1);
    let entity_count = args
        .next()
        .map_or(DEFAULT_ENTITY_COUNT, |arg| arg.parse().expect("entity count"));
    let port = args.next().map_or(DEFAULT_PORT, |arg| arg.parse().expect("port"));

    App::new()
        .add_plugins(MinimalPlugins.set(ScheduleRunnerPlugin::run_loop(Duration::from_millis(16))))
        .add_plugins(RemotePlugin::default())
        .add_plugins(
            RemoteHttpPlugin::default()
                .with_port(port)
                .with_header("Access-Control-Allow-Origin", PERISCOPE_ORIGIN)
                .with_header("Access-Control-Allow-Headers", "Content-Type"),
        )
        .init_resource::<GameClock>()
        .init_resource::<Difficulty>()
        .init_resource::<FrameStats>()
        .add_systems(Startup, move |commands: Commands| spawn_entities(commands, entity_count))
        .add_systems(Update, (advance_clock, drift_positions, track_frame_time))
        .run();
}

fn spawn_entities(mut commands: Commands, count: u32) {
    for i in 0..count {
        let mut entity = commands.spawn((
            Name::new(format!("Unit {i}")),
            Health {
                current: (i % 100 + 1) as f32,
                max: 100.0,
            },
            Position(Vec3::new(i as f32, 0.0, 0.0)),
        ));
        match i % 3 {
            0 => entity.insert(Faction::Neutral),
            1 => entity.insert(Faction::Player { team: (i % 4) as u8 }),
            _ => entity.insert(Faction::Enemy("Goblins".into())),
        };
        if i % 5 == 0 {
            entity.insert(Inventory {
                items: vec!["Sword".into(), "Potion".into()],
                gold: i,
                stats: HashMap::from([("strength".into(), 10)]),
            });
        }
        if i % 50 == 0 {
            entity.insert(Boss);
        }
    }
}

fn advance_clock(mut clock: ResMut<GameClock>) {
    if !clock.paused {
        clock.tick += 1;
    }
}

fn track_frame_time(mut stats: ResMut<FrameStats>, mut previous: Local<Option<Instant>>) {
    let now = Instant::now();
    if let Some(previous) = *previous {
        stats.last_ms = (now - previous).as_secs_f32() * 1000.0;
        stats.max_ms = stats.max_ms.max(stats.last_ms);
    }
    *previous = Some(now);
}

/// Keeps values changing so live views have something to show.
fn drift_positions(clock: Res<GameClock>, mut positions: Query<&mut Position>) {
    if clock.paused {
        return;
    }
    for mut position in &mut positions {
        position.0.y = (clock.tick as f32 * 0.05).sin();
    }
}
