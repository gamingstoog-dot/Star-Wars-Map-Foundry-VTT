# Star Wars Galaxy Map for Foundry VTT (fan-made)

An interactive galaxy map that runs inside Foundry VTT, for any game system.

- **Galaxy view**: pan and zoom a stylised spiral galaxy with the lettered grid, hyperlanes, 32 featured systems and about 6,700 catalogue systems that appear as you zoom in. Search finds any of them.
- **Regions overlay**: switch the overlay between Factions, Regions and None. Regions shows the Deep Core, Core Worlds, Colonies, Inner Rim, Expansion Region, Mid Rim, Outer Rim, Wild Space, Unknown Regions and Hutt Space, with system counts. Region shapes are worked out from where the catalogue's systems sit, so they follow the data.
- **Hidden Unknown Regions**: systems in the Unknown Regions start hidden from players. The GM sees them dimmed and marked "(hidden)", can reveal or hide them one at a time from the Details panel or all at once from the Factions tab, and can hide any other system too. Faction territory around hidden systems is masked from players, so borders in uncharted space only appear once the GM reveals the systems there.
- **Faction overlay**: territory is drawn from the active era preset. The GM can switch presets and paint systems to a faction, and every change syncs to players.
- **Jedi Civil War preset (c. 3956 BBY)**: Malak's Sith Empire holds much of the northern Outer Rim, Taris and the Star Forge; the Republic holds the rest; the Exchange, Czerka, the Selkath of Manaan, the Jedi Enclave on Dantooine and the scattered Mandalorian clans have their own holdings. Taris, Dantooine, Manaan, Korriban, Kashyyyk, Tatooine, Lehon, Telos, Malachor, Onderon and others have era statuses and hooks, and the Star Forge is intact. Presets can key a generated system's main world by the system id, and can override a planet's description and notable locations.
- **Factions**: 45 built-in factions across the eras, from the Empire and Republic down to Hutt kajidics, crime syndicates, pirate gangs, corporate powers and the minor states of Wild Space and the Unknown Regions (such as the Chiss Ascendancy, Trianii Rangers, Vak Combine and Ssi-ruuvi Imperium). Click a faction for its description, type, eras and the systems it holds. The GM can create new factions, and edit, recolour or delete any faction, including the built-in ones. Deleted built-in factions can be restored, and edits to them can be undone.
- **Era presets**: *Galactic Civil War (c. 0-4 ABY)*, *Clone Wars (c. 21 BBY)* and a *Blank canvas*.
- **System view**: click a system (or keep zooming into it) to open an animated orbital map with its stars, planets, moons, rings and asteroid belts. Binary stars orbit each other. Catalogue systems get a generated system (seeded by name, so it is the same for everyone) that the GM can write up.
- **Planet details**: click a planet for its description, notable locations, current status under the active preset, and plot hooks. The GM can edit status, hooks and private notes, or mark a world destroyed (it renders as debris).
- **Campaign date**: the GM sets the in-game date on the Galactic Standard Calendar (368-day years, counted BBY/ABY), or steps it forward by a day, week, month or year. Each era preset keeps its own date and starts at a sensible point (21 BBY, 0 ABY, 3956 BBY). Orbits are drawn for that date, so planets sit where they should; the playback slider runs slowly from it (about an hour to ten days per second), and ⟲ returns to the campaign date.
- **Evolving worlds**: the GM can set any planet, moon or station's condition (normal, occupied, blockaded, under siege, quarantined, abandoned or destroyed). Conditions are saved in the world with the active preset, shown on the planet panel, drawn in the system view (blockade ships, siege fire, quarantine ring, occupation ring, debris) and marked with a small coloured diamond on the galaxy map.
- **Lore for known systems**: about 240 catalogue systems with established lore (Jakku, Ilum, Moraband/Korriban, Taris, Dathomir, Ferrix and many more) have their main world, a description, history and notable locations written up in `data/lore.json`.
- **Generated systems**: everything else is generated from a few base settings the GM can change in the Factions tab: planets per system, the share of habitable main worlds, moons, binary stars and how densely settled the galaxy is. Each generated main world gets a population, a starport class and a local trade, shaped by its region. Each generated system also gets generated lore: how it was settled, one or two events from its past (which leave notable locations behind, such as a sealed Jedi outpost or a colony-ship wreck), what it is like today and a local custom. *Reroll galaxy* changes the seed to generate every system again.
- **Lore**: the 33 featured systems carry a history of the system plus lore, notable locations and lore-based hooks for their key worlds. This includes Lehon at G-11 in the Unknown Regions, with the wrecked Star Forge in orbit. Like other Unknown Regions systems, Lehon starts hidden from players.
- **Zoom detail**: systems are ranked by importance. Featured worlds and systems on major hyperlanes stay visible when zoomed out; systems on minor lanes, then all the rest, grow and gain labels as you zoom in.
- **Hyperlanes**: named lanes are routed through the systems they pass, drawn as smooth curves, and straightened where the listed stops would double back. Zoom in close and a faint network of unnamed local routes links neighbouring systems (toggle *Local routes*).
- **Scenes and party location**: on any system or planet the GM can attach Foundry scenes (pick from the list or drag one from the Scenes directory), then View or Activate them from the map. Activating a scene also moves the party marker there. The GM can mark which system or planet the party is on; everyone sees the gold PARTY marker, and the ⚑ button flies straight to it.
- **Wookieepedia links**: system and planet panels link to the matching Wookieepedia article (system articles as "Name system"). Systems without written lore link to a Wookieepedia search instead. A body can set `wiki` in the data to override the article title.
- **Generated plot hooks**: every planet, including catalogue worlds, gets suggested hooks built from its terrain, the faction holding it, rival factions nearby, hyperlanes through the system, its region, whether it is a moon, and whether it has been destroyed. The GM can roll new ideas and keep any they like as a permanent hook. Players only see suggestions when *Show plot hooks to players* is on.

It works on Foundry **v11, v12 and v13** and uses only core APIs (settings, sockets, scene controls, keybindings), so it does not depend on any game system.

## Install

In Foundry: *Add-on Modules → Install Module*, and paste this manifest URL:

```
https://github.com/gamingstoog-dot/Star-Wars-Map-Foundry-VTT/releases/latest/download/module.json
```

The manifest URL works once a GitHub release has been published; the release workflow attaches `module.json` and `module.zip` automatically. Until then, copy this repository into `Data/modules/star-wars-galaxy-map`.

## Use

- Open the map with the **globe button** in the Token controls, or bind a key under *Configure Controls*.
- Macro or console: `game.modules.get("star-wars-galaxy-map").api.open()`.
- **Show to players** (GM) opens your current view on every connected player's screen.
- Settings: *Show plot hooks to players* (off by default) and *Players can open the map*.

### Controls

| Action | Galaxy view | System view |
| --- | --- | --- |
| Pan | Drag | Drag |
| Zoom | Mouse wheel, pinch, +/- buttons | Same |
| Open | Click a system, or zoom all the way into it | Click a planet or moon |
| Go back | | "◂ Galaxy" or zoom all the way out |

GM painting: on the Factions tab, press **Paint territory**, pick a faction in the legend, then click systems. Right-click a system to revert it to the preset's value.

## Adding or changing content

All content is plain JSON in `data/`:

- `data/systems.json`: systems, their grid square (`"grid": "R-16"`, with an optional `offset` inside the square), stars, planets, moons, belts, descriptions, notable locations and plot hooks. Orbit `a` is a display distance and `period` is in standard days. Hyperlanes are lists of system ids or `[x, y]` grid points, with a `tier` of `major` or `minor`. There are 5 major and 19 minor routes. Each route is drawn through systems known to lie on it, so its exact path is approximate.
- `data/lore.json`: lore for catalogue systems, keyed by `Name|Grid` (main world type, description, history, notable locations).
- `data/catalog.json`: the catalogue of systems as `[name, sector, region index, grid]` rows. `tools/parse_systems_pdf.py` rebuilds it from a system-list PDF (see the script's header).
- `data/factions.json`: factions with id, name, colour, type, eras, base, description and the status line shown on planets they hold.
- `data/presets/*.json`: an era preset (Galactic Civil War, Clone Wars, Jedi Civil War, blank). `zones` give broad coverage (whole regions, catalogue sectors, circles or polygons in grid units), `control` assigns systems to factions (`null` for unclaimed), and `planets` sets per-planet status, extra hooks and `destroyed`.
- `data/presets.json`: which presets appear and which is the default.

GM changes made in Foundry are stored in a world setting, on top of the bundled data. Use **Export / Import** on the Factions tab to move them between worlds.

## Preview without Foundry

```
python3 -m http.server 8000     # from the repository root
# open http://localhost:8000/dev/index.html
```

`node tools/build-preview.mjs` bundles everything into a single `dist/preview.html`.

## Notes

All artwork is generated procedurally in code and all descriptions and plot hooks are original text. Positions follow the commonly used galactic grid. Catalogue systems are placed at a consistent random spot inside their listed grid square, so positions within a square are approximate.

This is an unofficial fan project. Star Wars and related names are trademarks of Lucasfilm Ltd. This module is not affiliated with or endorsed by Lucasfilm or Disney.
