/**
 * Lore generator: gives every generated system a short history, a present-day
 * picture, local customs and a notable location or two, built from what the
 * generator already decided (region, world type, population, trade, lanes).
 * Seeded, so a system always tells the same story for the same settings.
 */
import { rng, hashString } from "./galaxy-model.js";

const ORIGINS = {
  core: [
    "was settled in the first great wave of hyperspace exploration, long before the Republic kept proper records",
    "is one of the old colonies of the Core, founded when hyperspace routes were still being charted by hand",
    "was claimed by a Core noble house in the Republic's early centuries and has been passed down through its heirs ever since"
  ],
  inner: [
    "was colonised during the Republic's early expansion, when every new world was a prize",
    "began as a waystation for Core merchants pushing outwards along the trade routes",
    "was founded by settlers who found the Core too crowded and too expensive"
  ],
  mid: [
    "was opened up by survey scouts during the Expansion era and settled soon after",
    "was settled by colonists who bought a cheap charter and a one-way trip",
    "grew up around a supply depot built for a long-forgotten military campaign"
  ],
  outer: [
    "was settled by frontier prospectors chasing rumours of easy riches",
    "began as a hideout for people who did not want to be found",
    "was claimed by a small trade house that went bankrupt and left its colonists to fend for themselves",
    "was charted by a lone scout whose name the locals still argue about"
  ],
  wild: [
    "has been charted by only a handful of scouts, and most of their reports disagree",
    "lies beyond the reach of reliable hyperspace routes, which has kept it isolated for millennia",
    "appears on old star charts under a different name, and nobody remembers why it was renamed"
  ],
  hutt: [
    "has paid tribute to the Hutts for centuries, under one kajidic or another",
    "was won by a Hutt clan in a bet, and lost and won again several times since",
    "was settled by indentured workers brought in by the Hutts to work its land"
  ]
};
const REGION_GROUP = {
  "Deep Core": "core",
  "Core Worlds": "core",
  Colonies: "inner",
  "Inner Rim": "inner",
  "Expansion Region": "mid",
  "Mid Rim": "mid",
  "Outer Rim": "outer",
  "Wild Space": "wild",
  "Unknown Regions": "wild",
  "Hutt Space": "hutt"
};

// past events: text, an optional notable location it leaves behind, and when it fits
const EVENTS = [
  { text: "A plague in the Old Republic era emptied half its settlements", place: "The plague cemeteries outside the old capital", when: (c) => c.pop >= 2 },
  { text: "A mining boom brought prospectors by the thousand, then went bust almost overnight", place: "Abandoned boomtown streets", when: (c) => ["barren", "rocky", "desert", "lava", "ice"].includes(c.type) },
  { text: "Pirates used it as a base for a generation, until a Republic task force burned them out", place: "The old pirate caves, still full of booby traps", when: (c) => c.group !== "core" },
  { text: "It changed hands several times during the Clone Wars", place: "Clone Wars trenches and wrecked droid walkers", when: (c) => c.group === "mid" || c.group === "outer" || c.group === "inner" },
  { text: "A small Jedi outpost stood here until the Purge, and nobody local will say what happened to it", place: "The sealed Jedi outpost", when: () => true },
  { text: "Surveyors uncovered ancient ruins, and the authorities sealed the site within the week", place: "The sealed ruin site", when: () => true },
  { text: "A hyperspace accident left a starliner wreck that still orbits the planet", place: "The orbiting starliner wreck", when: () => true },
  { text: "Two founding families have feuded for so long that nobody remembers how it started", place: "The divided capital, split down its main street", when: (c) => c.pop >= 2 },
  { text: "A rebellion against an unpopular governor failed, and its leaders' names are still whispered", place: "The old governor's fortress", when: (c) => c.pop >= 2 },
  { text: "An industrial disaster left it under quarantine for a decade", place: "The exclusion zone around the old refinery", when: (c) => c.pop >= 1 && c.type !== "gas" },
  { text: "The Separatists hid a droid foundry here during the Clone Wars", place: "The buried droid foundry", when: (c) => c.group !== "core" && c.group !== "wild" },
  { text: "An Imperial survey team stripped its most valuable resources and left", place: "Imperial survey camp ruins", when: () => true },
  { text: "A colony ship crash-landed here, and the survivors' descendants still live near the wreck", place: "The colony-ship wreck", when: (c) => c.habitable },
  { text: "A great storm season wiped out the first settlement, and the colony was rebuilt further inland", place: "The drowned first settlement", when: (c) => ["ocean", "tropical", "swamp", "jungle"].includes(c.type) },
  { text: "An ancient species once lived here, and their carved monuments are found all over the planet", place: "Carved monuments of a vanished people", when: (c) => c.habitable },
  { text: "Its only city was built by a mad shipping magnate who wanted a palace no one could reach", place: "The magnate's palace", when: (c) => c.group === "outer" || c.group === "wild" },
  { text: "A smuggling ring ran spice through it for decades under the noses of the customs office", place: "Hidden landing strips in the back country", when: (c) => c.pop >= 1 },
  { text: "It was once a prison colony, and many locals are descended from the inmates", place: "The old prison complex", when: (c) => c.group !== "core" }
];

const PRESENT = [
  "Today the world is empty but for ruins and the occasional scavenger.",
  "Today only a few hardy outposts remain, and most visitors are passing through.",
  "Today a small, close-knit colony gets by on {trade}.",
  "Today its towns are busy with {trade}, and its people are proud of what they have built.",
  "Today it is a populous world whose wealth comes from {trade}.",
  "Today its cities cover the surface, and {trade} keeps them running."
];

const CUSTOMS = [
  "Locals are known for their hospitality to travellers",
  "Locals distrust offworlders and say so to their faces",
  "Locals celebrate an elaborate festival every year, which no visitor fully understands",
  "Locals are famous as pilots and mechanics",
  "Locals are fiercely independent and resent anyone who tries to govern them",
  "Local law is strict, and punishments are harsh",
  "Locals love gambling, and nearly every dispute is settled with a wager",
  "Locals keep old traditions of storytelling and song",
  "Locals are deeply superstitious about the night sky",
  "Locals hold their elders' word as law",
  "Locals are known for their cooking, which visitors either love or regret"
];

const LANE_LINES = [
  "Traffic on the {lane} keeps its spaceport busy",
  "Its place on the {lane} has made it a stopover for freighters",
  "Patrols on the {lane} have made it a dangerous place to smuggle"
];

const MINOR_WORLDS = {
  barren: ["An airless rock pocked with old mining claims.", "A grey, cratered world with nothing to recommend it.", "A dead world where a single automated beacon still blinks."],
  rocky: ["A rocky world of canyons and thin air.", "A cold, rocky world with a few abandoned survey markers.", "A craggy world prospected and passed over."],
  lava: ["A molten world too close to its star.", "A volcanic world whose surface is never still."],
  ice: ["A frozen world of glaciers and frost storms.", "An ice world whose water is hauled off by passing freighters."],
  desert: ["A dry world of dunes and dust storms.", "A sun-blasted desert world with a few nomads."],
  gas: ["A banded gas giant with a few gas-skimming platforms.", "A gas giant whose storms can be seen from the main world.", "A pale gas giant ringed by small moons."],
  toxic: ["A world shrouded in poisonous clouds.", "A toxic world that eats through unshielded hulls."],
  ocean: ["A small ocean world with no land to speak of.", "A water world whose seas freeze in winter."],
  jungle: ["A humid jungle world swarming with insects.", "A jungle world nobody has bothered to settle."],
  swamp: ["A fog-bound swamp world.", "A swampy world of methane bogs."]
};

const pickOne = (rand, list) => list[Math.floor(rand() * list.length)];

/** Adds generated lore to a generated system (mutates and returns it). */
export function generateLore(detail, { lanes = [], seed = 0, minorOnly = false } = {}) {
  const rand = rng(hashString(`lore|${detail.id}|${seed}`));
  const main = detail.bodies.find((b) => b.main) ?? detail.bodies[0];
  if (minorOnly) {
    // a system with written lore: only describe its other worlds
    for (const b of detail.bodies) if (b !== main) b.description ??= pickOne(rand, MINOR_WORLDS[b.type] ?? MINOR_WORLDS.rocky);
    return detail;
  }
  const ctx = {
    group: REGION_GROUP[detail.region] ?? "outer",
    type: main?.type ?? "rocky",
    pop: main?.population ?? 1,
    habitable: ["grassland", "forest", "ocean", "jungle", "desert", "swamp", "tropical", "ecumenopolis"].includes(main?.type)
  };
  const name = detail.name;
  const parts = [`${name} ${pickOne(rand, ORIGINS[ctx.group])}.`];

  const events = EVENTS.filter((ev) => ev.when(ctx));
  const chosen = [];
  const n = ctx.pop >= 3 ? 2 : 1;
  while (chosen.length < n && events.length) chosen.push(...events.splice(Math.floor(rand() * events.length), 1));
  for (const ev of chosen) parts.push(`${ev.text}.`);

  parts.push(PRESENT[ctx.pop].replace("{trade}", main?.trade ?? "trade"));
  if (lanes.length && ctx.pop >= 1) parts.push(`${pickOne(rand, LANE_LINES).replace("{lane}", pickOne(rand, lanes))}.`);
  if (ctx.pop >= 2) parts.push(`${pickOne(rand, CUSTOMS)}.`);
  detail.history = parts.join(" ");
  detail.summary ??= (main?.description ?? "").split(". ")[0].replace(/\.?$/, ".");

  if (main) {
    main.features = [...(main.features ?? []), ...chosen.filter((ev) => ev.place).slice(0, 2).map((ev) => ev.place)];
  }
  for (const b of detail.bodies) {
    if (b === main) continue;
    b.description ??= pickOne(rand, MINOR_WORLDS[b.type] ?? MINOR_WORLDS.rocky);
  }
  return detail;
}
