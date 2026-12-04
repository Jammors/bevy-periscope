//! A busy schedule, `Simulation`, for seeing how the Systems tab copes with many systems
//! sharing many types. Thirty systems in five modules touch twelve resources and twelve
//! components, in overlapping patterns, and a few write the same thing without an order,
//! so Bevy reports conflicts.
//!
//! It runs after `Update` in its own schedule, so `Update` stays small for the tests. The
//! resources' names sort after Difficulty, which the e2e tests expect first.

use bevy::{app::MainScheduleOrder, ecs::schedule::ScheduleLabel, prelude::*};

#[derive(ScheduleLabel, Clone, Debug, PartialEq, Eq, Hash)]
pub struct Simulation;

pub fn plugin(app: &mut App) {
    app.init_schedule(Simulation);
    app.world_mut()
        .resource_mut::<MainScheduleOrder>()
        .insert_after(Update, Simulation);
    app.init_resource::<Treasury>()
        .init_resource::<TaxRate>()
        .init_resource::<MarketPrices>()
        .init_resource::<Morale>()
        .init_resource::<ThreatLevel>()
        .init_resource::<Forecast>()
        .init_resource::<WindField>()
        .init_resource::<Population>()
        .init_resource::<Research>()
        .init_resource::<Upkeep>()
        .init_resource::<TradeRoutes>()
        .init_resource::<Recruitment>()
        .add_systems(
            Simulation,
            (
                combat::aim,
                combat::fire,
                combat::reload,
                combat::take_cover,
                combat::retreat,
                combat::report_losses,
                economy::collect_taxes,
                economy::pay_upkeep,
                economy::set_prices,
                economy::trade,
                economy::pay_soldiers,
                economy::fund_research,
                ai::assess_threat,
                ai::pick_targets,
                ai::plan_paths,
                ai::recruit,
                ai::form_squads,
                ai::scout,
            ),
        )
        .add_systems(
            Simulation,
            (
                weather::forecast,
                weather::blow_wind,
                weather::grow_crops,
                weather::seek_shelter,
                weather::limit_sight,
                weather::change_season,
                logistics::refuel,
                logistics::load_cargo,
                logistics::reroute_convoys_around_threatened_trade_routes,
                logistics::ration,
                logistics::count_population,
                logistics::balance_books,
            ),
        );
}

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Treasury(i64);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct TaxRate(f32);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct MarketPrices {
    grain: f32,
    fuel: f32,
}

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Morale(f32);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct ThreatLevel(u8);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Forecast {
    rain: f32,
}

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct WindField(Vec2);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Population(u32);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Research(u32);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Upkeep(u32);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct TradeRoutes(u32);

#[derive(Resource, Reflect, Default)]
#[reflect(Resource)]
pub struct Recruitment(u32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Soldier;

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Squad(u32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Ammo(u32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Armor(f32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Target(Option<Entity>);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Path(Vec<Vec2>);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Cargo(u32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Fuel(f32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Wallet(u32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Crop(f32);

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Shelter;

#[derive(Component, Reflect, Default)]
#[reflect(Component)]
pub struct Sight(f32);

// The systems only need to declare what they touch, so their bodies are empty.

pub mod combat {
    use super::*;

    pub fn aim(_: Query<(&Target, &mut Ammo)>, _: Res<WindField>, _: Res<Forecast>) {}
    pub fn fire(_: Query<(&mut Ammo, &Target)>, _: Query<&mut Armor>, _: ResMut<Morale>) {}
    pub fn reload(_: Query<(&mut Ammo, &Cargo)>, _: Res<Upkeep>) {}
    pub fn take_cover(_: Query<(&Soldier, &Shelter, &Sight)>, _: Res<ThreatLevel>) {}
    pub fn retreat(_: Query<(&mut Path, &Squad)>, _: Res<Morale>, _: Res<ThreatLevel>) {}
    pub fn report_losses(_: Query<&Soldier>, _: ResMut<Population>, _: ResMut<Morale>) {}
}

pub mod economy {
    use super::*;

    pub fn collect_taxes(_: ResMut<Treasury>, _: Res<TaxRate>, _: Res<Population>) {}
    pub fn pay_upkeep(_: ResMut<Treasury>, _: Res<Upkeep>, _: Query<&Squad>) {}
    pub fn set_prices(_: ResMut<MarketPrices>, _: Res<Forecast>, _: Res<TradeRoutes>) {}
    pub fn trade(_: Query<(&mut Cargo, &mut Wallet)>, _: Res<MarketPrices>, _: ResMut<Treasury>) {}
    pub fn pay_soldiers(_: Query<(&Soldier, &mut Wallet)>, _: ResMut<Treasury>, _: ResMut<Morale>) {
    }
    pub fn fund_research(_: ResMut<Research>, _: Res<Treasury>) {}
}

pub mod ai {
    use super::*;

    pub fn assess_threat(_: ResMut<ThreatLevel>, _: Query<(&Soldier, &Sight)>) {}
    pub fn pick_targets(_: Query<(&mut Target, &Squad, &Sight)>, _: Res<ThreatLevel>) {}
    pub fn plan_paths(_: Query<(&mut Path, &Target)>, _: Res<Forecast>, _: Res<WindField>) {}
    pub fn recruit(_: ResMut<Recruitment>, _: ResMut<Population>, _: Res<Treasury>) {}
    pub fn form_squads(_: Query<&mut Squad>, _: Res<Recruitment>, _: Res<Morale>) {}
    pub fn scout(_: Query<(&Path, &mut Sight)>, _: Res<Forecast>) {}
}

pub mod weather {
    use super::*;

    pub fn forecast(_: ResMut<Forecast>, _: Res<WindField>) {}
    pub fn blow_wind(_: ResMut<WindField>) {}
    pub fn grow_crops(_: Query<&mut Crop>, _: Res<Forecast>, _: Res<Population>) {}
    pub fn seek_shelter(_: Query<(&Soldier, &mut Shelter)>, _: Res<Forecast>) {}
    pub fn limit_sight(_: Query<&mut Sight>, _: Res<Forecast>, _: Res<WindField>) {}
    pub fn change_season(_: ResMut<Forecast>, _: ResMut<MarketPrices>) {}
}

pub mod logistics {
    use super::*;

    pub fn refuel(_: Query<(&mut Fuel, &Cargo)>, _: Res<MarketPrices>) {}
    pub fn load_cargo(_: Query<(&mut Cargo, &Path)>, _: Res<TradeRoutes>) {}
    pub fn reroute_convoys_around_threatened_trade_routes(
        _: ResMut<TradeRoutes>,
        _: Query<(&mut Path, &Fuel)>,
        _: Res<ThreatLevel>,
    ) {
    }
    pub fn ration(_: Query<(&Crop, &mut Cargo)>, _: ResMut<Morale>, _: Res<Population>) {}
    pub fn count_population(_: ResMut<Population>, _: Query<&Soldier>, _: Query<&Crop>) {}
    pub fn balance_books(_: Res<Treasury>, _: ResMut<Upkeep>, _: ResMut<TaxRate>) {}
}
