/**
 * Pure data helpers (no DOM): the galactic grid, region rasters, faction
 * territory rasters and procedurally generated systems for catalogue entries.
 */

export const GALAXY = {
  // World coordinates are in grid squares. Column A is x 0-1, row 1 is y 0-1.
  width: 24,
  height: 22,
  center: { x: 11.5, y: 10.3 },
  radius: 10.8
};

/** Regions in order from the centre outward, plus the special areas. */
export const REGIONS = [
  { name: "Deep Core", color: "#f4efe2" },
  { name: "Core Worlds", color: "#f2c94c" },
  { name: "Colonies", color: "#ef8f3d" },
  { name: "Inner Rim", color: "#d9668f" },
  { name: "Expansion Region", color: "#3db8a6" },
  { name: "Mid Rim", color: "#9a72e6" },
  { name: "Outer Rim", color: "#4d96e8" },
  { name: "Wild Space", color: "#7d8aa8" },
  { name: "Unknown Regions", color: "#4a5a86" },
  { name: "Hutt Space", color: "#8db53c" }
];
export const REGION_INDEX = new Map(REGIONS.map((r, i) => [r.name, i]));
REGION_INDEX.set("Outer Rim Territories", REGION_INDEX.get("Outer Rim"));
export const UNKNOWN_REGIONS = REGION_INDEX.get("Unknown Regions");

const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWX";
export const COLUMN_LETTERS = COLUMNS;

/** "R-16" -> { col: 17, row: 15 } (zero-based). */
export function parseGrid(grid) {
  const m = /^\s*([A-Xa-x])\s*-?\s*(\d{1,2})\s*$/.exec(grid ?? "");
  if (!m) return null;
  return { col: COLUMNS.indexOf(m[1].toUpperCase()), row: Number(m[2]) - 1 };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small deterministic PRNG so the galaxy looks the same for everyone. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Spatial index                                                       */
/* ------------------------------------------------------------------ */

function bucketIndex(systems) {
  const buckets = new Map();
  for (const s of systems) {
    const k = `${Math.floor(s.x)},${Math.floor(s.y)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(s);
  }
  return buckets;
}

function nearest(buckets, x, y, reach) {
  let best = null;
  let bestD = reach * reach;
  const r = Math.ceil(reach);
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let gy = cy - r; gy <= cy + r; gy++) {
    for (let gx = cx - r; gx <= cx + r; gx++) {
      const list = buckets.get(`${gx},${gy}`);
      if (!list) continue;
      for (const s of list) {
        const d = (s.x - x) ** 2 + (s.y - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Regions: every point takes the region of its nearest listed system  */
/* ------------------------------------------------------------------ */

export const RASTER_RES = 0.08;

/**
 * Each cell takes the region with the most nearby systems (Gaussian-weighted),
 * which turns per-grid-square catalogue data into smooth region shapes.
 * Cells with too little nearby data are left empty (outside the charted galaxy).
 * Also returns, per region, the cell where it is most concentrated (for labels).
 */
export function buildRegionMap(systems) {
  const res = RASTER_RES;
  const w = Math.ceil(GALAXY.width / res);
  const h = Math.ceil(GALAXY.height / res);
  const data = new Int8Array(w * h).fill(-1);
  const nearestSys = new Int32Array(w * h).fill(-1);
  systems.forEach((s, i) => (s._i = i));
  const buckets = bucketIndex(systems.filter((s) => s.regionIndex >= 0));
  const sigma = 0.6;
  const k = 1 / (2 * sigma * sigma);
  const reach = 1.6;
  const votes = new Float32Array(REGIONS.length);
  const peak = REGIONS.map(() => ({ v: 0, x: 0, y: 0 }));
  for (let py = 0; py < h; py++) {
    const y = (py + 0.5) * res;
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) * res;
      votes.fill(0);
      let total = 0;
      let nearD = 0.81;
      let nearI = -1;
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      for (let gy = cy - 2; gy <= cy + 2; gy++) {
        for (let gx = cx - 2; gx <= cx + 2; gx++) {
          const list = buckets.get(`${gx},${gy}`);
          if (!list) continue;
          for (const s of list) {
            const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
            if (d2 > reach * reach) continue;
            if (d2 < nearD) {
              nearD = d2;
              nearI = s._i;
            }
            const wgt = Math.exp(-d2 * k);
            votes[s.regionIndex] += wgt;
            total += wgt;
          }
        }
      }
      nearestSys[py * w + px] = nearI;
      if (total < 0.35) continue;
      let best = 0;
      for (let r = 1; r < votes.length; r++) if (votes[r] > votes[best]) best = r;
      data[py * w + px] = best;
      if (votes[best] > peak[best].v) peak[best] = { v: votes[best], x, y };
    }
  }
  return { w, h, res, data, peak, nearestSys };
}

export function rasterAt(map, x, y) {
  const px = Math.floor(x / map.res);
  const py = Math.floor(y / map.res);
  if (px < 0 || py < 0 || px >= map.w || py >= map.h) return -1;
  return map.data[py * map.w + px];
}

/* ------------------------------------------------------------------ */
/* Faction territory                                                   */
/* ------------------------------------------------------------------ */

const SYSTEM_REACH = 0.7; // how far a system with an explicit owner projects control
const HOLE_REACH = 0.45; // an explicitly unclaimed system carves a pocket out of zones

function inZone(zone, x, y, region, near) {
  if (zone.shape === "circle") return (x - zone.x) ** 2 + (y - zone.y) ** 2 <= zone.r ** 2;
  if (zone.shape === "regions") return region >= 0 && zone._regions.has(region);
  if (zone.shape === "sectors") return near >= 0 && zone._sectors.has(near);
  if (zone.shape === "polygon") {
    const pts = zone.points;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  return false;
}

/**
 * Faction owner per raster cell. Zones give broad coverage inside the mapped
 * galaxy; systems with an explicit owner then claim the space around them.
 * Returns { w, h, res, data: Int16Array of faction indices, factions: [ids] }.
 */
export function buildOwnerMap(regionMap, factions, zones, explicit, systems) {
  const { w, h, res } = regionMap;
  const factionIds = factions.map((f) => f.id);
  const index = new Map(factionIds.map((id, i) => [id, i]));
  const zs = zones
    .filter((z) => index.has(z.faction))
    .map((z) => {
      const sectors = new Set(z.sectors ?? []);
      const sectorSystems = new Set();
      if (sectors.size) systems.forEach((s, i) => sectors.has(s.sector) && sectorSystems.add(i));
      return { ...z, _idx: index.get(z.faction), _regions: new Set((z.regions ?? []).map((n) => REGION_INDEX.get(n))), _sectors: sectorSystems };
    });
  const pts = explicit.map(({ x, y, faction }) => ({ x, y, idx: faction && index.has(faction) ? index.get(faction) : -1 }));
  const buckets = bucketIndex(pts);
  const data = new Int16Array(w * h).fill(-1);
  for (let py = 0; py < h; py++) {
    const y = (py + 0.5) * res;
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const region = regionMap.data[i];
      if (region < 0) continue;
      const x = (px + 0.5) * res;
      let idx = -1;
      const near = regionMap.nearestSys[i];
      for (const z of zs) {
        // region-wide zones stop at the Unknown Regions; circles, polygons and sectors reach anywhere
        if (region === UNKNOWN_REGIONS && z.shape === "regions") continue;
        if (inZone(z, x, y, region, near)) idx = z._idx;
      }
      const s = nearest(buckets, x, y, SYSTEM_REACH);
      if (s) {
        const d = Math.hypot(s.x - x, s.y - y);
        if (s.idx >= 0) idx = s.idx;
        else if (d < HOLE_REACH) idx = -1;
      }
      data[i] = idx;
    }
  }
  return { w, h, res, data, factions: factionIds };
}

/* ------------------------------------------------------------------ */
/* Procedural systems for catalogue entries                            */
/* ------------------------------------------------------------------ */

const STAR_CLASSES = [
  { cls: "M", color: "#ffb07a", size: 0.8, w: 30 },
  { cls: "K", color: "#ffcf8f", size: 0.9, w: 25 },
  { cls: "G", color: "#fff1c4", size: 1.0, w: 25 },
  { cls: "F", color: "#f8f6ff", size: 1.1, w: 12 },
  { cls: "A", color: "#dfe8ff", size: 1.2, w: 5 },
  { cls: "B", color: "#bcd0ff", size: 1.3, w: 3 }
];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

function pick(rand, weighted) {
  const total = weighted.reduce((a, b) => a + b.w, 0);
  let r = rand() * total;
  for (const item of weighted) if ((r -= item.w) <= 0) return item;
  return weighted[weighted.length - 1];
}

/** Turns a catalogue entry into a full (generated) system the system view can draw. */
/** The GM's base settings for generated systems. */
export const GENERATOR_DEFAULTS = {
  seed: 0, // change to reroll every generated system
  planets: 4, // average planets per system
  habitable: 60, // % chance the main world can support life
  settlement: "normal", // sparse | normal | dense
  moons: 50, // % moon frequency
  binary: 12 // % chance of a binary star
};

// how settled each region is, before the GM's settlement setting
const REGION_DENSITY = {
  "Deep Core": 3,
  "Core Worlds": 4,
  Colonies: 3.5,
  "Inner Rim": 3,
  "Expansion Region": 2.5,
  "Mid Rim": 2,
  "Outer Rim": 1.5,
  "Wild Space": 0.7,
  "Unknown Regions": 0.4,
  "Hutt Space": 2
};
const HABITABLE = ["grassland", "forest", "ocean", "jungle", "desert", "swamp", "tropical", "ice"];
const HOSTILE = ["barren", "rocky", "toxic", "lava", "ice"];
const POPULATION = [
  "No one lives here, though old survey markers show someone once looked.",
  "A handful of prospectors and hermits keep a small outpost going.",
  "A young colony of a few thousand settlers is still finding its feet.",
  "Several towns and a modest capital support a settled population.",
  "Millions live here in busy cities linked by well-used trade routes.",
  "Its cities have spread across much of the surface and house billions."
];
const ECONOMY = {
  desert: ["moisture farming", "mineral mining", "salvage"],
  ocean: ["fishing", "aquaculture", "deep-sea mining"],
  forest: ["timber", "hunting", "herbal medicines"],
  jungle: ["medicinal plants", "exotic animal trading", "spice cultivation"],
  grassland: ["farming", "herding", "grain export"],
  swamp: ["bog harvesting", "rare-gas tapping", "smuggling"],
  tropical: ["tourism", "fishing", "fruit exports"],
  ice: ["ice hauling", "research outposts", "cold-storage vaults"],
  barren: ["ore mining", "refining", "military testing"],
  rocky: ["ore mining", "quarrying", "foundries"],
  toxic: ["chemical refining", "waste processing", "hazardous mining"],
  lava: ["ore smelting", "geothermal power", "rare-metal extraction"],
  ecumenopolis: ["trade", "finance", "manufacturing"],
  gas: ["tibanna gas mining", "fuel skimming", "cloud refining"]
};
const STARPORT = [
  "No starport. Ships land wherever they can.",
  "A frontier landing field with fuel and few questions asked.",
  "A small spaceport with basic repairs and a customs office.",
  "A busy spaceport with shipyards and good repair crews.",
  "A major starport with orbital docks and every service a crew could want."
];
const TYPE_WORDS = {
  grassland: "temperate", forest: "forested", ocean: "ocean", jungle: "jungle", desert: "desert", swamp: "swampy",
  tropical: "tropical", ice: "frozen", barren: "barren", rocky: "rocky", toxic: "polluted", lava: "volcanic",
  ecumenopolis: "city-covered", gas: "gas giant", crystal: "crystalline", fungal: "fungal"
};

/**
 * Generate a full system for a catalogue entry from the GM's base settings,
 * the system's region and, where known, its lore. Seeded, so the same
 * settings always give the same system.
 */
export function generateSystemDetail(sys, settings = GENERATOR_DEFAULTS, lore = null) {
  const g = { ...GENERATOR_DEFAULTS, ...settings };
  const rand = rng(hashString(`${sys.id}|${g.seed}`));
  const star = pick(rand, STAR_CLASSES);
  const stars = [{ name: sys.name, class: star.cls, color: star.color, size: star.size }];
  if (rand() * 100 < g.binary) {
    const b = pick(rand, STAR_CLASSES);
    stars[0].binary = { a: 0.2, period: 5 + rand() * 6, phase: 0 };
    stars.push({ name: `${sys.name} B`, class: b.cls, color: b.color, size: b.size * 0.8, binary: { a: 0.2, period: stars[0].binary.period, phase: 0.5 } });
  }
  const avg = Math.max(1, Math.min(9, g.planets));
  const count = Math.max(1, Math.min(9, Math.round(avg + (rand() + rand() - 1) * Math.max(1, avg * 0.6))));
  const main = Math.min(count - 1, Math.floor(rand() * Math.min(3, count)));
  const habitable = lore ? HABITABLE.includes(lore.t) || lore.t === "ecumenopolis" : rand() * 100 < g.habitable;

  // population: region baseline, the GM's setting, a little luck, and whether anyone could live there
  const shift = { sparse: -1, normal: 0, dense: 1 }[g.settlement] ?? 0;
  let pop = (REGION_DENSITY[sys.region] ?? 1.5) + shift + (rand() - 0.5) * 2 + (habitable ? 0 : -1.6) + ((sys.tier ?? 0) > 0 ? 1 : 0);
  pop = Math.max(0, Math.min(5, Math.round(pop)));

  const bodies = [];
  let a = 0.35 + rand() * 0.3;
  for (let i = 0; i < count; i++) {
    let type;
    const t = rand();
    const isMain = i === main;
    if (isMain && lore?.t) type = lore.t;
    else if (isMain) type = habitable ? choice(rand, HABITABLE) : choice(rand, HOSTILE);
    else if (a < 0.6) type = t < 0.5 ? "barren" : t < 0.8 ? "lava" : "desert";
    else if (a < 1.8) type = ["rocky", "barren", "desert", "ice", "toxic", "ocean", "jungle", "swamp"][Math.floor(t * 8)];
    else type = t < 0.6 ? "gas" : t < 0.85 ? "ice" : "barren";
    if (isMain && pop >= 5 && !lore && rand() < 0.5) type = "ecumenopolis";
    const name = isMain ? sys.name : `${sys.name} ${ROMAN[i]}`;
    const body = {
      id: `${sys.id}--${i + 1}`,
      name,
      type,
      size: type === "gas" ? 1 + rand() * 0.6 : 0.3 + rand() * 0.35,
      orbit: { a: +a.toFixed(2), period: Math.round(365 * Math.pow(a, 1.5)), phase: rand() },
      rings: type === "gas" && rand() < 0.35,
      generated: true,
      main: isMain
    };
    const moonChance = (g.moons / 100) * (type === "gas" ? 1.8 : isMain ? 0.8 : 0.4);
    if (rand() < moonChance) {
      const max = type === "gas" ? 4 : 2;
      const moons = 1 + Math.floor(rand() * max * Math.min(1.5, g.moons / 50));
      body.moons = Array.from({ length: Math.min(moons, 5) }, (_, m) => ({
        id: `${body.id}-m${m + 1}`,
        name: `${name} ${String.fromCharCode(97 + m)}`,
        type: rand() < 0.5 ? "barren" : "ice",
        size: 0.15 + rand() * 0.08,
        orbit: { a: 3 + m * 1.1, period: 8 + m * 7 + rand() * 6 },
        generated: true
      }));
    }
    if (isMain) {
      const port = Math.max(0, Math.min(4, Math.round(pop * 0.75 + (sys.tier ?? 0) * 0.6 + (rand() - 0.5))));
      const econ = choice(rand, ECONOMY[type] ?? ECONOMY.rocky);
      if (lore) {
        body.description = lore.d;
        body.features = [...(lore.f ?? [])];
        if (lore.destroyed) body.destroyed = true;
      } else {
        const where = sys.sector ? ` in the ${sys.sector} sector` : "";
        body.description = `${capWord(article(TYPE_WORDS[type] ?? type))} ${type === "gas" ? "" : "world"}${where} of the ${sys.region}. ${POPULATION[pop]}${
          pop > 0 ? ` Most of its income comes from ${econ}.` : ""
        }`.replace("  ", " ");
        body.features = [`Starport: ${STARPORT[port]}`];
        if (pop > 0) body.features.push(`Local trade: ${econ}`);
      }
      body.population = pop;
      body.trade = econ;
      body.starport = "EDCBA"[port];
    }
    bodies.push(body);
    a *= 1.5 + rand() * 0.6;
  }
  const detail = { ...sys, stars, bodies, belts: rand() < 0.25 ? [{ name: "Asteroid belt", inner: a * 0.55, outer: a * 0.66 }] : [], generated: true };
  if (lore) {
    detail.summary = lore.d;
    detail.history = lore.h;
    detail.lore = true;
  }
  return detail;
}

function choice(rand, list) {
  return list[Math.floor(rand() * list.length)];
}
function article(word) {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}
function capWord(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* ================= hyperlane routing ================= */

/**
 * Turn a lane's waypoints into a route that actually runs through systems.
 * Grid-point waypoints snap to a system nearby, and systems lying almost on a
 * straight leg are threaded onto it, so the drawn lane passes through the
 * dots it crosses instead of missing them by a hair.
 */
export function routeLane(points, systemById, allSystems, buckets = null) {
  const index = buckets ?? bucketIndex(allSystems);
  const way = [];
  for (const p of points) {
    if (Array.isArray(p)) {
      const snap = nearest(index, p[0], p[1], 0.35);
      way.push(snap ?? { x: p[0], y: p[1] });
    } else {
      const s = systemById.get(p);
      if (s) way.push(s);
    }
  }
  untangle(way);
  const route = [];
  const used = new Set();
  for (let i = 0; i < way.length; i++) {
    const a = way[i];
    if (!route.length || route[route.length - 1] !== a) route.push(a);
    if (a.id) used.add(a.id);
    const b = way[i + 1];
    if (!b) break;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const len = Math.sqrt(len2);
    if (len < 0.05) continue;
    const tol = 0.06;
    const between = [];
    const x0 = Math.floor(Math.min(a.x, b.x) - 1);
    const x1 = Math.floor(Math.max(a.x, b.x) + 1);
    const y0 = Math.floor(Math.min(a.y, b.y) - 1);
    const y1 = Math.floor(Math.max(a.y, b.y) + 1);
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        for (const s of index.get(`${gx},${gy}`) ?? []) {
          if (s === a || s === b || used.has(s.id)) continue;
          const t = ((s.x - a.x) * dx + (s.y - a.y) * dy) / len2;
          if (t <= 0.04 || t >= 0.96) continue;
          const off = Math.abs((s.x - a.x) * dy - (s.y - a.y) * dx) / len;
          if (off < tol) between.push({ s, t });
        }
      }
    }
    between.sort((p, q) => p.t - q.t);
    let lastT = 0;
    for (const { s, t } of between) {
      if ((t - lastT) * len < 0.25) continue; // keep the line from jittering through clumps
      route.push(s);
      used.add(s.id);
      lastT = t;
    }
  }
  return route;
}

/**
 * Lane waypoints come from lore, but catalogue positions are only accurate to
 * a grid square, so listed stops can make a route double back on itself.
 * Reorder the inner stops (2-opt, endpoints fixed) so the route runs straight.
 */
function untangle(way) {
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  let improved = true;
  for (let pass = 0; improved && pass < 20; pass++) {
    improved = false;
    for (let i = 0; i < way.length - 3; i++) {
      for (let j = i + 2; j < way.length - 1; j++) {
        const before = d(way[i], way[i + 1]) + d(way[j], way[j + 1]);
        const after = d(way[i], way[j]) + d(way[i + 1], way[j + 1]);
        if (after < before - 1e-6) {
          way.splice(i + 1, j - i, ...way.slice(i + 1, j + 1).reverse());
          improved = true;
        }
      }
    }
    // an open route may also start or end at a different stop
    const n = way.length;
    for (let j = 1; j < n - 1; j++) {
      if (d(way[0], way[j + 1]) < d(way[j], way[j + 1]) - 1e-6) {
        way.splice(0, j + 1, ...way.slice(0, j + 1).reverse());
        improved = true;
      }
      if (d(way[j - 1], way[n - 1]) < d(way[j - 1], way[j]) - 1e-6) {
        way.splice(j, n - j, ...way.slice(j).reverse());
        improved = true;
      }
    }
  }
  return way;
}

/**
 * Smooth screen-space path through every point (centripetal Catmull-Rom),
 * which never overshoots into loops the way midpoint curves can.
 */
export function traceSpline(ctx, pts) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
    return;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const d1 = Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) || 1e-4;
    const d2 = Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1])) || 1e-4;
    const d3 = Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1])) || 1e-4;
    const c1 = (k) => (d1 * d1 * p2[k] - d2 * d2 * p0[k] + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1[k]) / (3 * d1 * (d1 + d2));
    const c2 = (k) => (d3 * d3 * p1[k] - d2 * d2 * p3[k] + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2[k]) / (3 * d3 * (d3 + d2));
    const first = p0 === p1;
    const last = p3 === p2;
    const ax = first ? p1[0] + (p2[0] - p1[0]) / 3 : c1(0);
    const ay = first ? p1[1] + (p2[1] - p1[1]) / 3 : c1(1);
    const bx = last ? p2[0] - (p2[0] - p1[0]) / 3 : c2(0);
    const by = last ? p2[1] - (p2[1] - p1[1]) / 3 : c2(1);
    ctx.bezierCurveTo(ax, ay, bx, by, p2[0], p2[1]);
  }
}

/**
 * Local routes: a sparse, deterministic network linking each system to its
 * natural neighbours (a relative neighbourhood graph capped at 1.1 squares),
 * standing in for the countless unnamed lanes shown at close zoom.
 */
export function buildLocalRoutes(systems, maxLen = 1.1) {
  const index = bucketIndex(systems);
  const K = 7;
  const near = new Map();
  for (const s of systems) {
    const list = [];
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    for (let gy = cy - 2; gy <= cy + 2; gy++) {
      for (let gx = cx - 2; gx <= cx + 2; gx++) {
        for (const o of index.get(`${gx},${gy}`) ?? []) {
          if (o === s) continue;
          const d = Math.hypot(o.x - s.x, o.y - s.y);
          if (d <= maxLen) list.push([o, d]);
        }
      }
    }
    list.sort((p, q) => p[1] - q[1]);
    near.set(s, list.slice(0, K));
  }
  const edges = [];
  const seen = new Set();
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  for (const s of systems) {
    for (const [o, d] of near.get(s)) {
      const key = s.id < o.id ? `${s.id}|${o.id}` : `${o.id}|${s.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let blocked = false;
      for (const [c] of [...near.get(s), ...near.get(o)]) {
        if (c === s || c === o) continue;
        if (Math.max(dist(s, c), dist(o, c)) < d) {
          blocked = true;
          break;
        }
      }
      if (!blocked) edges.push([s, o]);
    }
  }
  return edges;
}
