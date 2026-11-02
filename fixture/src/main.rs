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
use serde::{Deserialize, Serialize};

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

/// Serde names that differ from the Rust field names, including a skipped field.
#[derive(Component, Reflect, Serialize, Deserialize, Default)]
#[reflect(Component, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Loadout {
    primary_weapon: String,
    #[serde(rename = "ammo")]
    ammo_count: u32,
    #[serde(alias = "armour")]
    armor_rating: f32,
    #[serde(skip)]
    cooldown_ticks: u32,
}

/// An enum whose variants and fields are renamed by serde.
#[derive(Component, Reflect, Serialize, Deserialize, Default)]
#[reflect(Component, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Stance {
    #[default]
    OnGuard,
    #[serde(rename = "charging")]
    Attacking {
        #[serde(rename = "targetId")]
        target_id: u32,
    },
    Stunned(u8),
}

/// An opaque type with no serde support, like a handle into native code.
#[derive(Component, Reflect, Clone, Default)]
#[reflect(opaque, Component, Clone, Default)]
struct NativeHandle(#[allow(dead_code)] usize);

/// An opaque type that serde can still read and write.
#[derive(Component, Reflect, Serialize, Deserialize, Clone, Default)]
#[reflect(opaque, Component, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
struct Seed(u64);

/// A normal struct with one field that can't be serialized.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Telemetry {
    label: String,
    handle: NativeHandle,
}

/// A field hidden from reflection, so BRP never sees it.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Session {
    id: u32,
    #[reflect(ignore)]
    #[allow(dead_code)]
    started: Option<Instant>,
}

/// A resource with renamed fields.
#[derive(Resource, Reflect, Serialize, Deserialize)]
#[reflect(Resource, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerConfig {
    max_players: u32,
    #[serde(rename = "host")]
    bind_address: String,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            max_players: 8,
            bind_address: "127.0.0.1".into(),
        }
    }
}

/// An opaque resource with no serde support.
#[derive(Resource, Reflect, Clone, Default)]
#[reflect(opaque, Resource, Clone, Default)]
struct NativeContext(#[allow(dead_code)] usize);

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
        .init_resource::<ServerConfig>()
        .init_resource::<NativeContext>()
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
        if i % 10 == 0 {
            entity.insert((
                Loadout {
                    primary_weapon: "Crossbow".into(),
                    ammo_count: i,
                    armor_rating: 2.5,
                    cooldown_ticks: 3,
                },
                match i % 3 {
                    0 => Stance::OnGuard,
                    1 => Stance::Attacking { target_id: i },
                    _ => Stance::Stunned(2),
                },
            ));
        }
        if i % 25 == 0 {
            entity.insert((
                NativeHandle(i as usize),
                Seed(u64::from(i)),
                Telemetry {
                    label: format!("telemetry-{i}"),
                    handle: NativeHandle(i as usize),
                },
                Session {
                    id: i,
                    started: Some(Instant::now()),
                },
            ));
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
