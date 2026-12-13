# Star Wars Galaxy Map for Foundry VTT (fan-made)

An interactive galaxy map that runs inside Foundry VTT, for any game system.

- **Galaxy view**: pan and zoom a stylised spiral galaxy with the lettered grid, hyperlanes, 32 featured systems and about 6,700 catalogue systems that appear as you zoom in. Search finds any of them.
- **Regions overlay**: switch the overlay between Factions, Regions and None. Regions shows the Deep Core, Core Worlds, Colonies, Inner Rim, Expansion Region, Mid Rim, Outer Rim, Wild Space, Unknown Regions and Hutt Space, with system counts. Region shapes are worked out from where the catalogue's systems sit, so they follow the data.
- **Hidden Unknown Regions**: systems in the Unknown Regions start hidden from players. The GM sees them dimmed and marked "(hidden)", can reveal or hide them one at a time from the Details panel or all at once from the Factions tab, and can hide any other system too.
- **Faction overlay**: territory is drawn from the active era preset. The GM can switch presets, paint systems to a faction, add custom factions, and every change syncs to players.
- **Era presets**: *Galactic Civil War (c. 0-4 ABY)*, *Clone Wars (c. 21 BBY)* and a *Blank canvas*.
- **System view**: click a system (or keep zooming into it) to open an animated orbital map with its stars, planets, moons, rings and asteroid belts. Binary stars orbit each other. Catalogue systems get a generated system (seeded by name, so it is the same for everyone) that the GM can write up.
- **Planet details**: click a planet for its description, notable locations, current status under the active preset, and plot hooks. The GM can edit status, hooks and private notes, or mark a world destroyed (it renders as debris).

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

- `data/systems.json`: systems, their grid square (`"grid": "R-16"`, with an optional `offset` inside the square), stars, planets, moons, belts, descriptions, notable locations and plot hooks. Orbit `a` is a display distance and `period` is in standard days. Hyperlanes are lists of system ids or `[x, y]` grid points.
- `data/catalog.json`: the catalogue of systems as `[name, sector, region index, grid]` rows. `tools/parse_systems_pdf.py` rebuilds it from a system-list PDF (see the script's header).
- `data/factions.json`: faction id, name, colour and default status line.
- `data/presets/*.json`: an era preset. `zones` give broad coverage (whole regions, circles or polygons in grid units), `control` assigns systems to factions (`null` for unclaimed), and `planets` sets per-planet status, extra hooks and `destroyed`.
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
