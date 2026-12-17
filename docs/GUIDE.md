# User guide

How to use each part of Periscope. The [README](../README.md) covers setting it up.

- [Overview](#overview)
- [Home](#home)
- [Entities and resources](#entities-and-resources)
- [Query](#query)
- [Editing](#editing)
- [Watch](#watch)
- [Systems](#systems)
- [Visualize](#visualize)
- [Events](#events)
- [Messages](#messages)
- [Types](#types)
- [Search and links](#search-and-links)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Ask: a local model for your game](#ask-a-local-model-for-your-game)
- [Known limitations](#known-limitations)

## Overview

Periscope asks your app which BRP methods it supports (`rpc.discover`) and hides any feature that needs a missing one. The Home page lists what's unavailable and why.

The tabs are grouped by what they're about: **World** for what's in your app (Entities, Resources, Query and Types), and **Behaviour** for what it does (Systems, Events and Messages), between Home and Visualize.

## Home

Home shows your app at a glance: how many entities have each of your components, which of your resources exist, and how many matches each saved query has. Click a row to open it.

## Entities and resources

Browse, search and sort entities and resources. Your own entities are listed separately from the ones Bevy uses for resources, systems and observers.

The inspector follows the selected entity or resource live. When the app changes a value, the value is highlighted. When it adds or removes a component, the component appears or disappears. Turn on **Live** to keep the entity list itself up to date. While it's on, rows on the page whose components change light up, the same way changed values do in the inspector. Only the page you're looking at is checked, since checking every entity would mean reading every value in the world each second.

On Resources, rows light up when a resource's value changes. **Live** is on by default there, and reads every readable resource once a second in one request. Turn it off to stop.

## Query

Build a query one component at a time, with `with`, `without` and value filters. Results are paged and can refresh live. While **Live** is on, rows whose values change light up. Saved queries are kept per app, and you can export every match as JSON or CSV.

**Rust** copies the Bevy `Query` type that matches the same entities, such as `Query<(Entity, &Health), Without<Boss>>`, to paste into a system. A column you show without requiring it becomes `Option<&T>`, since the query also matches entities without it, and **Has** becomes `Has<T>`. Value filters and sorting can't be part of the type, so they follow as comments. **Copy the query as Rust** in the search (`Ctrl K`) does the same from any tab.

**Totals** reads every match once and sums up the fields of each column: the minimum, maximum and average of numbers, and how many matches have each value of an enum, a yes or no, or text, most common first. It looks up to three structs deep and leaves out lists and maps. Like an export, it reads every match, so on a big world the app pauses once while it runs. The totals don't update live; open them again for fresh ones.

## Editing

- Every value you can change sits in a box. Click it, or anywhere on its row, to change it where it stands. Enter or clicking away saves it, and Escape puts it back. Each value saves on its own. Whatever you save, from a typed value to a checkbox or a removed list item, shows straight away, without waiting for your app to read it back. While you edit a value or a map key, it holds still even if your app keeps changing it, and if you save without changing anything, nothing is written.
- ↑ and ↓ move between values, and Enter edits the one you're on.
- The pencil, or `e`, adds controls to add, remove and rename items in lists, sets and maps.
- Booleans are checkboxes, which save as soon as you click them.
- Enums change from a dropdown, and their data is edited like any other value. Entities read and can be typed as Bevy prints them, such as `37v0`.
- Values with no type information to go by, such as a type that only has serde support, are edited as JSON.
- Long lists and maps start folded, and show 100 items at a time.
- Add and remove components and resources.
- Spawn, duplicate and despawn entities.
- Copy a component, resource or whole entity as JSON, and spawn a new entity from that JSON, in the same run of your app or a later one.

[Known limitations](#known-limitations) covers what BRP can and can't do here.

## Watch

Pin entities, components and resources to a sidebar that stays visible on every tab. Pinned values update live and can be edited there. Pins are kept per app.

## Systems

See which systems read and write each component and resource, one schedule at a time. The schedule list puts the ones that run your own systems first, apart from the ones that run only Bevy's. There are two views:

- **Flow:** a list down the left of every component, resource, message and system in the schedule, with systems grouped by module. With more than 20 systems the modules start folded. Pick one to see what connects to it: a type sits between the systems that write it and the ones that read it, and a system sits between the types it reads and the ones it writes, so data flows left to right either way. The selection's details sit above the drawing: its full path, a link to its type, and what can't run in parallel with it. Clicking anything in the flow moves to it, and Back returns. With nothing picked, the view suggests the most connected types and systems. When more than 20 systems touch a type, they're grouped by module, with one line per module labelled with how many systems it stands for.
- **Matrix:** systems as rows and types as columns, with W or R where one touches the other. It shows the whole schedule at once, and has no lines, so it stays readable for big schedules.

A message's queue, which `MessageReader` reads and `MessageWriter` writes, shows as the message type with a MSG tag. Each node counts what it writes and reads, and types that systems contend for, so they can't run in parallel, are marked. Columns are as wide as their longest name, up to 60 characters. Longer names are cut in the middle and show in full when you hover them. You can search, show only reads or writes, or show only conflicts. The URL keeps the schedule, view and selection.

The button at the end of the header, or `f`, fills the screen with the view. Esc, `f` or the button again, or switching tabs leaves full screen.

## Visualize

Visualize shows your world in four views:

- **Hierarchy:** entities as a parent and child tree. Each column is as wide as the longest name in it, up to 40 characters. Longer names are cut in the middle, keeping both ends, and show in full when you hover or focus them.
- **Archetypes:** entities grouped by the set of components they share.
- **Spatial:** entities plotted by position on a 2D plane, which you can switch.
- **Globe:** entities on a 3D globe or a flat world map.

As on Systems, the button at the end of the header, or `f`, fills the screen, and stays filled as you switch between the four views.

Selecting something shows its live details in a sidebar, with links to open it in Entities or Query.

### Plotting positions

Spatial and Globe can read positions from any component, not only `Transform`. Pick one of the sources Periscope finds, or choose **Custom…** to name a component and field.

Turn on **Parent links** to draw a line from each entity to its parent. They're off by default, since on a crowded map they cost more to redraw as you drag.

The Globe reads fields named `lat` and `lng`. It also treats `x` as longitude and `y` as latitude, the way `geo_types::Point` stores them. If your data has them the other way round, use **Swap lat and lng**. Any value that can't be a coordinate is counted under **Not plotted** instead of being drawn in the wrong place.

### Choosing what to plot

Use **Show** above Spatial and Globe to plot only entities with a component, or without one. Bevy applies the filter, so entities left out aren't sent at all. Spatial and Globe share the filter, and the URL keeps it. Click a type in the legend to hide or show its points. That only hides them in the browser, so the legend still counts them.

On a world with more than 75,000 positioned entities, Spatial and Globe plot about 50,000 and offer **Load all**, and **Only yours** leaves out entities that have none of your app's own components. [Performance](PERFORMANCE.md) explains both.

### Globe

The Globe can show each entity as its own point, group nearby entities with a count, or draw a heat map. As points, entities that would cover each other on screen are drawn as one slightly larger marker with a ring, in the colour most of them have. Hover it to see how many it holds, and click it to zoom in until they separate. Zoomed in far enough, every entity is drawn on its own. **Follow** keeps the selected entity in view as it moves, and **Measure** gives the distance between two points along the Earth's surface.

**Parent links** are off by default, as on Spatial, since they slow moving the globe.

While it loads, the Globe shows a loading panel instead of the map, and the map appears once its points are on it and framed, so it doesn't jump about as they arrive. The panel comes back for **Load all** and for a new source or filter, though not for **Refresh** or live updates.

By default the Globe draws country outlines that ship with Periscope, so it works offline and contacts no map service. Set **Map** to **Detailed** for roads and place names from [OpenFreeMap](https://openfreemap.org). That needs internet access, and it requests map tiles for the area you're viewing. None of your app's data is sent.

## Events

The Events tab shows events (`derive(Event)`), which observers see as they're triggered. Watch up to three event types at once, and each event appears in a live log as it fires, with its value. You can pause the log, search it, open any event to see its full value, and export the events shown as JSON, oldest first. The types you're watching are kept in the link. You can also trigger any event type, starting from a value Periscope fills in from the type's schema. The form stays filled in so you can trigger it again.

Periscope can only see event types registered with `#[reflect(Event)]`. See [Known limitations](#known-limitations) for what Bevy does with the events it keeps for Periscope.

## Messages

The Messages tab shows messages (`derive(Message)`), which systems send with `MessageWriter` and read with `MessageReader`. BRP doesn't report which types are messages, so Periscope finds them in the schedules: every type a `MessageReader` or `MessageWriter` uses is listed, with the systems that write and read it. **Systems** on a row shows that message on the Systems tab.

Click a message to write one for your systems to read on their next run. Periscope fills in a starting value from its schema, and keeps the form filled in so you can send it again. A message no system uses isn't listed, but you can type its name. The chosen message is kept in the link.

BRP can't stream messages, so there's no live log as there is for events, and it can't see a system read one. Instead, after you write a message, Periscope checks the resources its readers write and tells you which changed, which is a good sign the message was read. It shows each of those resources' value below, and clicking a resource's name opens it on the Resources tab to edit.

## Types

The Types tab lists every component, resource, event and message type, by crate, with Bevy's own crates folded. **Show every type** adds the rest of the registry, such as the structs that fields hold. Messages come from the schedules, since the registry doesn't say which types are messages.

Each type has a page showing:

- What it is, and the crate it comes from.
- Its fields, an enum's variants, or what a list or map holds. Each links to that type's own page.
- For a component, how many entities have it and the first few of them, with links to list them in Query or show them on Spatial.
- For a resource, its current value.
- For an event or message, a link to watch it or write one.
- The systems that write and read it, in each schedule, with links to the Systems tab.

The shapes button beside a component or resource in the inspector, on Resources and on Home opens its page. So do a type's name on Archetypes, **About this type** on Systems, and **About** followed by its name in the search (`Ctrl K`).

## Search and links

`Ctrl K` (`⌘K` on macOS) opens one search across entities, resources, components, saved queries, views and commands.

The URL records the connected app, the open tab, the selection, the Visualize view and the current query. That means reloading, the Back button and bookmarks all work. If you open a link in another browser, Periscope connects to the app the link names, as long as that app is on your own computer or is the one you last used. A link to an app anywhere else only fills in the address, and waits for you to click **Connect**, since that app would see anything you edit or send.

## Keyboard shortcuts

Press `?` in Periscope to see the full list. These are the main ones:

| Key | Action |
| --- | --- |
| `Ctrl K` / `⌘K` | Search everything and run commands |
| `0` | Home |
| `1` – `8` | The tabs in order: Entities, Resources, Query, Types, Systems, Events, Messages, Visualize |
| `/` | Search the current page |
| `r` | Refresh Home, Entities or Resources |
| `b` | Switch Entities between your entities and Bevy's |
| `w` | Show or hide the Watch sidebar |
| `a` | Show or hide Ask |
| `f` | Fill the screen with Systems or Visualize, or leave full screen |
| `j` `k` or `↓` `↑` | Next or previous row or component |
| `gg` `G` | First or last row |
| `l` `h` or `→` `←` | Open or close a row or component |
| `e` | Turn on edit mode |
| `p` | Pin or unpin |
| `y` | Copy as JSON |
| `d` | Delete, after you confirm with `y` |
| `[` `]` | Previous or next page |

## Ask: a local model for your game

Ask lets you chat about your game with a language model running on your own machine or network. Periscope uses the OpenAI-compatible chat API and calls your server straight from the browser, so nothing goes to a hosted service.

At the moment the model knows the names of your game's components and resources, but it can't read entities or values. It's told to say so rather than guess. Tools that let it inspect the world are planned, and will come from a separate MCP server. Ask is already set up for them: every tool call is shown in the conversation, and any tool not marked read-only waits for your approval before it runs.

### Setting up a model server

**llama.cpp:** start `llama-server` with `--jinja`, which it needs for tool calls, and pick a model that supports tool calls:

```sh
llama-server -m your-model.gguf --jinja --port 8080
```

**vLLM:** turn on tool calls with the parser that matches your model, for example `hermes` for Qwen. vLLM rejects requests from web pages by default, so allow Periscope's address:

```sh
vllm serve Qwen/Qwen3-8B --enable-auto-tool-choice --tool-call-parser hermes \
  --allowed-origins '["http://localhost:15700"]'
```

Then open Ask and set the server address: `http://localhost:8080/v1` for llama-server, or `http://localhost:8000/v1` for vLLM. If you leave the model blank, Periscope uses the first model the server lists.

Other OpenAI-compatible servers work too, as long as they accept requests from Periscope's address. If your server needs an API key, the key is stored in your browser and sent only to that server.

Some models, such as Qwen3, think before they answer. Periscope folds the thinking away above each answer. To skip it and get much faster answers from small models, turn off **Let the model think first** in Ask's settings.

## Known limitations

- **Shortening lists:** BRP can't shorten a list in place, so removing a list item replaces the whole component or resource. If that would reset fields that serde skips, Periscope asks first.
- **Immutable components:** these are replaced instead of edited in place, so their hooks run.
- **Maps and sets:** BRP paths can't reach inside a map or set, so changing anything in one writes the whole map or set.
- **Duplicating and pasting:** a copy leaves out `Children`, so no other entity loses its children. Other references to entities, such as `ChildOf`, are kept as they are. If you paste JSON from an earlier run of your app, those references point at whichever entity has that ID now. If your app rejects a component, Periscope adds the rest and tells you which ones it skipped.
- **Removals across tabs:** Bevy delivers each component removal to only one watcher. If Periscope is open in more than one tab on the same app, a tab can miss a removal made by your app until you click **Refresh**.
- **Watching events:** each watched type holds a connection open, and browsers allow about six per server, so Periscope watches up to three types at once. Periscope won't watch an event type that might not serialize, because Bevy stops the app when it observes one it can't serialize.
- **Events Bevy keeps:** once a type has been watched, Bevy keeps collecting its events in the app, even after the watch stops, until the next watch collects them. Periscope marks these as **KEPT**. Each event's time is when Periscope received it, since BRP doesn't say when it fired. If two tabs watch the same type, each event reaches only one of them.
- **Types without serde support:** BRP can't read or write a type that doesn't support serde, or any component or resource that holds one, even deep inside. Periscope names the fields at fault and shows the type's fields and their types, but can't show the values.
