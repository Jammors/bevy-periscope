# Changelog

Changes to Periscope that you'd notice as a user, newest first. Each version lists the Bevy version it's tested against. The GitHub [releases](https://github.com/Jammors/bevy-periscope/releases) have the same notes.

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
