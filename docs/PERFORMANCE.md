# Performance

How Periscope keeps from pausing your app, and how long each view takes on a large world.

BRP requests run inside your app's frame, so a slow request pauses the app while it runs.

Filtering on which components an entity has is cheap. Filtering or sorting on values is not, because every matching value has to be fetched. In a test world of 100,000 entities, one such query paused the app for about half a second. Live queries slow down on their own to limit this, and they pause when you leave the Query tab.

Spatial and Globe read every position on each update, so they work the same way. Live updates start at once per second for up to 20,000 entities, and are off by default above that.

Each tab reads the world the first time you open it, not when Periscope connects, so opening one tab doesn't pause your app for all of them. Views that need many requests show what they have as it arrives: Archetypes draws its blocks as its sample comes in, and Home shows its totals before each component's count. Home's component counts and the Spatial legend read only entity IDs, one query per component, and for a component most entities have, they ask for the entities without it instead. The queries go in rounds of about 20,000 expected IDs, so the app answers them over several short frames instead of one long one: the many rare components share a frame, and common ones go alone.

A read that returns more than 15,000 entities, as Entities, Hierarchy, Spatial and Globe make on a large world, is sent in parts of about 12,500, one after another, and at most 10 parts. Periscope picks the parts from the components of up to 30 sampled entities, as those with a component and those without it, so they never overlap. Entities that all have the same components can't be split this way, so a part is never smaller than the largest group of those. The first load reads the matching IDs and that sample, which costs about 150ms at 50,000 entities; later loads reuse the parts. An entity that gains or loses one of those components between two parts can be missing until the next load.

Entities and Hierarchy show their rows and trees as the parts arrive. Spatial reads positions first and draws each part as it arrives, then reads names and parent links for the same entities, so the points show before their labels. The Globe draws once, so it reads them together. Above 75,000 entities both stop at about 50,000, reading the parts the sample says are smallest first so that as many kinds of entity as possible appear, and says how many it left out, with **Load all** to read the rest. What's shown is then a set of groups of entities, not an even spread of the world. Narrow it with [**Show**](GUIDE.md#choosing-what-to-plot) to choose which.

Above that size, **Only yours** is on by default: Spatial and Globe plot only entities with at least one of your app's own components, leaving out Bevy's, such as the meshes of a loaded model. BRP's filters can't say "any of these", so Periscope reads those entities as parts that don't overlap: those with your first component, those with your second but not the first, and so on. When positions come from one of your components, every plotted entity is already yours, and the option does nothing.

The Globe animates its pulse only while something pulses: the selected point, or every point when there are 1,500 or fewer. MapLibre redraws the whole globe for each frame of it, which held a 50,000-point globe at about 6 frames a second even with nothing moving. Grouping, merging and parent links are only worked out while they're shown. The heat map is drawn from the merged points, each weighed by how many it holds, which looks the same and made a 250,000-point heat map smooth to move instead of taking over a second a frame. A second full copy of the points is only kept for the pulse, when 1,500 or fewer pulse. MapLibre cuts each source into tiles again at every zoom, and an unused copy of 250,000 points held up drawing after zooming in by about 2 seconds. Merging is what keeps a large world smooth to move: zoomed out, the fixture's 250,000 points draw as about 70 markers, and in the benchmark a 30-step drag took 2.6s instead of 21s.

Above 15,000 entities, Spatial looks for other position sources only when you open the **Position from** picker, since that reads every entity's ID and a sample of entities. The Globe first looks only in your components whose name, or a field's name, suggests coordinates, such as `GeoPosition` or `Site.location`: it counts each one's entities and reads one value. It does the full search when you open **Coordinates from**, or when none of those holds a position. At 250,000 entities in the fixture, that took about 0.6s off the Globe's load. The IDs read for the component it picks are reused when its positions are read, rather than read again, which saves about another 0.25s. Crowded maps draw their points and parent links straight into pixels. Points that would cover each other are merged into one ringed marker, in the colour most of them have, as on the Globe; hover it for how many it holds, and click it to zoom in. Parent links are drawn once between any two small areas of the map. With all 250,000 of the fixture's points at a 2x pixel ratio, a drag's longest frame went from about 150ms to 60ms, or from about 230ms to 80ms with links on. With tens of thousands of links, each redraw while dragging still takes about 65ms at a 2x pixel ratio, which is why **Parent links** starts off.

These figures are from the fixture in Chromium on a production build, including the frame that draws the view. "Longest frame" is the app's longest frame while the view loaded. The Spatial legend is timed from asking for it, once Spatial has finished loading. An idle frame is about 16ms at 50,000 entities and 70ms at 250,000.

| View | 50,000 entities | Longest frame | 250,000 entities | Longest frame |
| --- | --- | --- | --- | --- |
| Entities | 440ms for the first rows, 670ms for all | 35ms | 1.0s for the first rows, 2.5s for all | 155ms |
| Resources | 180ms | 20ms | | |
| Hierarchy | 450ms for the first trees, 770ms for all | 40ms | 1.0s for the first trees, 3.3s for all | 170ms |
| Archetypes | 300ms for the first blocks, 1s for the whole sample | 24ms | 650ms for the first blocks, 3.1s for the whole sample | 116ms |
| Home | 250ms for the totals, 610ms for every count | 26ms | 470ms for the totals, 2.1s for every count | 118ms |
| Spatial | 360ms for the first points, 670ms for all | 33ms | 840ms for the first points, 1.35s for the first 50,000 | 120ms |
| Spatial legend | 350ms | 19ms | 1.2s | 78ms |
| Globe | 1.4s | 48ms | 1.85s for the first 50,000 | 119ms |

The Globe's figures are from `trace.ts --gpu`, which draws WebGL on the GPU, here an RTX 2060. Headless Chromium without it draws WebGL on the CPU and took about twice as long.

`web/bench/` has the scripts that measure these, described under [Benchmarks](../CONTRIBUTING.md#benchmarks).
