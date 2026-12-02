//! Messages, read and written with `MessageReader` and `MessageWriter`, and observer events,
//! in the shapes an app uses them, for checking the Events tab finds and sends them all.
//!
//! What every reader and observer receives goes into `SignalLog`, so a message written or an
//! event triggered from Periscope can be seen arriving on the Resources tab.

use std::collections::VecDeque;

use bevy::prelude::*;

// The log keeps the latest lines only.
const LOG_LINES: usize = 20;
// `send_orders` writes one about every 5 seconds at 60 frames a second, and `send_beacons`
// about every 10, so what Periscope writes stands out in the log.
const ORDER_PERIOD_FRAMES: u32 = 300;
const BEACON_PERIOD_FRAMES: u32 = 600;

pub fn plugin(app: &mut App) {
    app.init_resource::<SignalLog>()
        .add_message::<TradeOrder>()
        .add_message::<SquadCommand>()
        .add_message::<Score>()
        .add_message::<Beacon>()
        .add_message::<Inquiry>()
        .add_message::<Orphan>()
        .add_message::<Unreflected>()
        .add_message::<Unregistered>()
        .add_systems(
            Update,
            (
                send_orders,
                fill_orders,
                follow_commands,
                keep_score,
                send_beacons,
                answer_inquiries,
                read_unreflected,
                read_unregistered,
            ),
        )
        // In another schedule, so one message has readers in two.
        .add_systems(FixedUpdate, audit_orders)
        .add_systems(PostStartup, observe_base)
        .add_observer(on_alarm)
        .add_observer(on_weather_shift)
        .add_observer(on_damaged);
}

/// The latest messages and events the fixture's readers and observers received.
#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct SignalLog {
    received: u32,
    lines: VecDeque<String>,
}

impl SignalLog {
    fn push(&mut self, line: String) {
        self.received += 1;
        self.lines.push_front(line);
        self.lines.truncate(LOG_LINES);
    }
}

// Messages.

/// A struct message, written by a system and read in two schedules.
#[derive(Message, Reflect, Clone, Debug)]
#[reflect(Message)]
pub struct TradeOrder {
    item: String,
    quantity: u32,
    price: f32,
}

/// An enum message with each shape of variant.
#[derive(Message, Reflect, Clone, Debug)]
#[reflect(Message)]
pub enum SquadCommand {
    Halt,
    Say(String),
    Move { x: f32, y: f32 },
}

/// A tuple message.
#[derive(Message, Reflect, Clone, Debug)]
#[reflect(Message)]
pub struct Score(u32);

/// Written by a system, but nothing reads it.
#[derive(Message, Reflect, Clone, Debug)]
#[reflect(Message)]
pub struct Beacon {
    id: u32,
}

/// Read by a system, but nothing in the app writes it.
#[derive(Message, Reflect, Clone, Debug)]
#[reflect(Message)]
pub struct Inquiry {
    question: String,
}

/// Added, but no system reads or writes it, so Periscope can't find it in the schedules.
#[derive(Message, Reflect, Clone, Debug)]
#[reflect(Message)]
pub struct Orphan {
    note: String,
}

/// Read by a system, but without `#[reflect(Message)]`, so BRP refuses to write it.
#[derive(Message, Reflect, Clone, Debug)]
pub struct Unreflected {
    code: u32,
}

/// Read by a system, but not `Reflect` at all, so it isn't in the type registry and Periscope
/// can't tell what fields it has.
#[derive(Message, Clone, Debug)]
pub struct Unregistered {
    code: u32,
}

fn send_orders(mut frames: Local<u32>, mut orders: MessageWriter<TradeOrder>) {
    *frames += 1;
    if (*frames).is_multiple_of(ORDER_PERIOD_FRAMES) {
        orders.write(TradeOrder {
            item: "grain".into(),
            quantity: 3,
            price: 2.5,
        });
    }
}

fn fill_orders(mut orders: MessageReader<TradeOrder>, mut log: ResMut<SignalLog>) {
    for order in orders.read() {
        log.push(format!(
            "fill_orders read TradeOrder: {} {} at {}",
            order.quantity, order.item, order.price
        ));
    }
}

fn audit_orders(mut orders: MessageReader<TradeOrder>, mut log: ResMut<SignalLog>) {
    for order in orders.read() {
        log.push(format!("audit_orders read TradeOrder: {}", order.item));
    }
}

fn follow_commands(mut commands: MessageReader<SquadCommand>, mut log: ResMut<SignalLog>) {
    for command in commands.read() {
        log.push(format!("follow_commands read {command:?}"));
    }
}

fn keep_score(mut scores: MessageReader<Score>, mut log: ResMut<SignalLog>) {
    for Score(points) in scores.read() {
        log.push(format!("keep_score read Score: {points}"));
    }
}

fn send_beacons(mut frames: Local<u32>, mut beacons: MessageWriter<Beacon>) {
    *frames += 1;
    if (*frames).is_multiple_of(BEACON_PERIOD_FRAMES) {
        beacons.write(Beacon {
            id: *frames / BEACON_PERIOD_FRAMES,
        });
    }
}

fn answer_inquiries(mut inquiries: MessageReader<Inquiry>, mut log: ResMut<SignalLog>) {
    for inquiry in inquiries.read() {
        log.push(format!(
            "answer_inquiries read Inquiry: {}",
            inquiry.question
        ));
    }
}

fn read_unreflected(mut messages: MessageReader<Unreflected>, mut log: ResMut<SignalLog>) {
    for message in messages.read() {
        log.push(format!(
            "read_unreflected read Unreflected: {}",
            message.code
        ));
    }
}

fn read_unregistered(mut messages: MessageReader<Unregistered>, mut log: ResMut<SignalLog>) {
    for message in messages.read() {
        log.push(format!(
            "read_unregistered read Unregistered: {}",
            message.code
        ));
    }
}

// Observer events.

#[derive(Reflect, Clone, Debug, Default)]
pub enum AlarmLevel {
    #[default]
    Low,
    High,
}

/// A struct event with a mix of field types, seen by a global observer.
#[derive(Event, Reflect, Clone, Debug)]
#[reflect(Event)]
pub struct Alarm {
    level: AlarmLevel,
    zone: String,
    units: Vec<u32>,
    note: Option<String>,
}

/// An enum event.
#[derive(Event, Reflect, Clone, Debug)]
#[reflect(Event)]
pub enum WeatherShift {
    Clear,
    Rain(f32),
    Storm { wind: f32 },
}

/// An entity event whose target is a named field.
#[derive(EntityEvent, Reflect, Clone, Debug)]
#[reflect(Event)]
pub struct Damaged {
    #[event_target]
    victim: Entity,
    amount: f32,
}

/// An entity event that bubbles up through parents, seen by an observer on Base. Without
/// `auto_propagate`, it would only go up if an observer on the target asked it to.
#[derive(EntityEvent, Reflect, Clone, Debug)]
#[entity_event(propagate, auto_propagate)]
#[reflect(Event)]
pub struct Bubble {
    entity: Entity,
}

/// An event without `#[reflect(Event)]`, which BRP can't trigger, so Periscope doesn't list it.
#[derive(Event, Reflect, Clone, Debug)]
pub struct Unlisted {
    reason: String,
}

fn on_alarm(alarm: On<Alarm>, mut log: ResMut<SignalLog>) {
    log.push(format!(
        "on_alarm saw Alarm: {:?} in {}",
        alarm.level, alarm.zone
    ));
}

fn on_weather_shift(shift: On<WeatherShift>, mut log: ResMut<SignalLog>) {
    log.push(format!("on_weather_shift saw {:?}", *shift));
}

fn on_damaged(damaged: On<Damaged>, mut log: ResMut<SignalLog>) {
    log.push(format!(
        "on_damaged saw Damaged: {} hit for {}",
        damaged.victim, damaged.amount
    ));
}

/// Watches Base for `Bubble`, which reaches it from any entity under it.
fn observe_base(mut commands: Commands, named: Query<(Entity, &Name)>) {
    let Some((base, _)) = named.iter().find(|(_, name)| name.as_str() == "Base") else {
        return;
    };
    commands
        .entity(base)
        .observe(|bubble: On<Bubble>, mut log: ResMut<SignalLog>| {
            log.push(format!("Base saw Bubble from {}", bubble.entity));
        });
}
