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
    transform::TransformPlugin,
};
use serde::{Deserialize, Serialize};

mod busy;
mod signals;
mod awkward;

const DEFAULT_ENTITY_COUNT: u32 = 100;
const DUNGEON_DEPTH: u32 = 8;
const SWARM_SIZE: u32 = 120;
const SCOUT_PERIOD_TICKS: u64 = 300;
const HEARTBEAT_PERIOD_TICKS: u64 = 60;
const SPOT_PERIOD_TICKS: u64 = 90;
const PERISCOPE_ORIGIN: &str = "http://localhost:15700";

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
/// Which side a unit is on. Keeps a struct and a tuple variant, so editing every shape
/// of enum can be tested.
enum Faction {
    #[default]
    Neutral,
    Allies {
        regiment: u8,
    },
    Axis(String),
}

/// Marks a unit on the Allied side. Periscope colours by component, so this is what
/// shows the two sides in different colours on the maps.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Allies;

/// Marks a unit on the Axis side.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Axis;

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Inventory {
    items: Vec<String>,
    gold: u32,
    locked: bool,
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

/// What a scene entity is, so the map's nodes have something to inspect.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
enum Structure {
    #[default]
    Base,
    Building {
        floors: u8,
    },
    Room,
    Vehicle,
    Weapon {
        calibre: f32,
    },
    Drone,
    Scout,
}

/// Tracks the scout that comes and goes, so the hierarchy changes while running.
#[derive(Resource)]
struct Patrol {
    base: Entity,
    scout: Option<Entity>,
}

/// Mirrors `Loadout::cooldown_ticks`, which serde skips, so BRP can observe it.
#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct CooldownReadout(u32);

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

/// An immutable position in a type from another crate, which has serde but no
/// reflection. Being immutable, it can only be replaced, never changed in place.
#[derive(Component, Reflect, Serialize, Deserialize, Clone, Default)]
#[component(immutable)]
#[reflect(opaque, Component, Clone, Default, Serialize, Deserialize)]
struct GeoPosition(geo_types::Point<f64>);

/// The same, using a bare coordinate.
#[derive(Component, Reflect, Serialize, Deserialize, Clone, Default)]
#[reflect(opaque, Component, Clone, Default, Serialize, Deserialize)]
struct GeoCoord(geo_types::Coord<f64>);

/// A custom position, nested inside a component with other fields.
#[derive(Reflect, Default)]
struct Waypoint {
    lat: f64,
    lng: f64,
}

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
struct Site {
    label: String,
    location: Waypoint,
}

/// A resource the world knows about but doesn't hold, so Periscope can add it.
#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
struct Weather {
    wind: f32,
}

/// A reflected resource the world has never seen, which BRP can't add.
#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
struct Season {
    day: u32,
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

/// Triggered about once a second, for watching events arrive.
#[derive(Event, Reflect, Clone)]
#[reflect(Event)]
struct Heartbeat {
    tick: u64,
}

/// Triggered on a unit now and then, for events that target an entity.
#[derive(EntityEvent, Reflect, Clone)]
#[reflect(Event)]
struct Spotted {
    entity: Entity,
    by: String,
}

/// An event that serde can't handle. Bevy panics if it observes one it can't serialize,
/// so Periscope must never offer to watch this. It's never triggered.
#[derive(Event, Reflect)]
#[reflect(Event)]
struct NativeSignal {
    handle: NativeHandle,
}

/// A message, which systems read in batches instead of observing.
#[derive(Message, Reflect, Clone)]
#[reflect(Message)]
struct Announcement {
    text: String,
}

/// The last announcement read, so writing a message over BRP has a visible effect.
#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
struct LastAnnouncement {
    text: String,
    count: u32,
}

fn main() {
    let mut args = std::env::args().skip(1);
    let entity_count = args
        .next()
        .map_or(DEFAULT_ENTITY_COUNT, |arg| arg.parse().expect("entity count"));
    let port = args.next().map_or(DEFAULT_PORT, |arg| arg.parse().expect("port"));

    App::new()
        .add_plugins(MinimalPlugins.set(ScheduleRunnerPlugin::run_loop(Duration::from_millis(16))))
        .add_plugins(TransformPlugin)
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
        .init_resource::<Weather>()
        .init_resource::<LastAnnouncement>()
        .add_plugins(busy::plugin)
        .add_plugins(awkward::plugin)
        .add_plugins(signals::plugin)
        .add_message::<Announcement>()
        // Units spawn first, so they get the lowest entity ids and fill the first pages.
        .add_systems(
            Startup,
            (
                move |commands: Commands| spawn_entities(commands, entity_count),
                spawn_scene,
                spawn_pacific,
            )
                .chain(),
        )
        .add_systems(Startup, |mut commands: Commands| commands.remove_resource::<Weather>())
        .add_systems(
            Update,
            (
                advance_clock,
                drift_positions,
                track_frame_time,
                mirror_cooldowns,
                rotate_scout,
                emit_events,
                read_announcements,
            ),
        )
        .run();
}

/// Whether a unit fights for the Allies. Each hundred units is ten squads of ten, and the
/// first five squads are Allied, the rest Axis.
fn is_allied(i: u32) -> bool {
    (i / 10) % 10 < 5
}

/// Places units in England, in two armies facing each other across a front line through
/// the Midlands: the Allies to the north, the Axis to the south, all on land. Each squad
/// of ten is a wedge, its leader at the point nearest the front. Further hundreds form
/// up behind, in more rows, then shifted along, so large worlds stay on the island.
fn unit_location(i: u32) -> (f64, f64) {
    const FRONT_LAT: f64 = 52.5;
    const FIRST_LON: f64 = -2.4;
    const SQUAD_SPACING: f64 = 0.6;
    const WEDGE_STEP: f64 = 0.04;
    const GAP_TO_FRONT: f64 = 0.12;
    const ROW_SPACING: f64 = 0.3;
    const ROWS: u32 = 4;
    let hundred = i / 100;
    let squad = (i / 10) % 5;
    let member = i % 10;
    // Member 0 leads, then pairs fan out behind it, left and right.
    let depth = f64::from(member.div_ceil(2));
    let side = if member % 2 == 1 { -1.0 } else { 1.0 };
    let lon = FIRST_LON
        + f64::from(squad) * SQUAD_SPACING
        + side * depth * WEDGE_STEP
        + f64::from(hundred / ROWS % 4) * WEDGE_STEP / 2.0;
    let back = GAP_TO_FRONT + depth * WEDGE_STEP + f64::from(hundred % ROWS) * ROW_SPACING;
    let lat = if is_allied(i) { FRONT_LAT + back } else { FRONT_LAT - back };
    (lon, lat)
}

/// A station in Fiji with buoys on the far side of the 180° line, so its parent
/// links have to cross it.
fn spawn_pacific(mut commands: Commands) {
    commands
        .spawn((
            Name::new("Pacific Station"),
            Structure::Base,
            GeoPosition(geo_types::Point::new(178.4, -18.1)),
        ))
        .with_children(|station| {
            for (name, lon, lat) in [
                ("Samoa Buoy", -171.8, -13.8),
                ("Tonga Buoy", -175.2, -21.1),
                ("Wallis Buoy", -176.2, -13.3),
            ] {
                station.spawn((
                    Name::new(name),
                    Structure::Vehicle,
                    GeoPosition(geo_types::Point::new(lon, lat)),
                ));
            }
        });
}

/// Units form a three-level hierarchy: every hundredth unit leads the ninety-nine
/// after it, through a squad leader at each ten.
fn spawn_entities(mut commands: Commands, count: u32) {
    let mut leader = None;
    let mut squad_leader = None;
    for i in 0..count {
        let mut entity = commands.spawn((
            Name::new(format!("Unit {i}")),
            Health {
                current: (i % 100 + 1) as f32,
                max: 100.0,
            },
            Position(unit_transform(i).translation),
            unit_transform(i),
        ));
        let (lon, lat) = unit_location(i);
        entity.insert(GeoPosition(geo_types::Point::new(lon, lat)));
        if i % 2 == 0 {
            entity.insert(GeoCoord(geo_types::Coord { x: lon, y: lat }));
        }
        if i % 4 == 0 {
            entity.insert(Site {
                label: format!("Site {i}"),
                location: Waypoint { lat, lng: lon },
            });
        }
        if i % 100 == 0 {
            leader = Some(entity.id());
            squad_leader = None;
        } else if i % 10 == 0 {
            entity.insert(ChildOf(leader.expect("unit 0 leads")));
            squad_leader = Some(entity.id());
        } else {
            entity.insert(ChildOf(squad_leader.or(leader).expect("unit 0 leads")));
        }
        if is_allied(i) {
            entity.insert((Faction::Allies { regiment: ((i / 10) % 5) as u8 + 1 }, Allies));
        } else {
            entity.insert((Faction::Axis(format!("Group {}", (i / 10) % 5 + 1)), Axis));
        }
        if i % 5 == 0 {
            entity.insert(Inventory {
                items: vec!["Sword".into(), "Potion".into()],
                gold: i,
                locked: false,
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
                CooldownReadout(3),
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

/// A scene of different hierarchy shapes for Periscope's map to show.
fn spawn_scene(mut commands: Commands) {
    let base = commands
        .spawn((
            Name::new("Base"),
            Structure::Base,
            Transform::from_xyz(-400.0, 300.0, 0.0),
        ))
        .with_children(|base| {
            base.spawn((
                Name::new("Barracks"),
                Structure::Building { floors: 2 },
                Transform::from_xyz(-120.0, 80.0, 0.0),
            ))
                .with_children(|barracks| {
                    barracks.spawn((
                        Name::new("Bunk Room"),
                        Structure::Room,
                        Transform::from_xyz(-40.0, 30.0, 0.0),
                    ));
                    barracks.spawn((
                        Name::new("Mess Hall"),
                        Structure::Room,
                        Transform::from_xyz(40.0, 30.0, 0.0),
                    ));
                });
            base.spawn((
                Name::new("Armory"),
                Structure::Building { floors: 1 },
                Transform::from_xyz(120.0, 80.0, 0.0),
            ))
                .with_children(|armory| {
                    armory.spawn((
                        Name::new("Vault"),
                        Structure::Room,
                        Transform::from_xyz(0.0, 40.0, 0.0),
                    ));
                });
            base.spawn((
                // Forty characters, the most a Name column makes room for, to check it fits.
                Name::new("Workshop and Vehicle Maintenance Bay Two"),
                Structure::Building { floors: 1 },
                Transform::from_xyz(0.0, -100.0, 0.0),
            ));
        })
        .id();
    commands.insert_resource(Patrol { base, scout: None });

    commands
        .spawn((
            Name::new("Convoy"),
            Structure::Base,
            Transform::from_xyz(400.0, 300.0, 0.0),
        ))
        .with_children(|convoy| {
            for i in 1..=3 {
                convoy
                    .spawn((
                        Name::new(format!("Truck {i}")),
                        Structure::Vehicle,
                        Transform::from_xyz(i as f32 * 110.0 - 220.0, 0.0, 0.0),
                    ))
                    .with_children(|truck| {
                        truck
                            .spawn((
                                Name::new("Turret"),
                                Structure::Weapon { calibre: 12.7 },
                                Transform::from_xyz(0.0, 36.0, 0.0),
                            ))
                            .with_children(|turret| {
                                turret.spawn((
                                    Name::new("Barrel"),
                                    Structure::Weapon { calibre: 12.7 },
                                    Transform::from_xyz(0.0, 24.0, 0.0),
                                ));
                            });
                    });
            }
        });

    let mut level = commands
        .spawn((Name::new("Dungeon Level 1"), Structure::Room))
        .id();
    for depth in 2..=DUNGEON_DEPTH {
        level = commands
            .spawn((
                Name::new(format!("Dungeon Level {depth}")),
                Structure::Room,
                ChildOf(level),
            ))
            .id();
    }

    commands
        .spawn((
            Name::new("Drone Swarm"),
            Structure::Base,
            Transform::from_xyz(0.0, -500.0, 0.0),
        ))
        .with_children(|swarm| {
            for i in 1..=SWARM_SIZE {
                let angle = i as f32 * 0.21;
                let offset = Vec3::new(angle.cos(), angle.sin(), 0.0) * 120.0;
                swarm.spawn((
                    Name::new(format!("Drone {i}")),
                    Structure::Drone,
                    Transform::from_translation(offset),
                ));
            }
        });

    commands.spawn(Structure::Vehicle).with_children(|cargo| {
        cargo.spawn(Structure::Room);
        cargo.spawn(Structure::Room);
    });
}

/// Alternates between sending a scout out and bringing it home.
fn rotate_scout(
    mut commands: Commands,
    clock: Res<GameClock>,
    mut patrol: ResMut<Patrol>,
    entities: Query<()>,
) {
    if clock.tick == 0 || !clock.tick.is_multiple_of(SCOUT_PERIOD_TICKS) {
        return;
    }
    // A scout despawned from outside, say from Periscope, counts as home.
    patrol.scout = match patrol.scout.take().filter(|&scout| entities.contains(scout)) {
        Some(scout) => {
            commands.entity(scout).despawn();
            None
        }
        None => {
            let scout = (
                Name::new("Scout"),
                Structure::Scout,
                ChildOf(patrol.base),
                Transform::from_xyz(0.0, 200.0, 0.0),
            );
            Some(commands.spawn(scout).id())
        }
    };
}

/// Triggers a heartbeat every second or so, and spots a different unit every second and a half.
fn emit_events(mut commands: Commands, clock: Res<GameClock>, units: Query<Entity, With<Health>>) {
    if clock.tick == 0 {
        return;
    }
    if clock.tick.is_multiple_of(HEARTBEAT_PERIOD_TICKS) {
        commands.trigger(Heartbeat { tick: clock.tick });
    }
    if clock.tick.is_multiple_of(SPOT_PERIOD_TICKS) {
        let count = units.iter().len() as u64;
        if let Some(entity) = (count > 0)
            .then(|| units.iter().nth((clock.tick / SPOT_PERIOD_TICKS % count) as usize))
            .flatten()
        {
            commands.trigger(Spotted { entity, by: "Scout".to_owned() });
        }
    }
}

fn read_announcements(mut messages: MessageReader<Announcement>, mut last: ResMut<LastAnnouncement>) {
    for message in messages.read() {
        last.text.clone_from(&message.text);
        last.count += 1;
    }
}

/// Places units in a loose spiral, so spatial views have a shape to show.
fn unit_transform(i: u32) -> Transform {
    let angle = i as f32 * 0.5;
    let radius = 40.0 + i as f32 * 4.0;
    Transform::from_xyz(angle.cos() * radius, angle.sin() * radius, 0.0)
}

fn advance_clock(mut clock: ResMut<GameClock>) {
    if !clock.paused {
        clock.tick += 1;
    }
}

fn mirror_cooldowns(mut readouts: Query<(&Loadout, &mut CooldownReadout)>) {
    for (loadout, mut readout) in &mut readouts {
        readout.0 = loadout.cooldown_ticks;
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
fn drift_positions(
    clock: Res<GameClock>,
    mut positions: Query<(&mut Position, Option<&mut Transform>)>,
) {
    if clock.paused {
        return;
    }
    // f64, because f32 can't tell ticks apart past 2^24.
    let step = ((clock.tick as f64 * 0.05).sin() * 0.5) as f32;
    for (mut position, transform) in &mut positions {
        position.0.y += step;
        if let Some(mut transform) = transform {
            transform.translation.y += step;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scout_returns_at_next_period_after_outside_despawn() {
        let mut app = App::new();
        let base = app.world_mut().spawn(Structure::Base).id();
        let scout = app.world_mut().spawn(Structure::Scout).id();
        app.insert_resource(GameClock { tick: SCOUT_PERIOD_TICKS, paused: false })
            .insert_resource(Patrol { base, scout: Some(scout) })
            .add_systems(Update, rotate_scout);

        app.world_mut().despawn(scout);
        app.update();

        let mut scouts = app.world_mut().query::<&Structure>();
        let count = scouts
            .iter(app.world())
            .filter(|s| matches!(s, Structure::Scout))
            .count();
        assert_eq!(count, 1, "a new scout should be sent out");
    }

    fn drift_step(tick: u64) -> f32 {
        let mut app = App::new();
        let entity = app.world_mut().spawn(Position(Vec3::ZERO)).id();
        app.insert_resource(GameClock { tick, paused: false })
            .add_systems(Update, drift_positions);
        app.update();
        app.world().get::<Position>(entity).unwrap().0.y
    }

    #[test]
    fn drift_keeps_oscillating_on_long_runs() {
        let tick = 1 << 27;
        assert_ne!(drift_step(tick), drift_step(tick + 1));
    }
}
