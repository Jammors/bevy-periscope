# Changelog

Changes to Periscope that you'd notice as a user, newest first. Each version lists the Bevy version it's tested against. The GitHub [releases](https://github.com/Jammors/bevy-periscope/releases) have the same notes.

## Unreleased

- Components your app hasn't registered for reflection are marked **UNREGISTERED** in the inspector, with why they can't be read, instead of BRP's error. Home explains why your own resources might not show, as it already did for components.
- Home names your own components and resources that your systems use but that aren't registered for reflection, so you can see why they're missing.

## 0.3.0 (2026-12-20)

Tested against Bevy 0.20.

- **A simpler query builder:** **With** and **Without**, as in Bevy, plus value filters. Each component in **With** shows as a column, unless it's a marker or has no serde support, and a button hides the inspector so the table gets the full width. Optional columns and Has are gone, and queries saved before this won't load.
- **Copy a query as Rust:** Query's **Rust** button, or **Copy the query as Rust** in the search, copies the Bevy `Query` type that matches the same entities.
- **Export the event log:** Events can save the events shown as JSON.
- **Totals on Query:** the minimum, maximum and average of each number in the columns, and how often each value of an enum, a yes or no, or text appears, over every match.
- **Rows light up when they change:** on Resources, and on the page of Entities or Query results you're looking at while **Live** is on.
- **Ask is removed.** Periscope no longer chats with a local model.

## 0.2.1 (2026-12-15)

Tested against Bevy 0.20.

- Searching entities while the list is still loading no longer says that no names match before the list has arrived.

## 0.2.0 (2026-12-14)

Tested against Bevy 0.20.

- **Periscope now runs on port 15700, not 5173.** Change the `Access-Control-Allow-Origin` header in your app to `http://localhost:15700`, and allow that address in your Ask model server if it checks. 5173 is Vite's default, so any other project served there had the same access to your app. Saved queries, pins, Ask settings and the remembered app are stored per address, so they don't carry over from 5173.
- A link naming an app on another computer (`?app=`) now fills in the address and waits for you to click **Connect**, instead of connecting straight away.
- The built page sets a Content Security Policy, so scripts can only come from Periscope's own files.
- CSV export also guards against formulas after leading spaces.

## 0.1.0 (2026-12-04)

The first release. Tested against Bevy 0.20.

- **Entities and resources:** browse, search and inspect them, with values that update as your app changes them.
- **Editing:** change any value in place, add and remove components, and spawn, duplicate and despawn entities. Copy entities as JSON and spawn them again from it.
- **Query:** build queries one component at a time, with value filters, live results, saved queries and JSON or CSV export.
- **Watch:** pin entities, components and resources to a sidebar that stays visible and live on every tab.
- **Systems:** see which systems read and write each component and resource, schedule by schedule. Pick a type or system to see what writes and reads it and follow the flow, or see a whole schedule as a matrix. Access conflicts are marked.
- **Events and messages:** watch events as they fire, trigger your own, and write messages for your systems, with what their readers changed.
- **Visualize:** your world as a hierarchy, by archetype, on a 2D map, or on a 3D globe or flat world map.
- **Types:** every registered type, with its fields and the systems that use it.
- **Search and links:** `Ctrl K` finds entities, resources, components and commands, and the URL keeps your place, so reload, Back and shared links work.
- **Ask:** chat about your game with a model running on your own machine.
