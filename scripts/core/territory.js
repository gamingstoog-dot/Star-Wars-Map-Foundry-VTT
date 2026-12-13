import { GALAXY, inUnknownRegions } from "./data-store.js";

const RES = 0.05; // world units per territory pixel
const SYSTEM_REACH = 1.5; // how far a held system projects control
const HOLE_REACH = 0.55; // unclaimed systems carve a pocket out of zones

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function inZone(zone, x, y) {
  if (zone.shape === "circle") return (x - zone.x) ** 2 + (y - zone.y) ** 2 <= zone.r ** 2;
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
 * Rasterises faction control into a small offscreen canvas in world space.
 * Zones give broad coverage; each held system then claims the space nearest
 * to it, so territory follows the systems the GM paints.
 */
export function buildTerritory(store) {
  const w = Math.ceil(GALAXY.width / RES);
  const h = Math.ceil(GALAXY.height / RES);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);

  const factionIndex = new Map();
  const colors = [];
  for (const f of store.factions) {
    factionIndex.set(f.id, colors.length);
    colors.push(hexToRgb(f.color));
  }
  const zones = store.zones().filter((z) => factionIndex.has(z.faction));
  const systems = store.systems.map((s) => {
    const f = store.controlOf(s.id);
    return { x: s.x, y: s.y, idx: f && factionIndex.has(f) ? factionIndex.get(f) : -1 };
  });

  const owner = new Int16Array(w * h).fill(-1);
  const { center, radius } = GALAXY;
  for (let py = 0; py < h; py++) {
    const y = (py + 0.5) * RES;
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) * RES;
      const dc = Math.hypot(x - center.x, (y - center.y) * 1.04);
      if (dc > radius) continue;
      let idx = -1;
      if (!inUnknownRegions(x, y)) {
        for (const z of zones) if (inZone(z, x, y)) idx = factionIndex.get(z.faction);
      }
      // nearest system
      let best = Infinity;
      let bestIdx = -1;
      for (const s of systems) {
        const d = (x - s.x) ** 2 + (y - s.y) ** 2;
        if (d < best) {
          best = d;
          bestIdx = s.idx;
        }
      }
      const dist = Math.sqrt(best);
      if (bestIdx >= 0 && dist < SYSTEM_REACH) idx = bestIdx;
      else if (bestIdx < 0 && dist < HOLE_REACH) idx = -1;
      owner[py * w + px] = idx;
    }
  }

  // colour + border pass
  const raw = new Uint8ClampedArray(w * h * 4);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const o = owner[i];
      if (o < 0) continue;
      let edge = false;
      for (let dy = -1; dy <= 1 && !edge; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || owner[ny * w + nx] !== o) {
            edge = true;
            break;
          }
        }
      }
      const [r, g, b] = colors[o];
      raw[i * 4] = r;
      raw[i * 4 + 1] = g;
      raw[i * 4 + 2] = b;
      raw[i * 4 + 3] = edge ? 190 : 46;
    }
  }
  // soften with a small box blur so borders read as smooth lines when scaled up
  const data = img.data;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = py + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          if (nx < 0 || nx >= w) continue;
          const j = (ny * w + nx) * 4;
          const al = raw[j + 3];
          r += raw[j] * al;
          g += raw[j + 1] * al;
          b += raw[j + 2] * al;
          a += al;
          n++;
        }
      }
      const i = (py * w + px) * 4;
      if (a > 0) {
        data[i] = r / a;
        data[i + 1] = g / a;
        data[i + 2] = b / a;
        data[i + 3] = a / n;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas, res: RES };
}
