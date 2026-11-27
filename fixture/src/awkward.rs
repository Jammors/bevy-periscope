//! Resources with values that are hard to show or edit: big maps and sets, maps keyed by
//! enums, numbers and entities, `EnumMap`s, deep nesting, long text, and floats JSON can't
//! hold.
//!
//! Their names all sort after Difficulty, which the e2e tests expect to come first.

use std::{
    collections::{BTreeMap, HashMap, HashSet, VecDeque},
    time::Duration,
};

use bevy::prelude::*;
use enum_map::{Enum, EnumMap, enum_map};
use serde::{Deserialize, Serialize};

const ROSTER_SIZE: u32 = 500;
const TAG_COUNT: u32 = 200;
const HEIGHTMAP_SIZE: usize = 64;
const LOG_LENGTH: u32 = 1000;

pub fn plugin(app: &mut App) {
    app.insert_resource(roster())
        .insert_resource(terrain_costs())
        .insert_resource(garrison())
        .insert_resource(supply())
        .insert_resource(spawn_table())
        .insert_resource(tags())
        .insert_resource(heightmap())
        .insert_resource(quirks())
        .insert_resource(nest())
        .insert_resource(log())
        .add_systems(PostStartup, record_owners);
}

/// A unit's record, so the roster's values are structs, not plain numbers.
#[derive(Reflect)]
struct RosterEntry {
    rank: Rank,
    level: u32,
    skills: Vec<String>,
}

#[derive(Reflect)]
enum Rank {
    Private,
    Sergeant { squad: u32 },
    Captain(String),
}

/// Hundreds of entries, keyed by name.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Roster {
    entries: HashMap<String, RosterEntry>,
}

fn roster() -> Roster {
    let skills = ["stealth", "medic", "demolition", "radio", "sniper"];
    let entries = (0..ROSTER_SIZE)
        .map(|i| {
            let rank = match i % 10 {
                0 => Rank::Captain(format!("Company {}", i / 100)),
                1..=3 => Rank::Sergeant { squad: i / 10 },
                _ => Rank::Private,
            };
            let entry = RosterEntry {
                rank,
                level: i % 30 + 1,
                skills: skills
                    .iter()
                    .take((i % 4) as usize)
                    .map(|s| s.to_string())
                    .collect(),
            };
            (format!("Soldier {i:03}"), entry)
        })
        .collect();
    Roster { entries }
}

#[derive(Reflect, Enum, Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Hash)]
#[reflect(Hash, PartialEq)]
enum Terrain {
    Plains,
    Forest,
    Hills,
    Swamp,
    Desert,
    Snow,
}

/// Maps keyed by an enum, one with plain values and one with lists.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct TerrainCosts {
    movement: HashMap<Terrain, f32>,
    hazards: HashMap<Terrain, Vec<String>>,
}

fn terrain_costs() -> TerrainCosts {
    use Terrain::*;
    TerrainCosts {
        movement: HashMap::from([
            (Plains, 1.0),
            (Forest, 1.5),
            (Hills, 2.0),
            (Swamp, 3.0),
            (Desert, 1.8),
            (Snow, 2.5),
        ]),
        hazards: HashMap::from([
            (Swamp, vec!["leeches".into(), "quicksand".into()]),
            (Desert, vec!["heat".into()]),
            (Snow, vec![]),
        ]),
    }
}

/// `EnumMap` has serde but no reflection, so BRP sees this whole resource as opaque JSON:
/// an object keyed by variant. Every variant always has a value, so a missing key is an
/// error ("key not specified") and an unknown one is refused.
#[derive(Resource, Reflect, Serialize, Deserialize, Clone, Default)]
#[reflect(opaque, Resource, Clone, Default, Serialize, Deserialize)]
struct Garrison {
    troops: EnumMap<Terrain, u32>,
    patrols: EnumMap<Terrain, Vec<String>>,
}

fn garrison() -> Garrison {
    use Terrain::*;
    Garrison {
        troops: enum_map! {
            Plains => 120,
            Forest => 45,
            Hills => 30,
            Swamp => 0,
            Desert => 15,
            Snow => 8,
        },
        patrols: enum_map! {
            Plains => vec!["North road".into(), "River ford".into()],
            Forest => vec!["Old mill".into()],
            _ => vec![],
        },
    }
}

/// An `EnumMap` nested in a reflected struct, so it's one opaque field among readable ones.
#[derive(Reflect, Serialize, Deserialize, Clone, Default)]
#[reflect(opaque, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
struct TerrainTable(EnumMap<Terrain, f32>);

#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Supply {
    depot: String,
    stock: u32,
    upkeep: TerrainTable,
}

fn supply() -> Supply {
    Supply {
        depot: "Central depot".into(),
        stock: 2400,
        upkeep: TerrainTable(enum_map! {
            Terrain::Plains => 1.0,
            Terrain::Forest => 1.25,
            Terrain::Hills | Terrain::Snow => 2.0,
            _ => 1.5,
        }),
    }
}

/// Keyed by number, which JSON can only write as a string, and sorted.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct SpawnTable {
    waves: BTreeMap<u32, Vec<String>>,
}

fn spawn_table() -> SpawnTable {
    let waves = (1..=40)
        .map(|wave| {
            let enemies = (0..wave % 6 + 1)
                .map(|i| format!("Enemy type {}", (wave + i) % 9))
                .collect();
            (wave * 5, enemies)
        })
        .collect();
    SpawnTable { waves }
}

/// A big set, which has no keys and no order.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Tags {
    names: HashSet<String>,
    empty: HashSet<u32>,
}

fn tags() -> Tags {
    Tags {
        names: (0..TAG_COUNT).map(|i| format!("tag-{i}")).collect(),
        empty: HashSet::new(),
    }
}

/// A 64 by 64 grid of numbers.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Heightmap {
    size: u32,
    cells: Vec<Vec<f32>>,
}

fn heightmap() -> Heightmap {
    let cells = (0..HEIGHTMAP_SIZE)
        .map(|y| {
            (0..HEIGHTMAP_SIZE)
                .map(|x| ((x as f32 * 0.2).sin() + (y as f32 * 0.15).cos()) * 10.0)
                .collect()
        })
        .collect();
    Heightmap {
        size: HEIGHTMAP_SIZE as u32,
        cells,
    }
}

/// One of each awkward shape.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Quirks {
    /// JSON has no NaN or infinity, so serde writes these as null.
    not_a_number: f32,
    infinity: f64,
    tiny: f64,
    huge: f64,
    letter: char,
    tuple: (u8, String, bool),
    array: [f32; 4],
    matrix: Mat4,
    nested_option: Option<Option<u8>>,
    missing: Option<String>,
    empty_list: Vec<u32>,
    empty_map: HashMap<String, u32>,
    empty_text: String,
    multiline: String,
    long_text: String,
    unicode: String,
    timeout: Duration,
    mixed: Vec<Rank>,
}

fn quirks() -> Quirks {
    Quirks {
        not_a_number: f32::NAN,
        infinity: f64::INFINITY,
        tiny: 1e-300,
        huge: 1.5e300,
        letter: 'ß',
        tuple: (7, "seven".into(), true),
        array: [0.0, 0.25, 0.5, 1.0],
        matrix: Mat4::IDENTITY,
        nested_option: Some(None),
        missing: None,
        empty_list: Vec::new(),
        empty_map: HashMap::new(),
        empty_text: String::new(),
        multiline: "First line\nSecond line\n\tIndented third line".into(),
        long_text: "The quick brown fox jumps over the lazy dog. ".repeat(40),
        unicode: "Ünïcödé 日本語 العربية 🙂 \u{200b}zero-width".into(),
        timeout: Duration::from_millis(1500),
        mixed: vec![
            Rank::Private,
            Rank::Sergeant { squad: 3 },
            Rank::Captain("Alpha".into()),
        ],
    }
}

/// Eight levels deep.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Nest {
    depth: u32,
    child: Option<Level1>,
}

#[derive(Reflect)]
struct Level1 {
    label: String,
    child: Level2,
}

#[derive(Reflect)]
struct Level2 {
    values: Vec<u32>,
    child: Level3,
}

#[derive(Reflect)]
struct Level3 {
    lookup: HashMap<String, Level4>,
}

#[derive(Reflect)]
struct Level4 {
    pair: (f32, f32),
    child: Level5,
}

#[derive(Reflect)]
struct Level5 {
    rank: Rank,
    child: Level6,
}

#[derive(Reflect)]
struct Level6 {
    flags: Vec<bool>,
    leaf: String,
}

fn nest() -> Nest {
    let level4 = |leaf: &str| Level4 {
        pair: (1.0, 2.0),
        child: Level5 {
            rank: Rank::Sergeant { squad: 2 },
            child: Level6 {
                flags: vec![true, false, true],
                leaf: leaf.into(),
            },
        },
    };
    Nest {
        depth: 8,
        child: Some(Level1 {
            label: "top".into(),
            child: Level2 {
                values: vec![1, 2, 3],
                child: Level3 {
                    lookup: HashMap::from([
                        ("left".into(), level4("left leaf")),
                        ("right".into(), level4("right leaf")),
                    ]),
                },
            },
        }),
    }
}

#[derive(Reflect)]
enum LogLevel {
    Info,
    Warning,
    Error { code: u16 },
}

#[derive(Reflect)]
struct LogLine {
    tick: u64,
    level: LogLevel,
    text: String,
}

/// A thousand lines in a queue.
#[derive(Resource, Reflect)]
#[reflect(Resource)]
struct Log {
    lines: VecDeque<LogLine>,
}

fn log() -> Log {
    let lines = (0..LOG_LENGTH)
        .map(|i| {
            let level = match i % 25 {
                0 => LogLevel::Error {
                    code: 500 + (i % 7) as u16,
                },
                1..=4 => LogLevel::Warning,
                _ => LogLevel::Info,
            };
            LogLine {
                tick: u64::from(i) * 16,
                level,
                text: format!("Log line {i}"),
            }
        })
        .collect();
    Log { lines }
}

/// Keyed by entity, filled once the scene has spawned.
#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
struct Owners {
    by_entity: HashMap<Entity, String>,
}

fn record_owners(mut commands: Commands, named: Query<(Entity, &Name), Without<ChildOf>>) {
    let by_entity = named
        .iter()
        .take(25)
        .map(|(entity, name)| (entity, format!("Owned by {name}")))
        .collect();
    commands.insert_resource(Owners { by_entity });
}
