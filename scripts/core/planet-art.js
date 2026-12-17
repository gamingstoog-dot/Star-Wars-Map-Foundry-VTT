import { rng, hashString } from "./galaxy-model.js";

/** Colour palettes per world type: [base, secondary, accent]. */
export const PLANET_TYPES = {
  desert: ["#d9b26f", "#b5844a", "#f1d9a0"],
  ice: ["#dbe9f5", "#a9c4dc", "#ffffff"],
  ocean: ["#2a6fb3", "#1d4d86", "#7fc3e8"],
  forest: ["#3f7a3a", "#2b5a2c", "#8fbf6a"],
  jungle: ["#2f7d45", "#1c5530", "#79b85c"],
  swamp: ["#4c5d38", "#2f3b26", "#7c8a55"],
  lava: ["#3a1d17", "#ff5a1f", "#ffb347"],
  ecumenopolis: ["#5a5f6e", "#3b3f4b", "#ffd88a"],
  gas: ["#d39b62", "#a8704a", "#f3d6a8"],
  barren: ["#8a8580", "#625e5a", "#b5afa8"],
  grassland: ["#6f9a4b", "#4c7a3a", "#3d78b5"],
  rocky: ["#9a7d66", "#6d584a", "#c4a98e"],
  crystal: ["#a8d8f0", "#6fa8d8", "#f4fbff"],
  fungal: ["#8b4f8f", "#d0603d", "#5fb0c8"],
  tropical: ["#2f9fb0", "#e6d39a", "#3d8a4a"],
  toxic: ["#8f8a3a", "#5d6a2a", "#c7c26a"],
  station: ["#3a3840", "#ff8a3a", "#ffd9a0"]
};

const cache = new Map();

/** Builds (and caches) an unlit planet sprite at a fixed resolution. */
export function planetSprite(body) {
  const key = `${body.id}:${body.type}`;
  if (cache.has(key)) return cache.get(key);
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const [base, second, accent] = PLANET_TYPES[body.type] ?? PLANET_TYPES.barren;
  const rand = rng(hashString(body.id));
  const r = size / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  if (body.type === "station") {
    // an artificial body: plated hull, radial spars and a glowing core
    ctx.fillStyle = "#24232a";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = second;
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.lineWidth = i % 3 ? 2 : 5;
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.lineTo(r + Math.cos(a) * r, r + Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = base;
    for (let i = 0; i < 160; i++) ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 9, 2 + rand() * 5);
    ctx.globalAlpha = 1;
    const core = ctx.createRadialGradient(r, r, 0, r, r, r * 0.45);
    core.addColorStop(0, accent);
    core.addColorStop(0.5, second);
    core.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);
  } else if (body.type === "gas") {
    const hueShift = rand();
    for (let y = 0; y < size; y += 4 + rand() * 8) {
      ctx.fillStyle = rand() < 0.5 ? second : accent;
      ctx.globalAlpha = 0.35 + rand() * 0.4;
      ctx.fillRect(0, y, size, 3 + rand() * 7);
    }
    if (hueShift > 0.4) {
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = second;
      ctx.beginPath();
      ctx.ellipse(size * (0.3 + rand() * 0.4), size * (0.4 + rand() * 0.3), 10, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (body.type === "ecumenopolis") {
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() < 0.7 ? second : accent;
      ctx.globalAlpha = 0.4 + rand() * 0.6;
      ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 1 + rand() * 3);
    }
  } else if (body.type === "lava") {
    ctx.strokeStyle = second;
    ctx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      ctx.globalAlpha = 0.6 + rand() * 0.4;
      ctx.beginPath();
      let x = rand() * size;
      let y = rand() * size;
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rand() - 0.5) * 30;
        y += (rand() - 0.5) * 30;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    // continents / patches
    const patches = body.type === "ocean" ? 8 : 26;
    for (let i = 0; i < patches; i++) {
      const pc = body.type === "ocean" ? accent : rand() < 0.6 ? second : accent;
      ctx.fillStyle = pc;
      ctx.globalAlpha = 0.35 + rand() * 0.45;
      ctx.beginPath();
      const px = rand() * size;
      const py = rand() * size;
      const pr = 6 + rand() * (body.type === "ocean" ? 10 : 22);
      ctx.ellipse(px, py, pr, pr * (0.5 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    if (["ice", "grassland", "forest", "ocean", "tropical"].includes(body.type)) {
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = "#f4f8ff";
      ctx.fillRect(0, 0, size, 9);
      ctx.fillRect(0, size - 9, size, 9);
    }
  }
  // clouds for habitable worlds
  if (["ocean", "grassland", "forest", "jungle", "swamp", "tropical", "toxic"].includes(body.type)) {
    ctx.fillStyle = body.type === "toxic" ? "#d8d48a" : "#ffffff";
    for (let i = 0; i < 14; i++) {
      ctx.globalAlpha = 0.12 + rand() * 0.25;
      ctx.beginPath();
      ctx.ellipse(rand() * size, rand() * size, 10 + rand() * 20, 3 + rand() * 4, rand() * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  cache.set(key, c);
  return c;
}

/** Draws a lit planet. `lightAngle` points from the planet toward its star. */
export function drawPlanet(ctx, body, x, y, radius, lightAngle) {
  const sprite = planetSprite(body);
  ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  // night side
  const lx = Math.cos(lightAngle);
  const ly = Math.sin(lightAngle);
  const g = ctx.createLinearGradient(x + lx * radius, y + ly * radius, x - lx * radius, y - ly * radius);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.45, "rgba(0,0,0,0.05)");
  g.addColorStop(0.7, "rgba(2,4,12,0.72)");
  g.addColorStop(1, "rgba(2,4,12,0.9)");
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  // atmosphere rim
  if (!["barren", "rocky", "lava", "crystal"].includes(body.type)) {
    ctx.beginPath();
    ctx.arc(x, y, radius + 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(160,200,255,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (body.type === "lava") {
    const lg = ctx.createRadialGradient(x, y, radius * 0.8, x, y, radius * 1.6);
    lg.addColorStop(0, "rgba(255,90,30,0.35)");
    lg.addColorStop(1, "rgba(255,90,30,0)");
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Debris for a destroyed world. */
export function drawDebris(ctx, body, x, y, radius, time) {
  const rand = rng(hashString(body.id) ^ 0x5bd1e995);
  ctx.save();
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2 + time * 0.00004 * (rand() + 0.3);
    const d = rand() * radius * 2.2;
    const s = 0.8 + rand() * 2.4;
    ctx.fillStyle = rand() < 0.15 ? "#ff9a5a" : "#8d8a86";
    ctx.globalAlpha = 0.5 + rand() * 0.5;
    ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, s, s);
  }
  ctx.restore();
}

/** The party marker: a gold chevron pin with a soft pulse, drawn above a point. */
export function drawPartyMarker(ctx, x, y, r, time, label = "PARTY") {
  const pulse = (Math.sin(time / 350) + 1) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r + 4 + pulse * 5, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(255,200,90,${0.35 + 0.4 * (1 - pulse)})`;
  ctx.lineWidth = 2;
  ctx.stroke();
  const top = y - r - 8;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x - 6, top - 9);
  ctx.lineTo(x + 6, top - 9);
  ctx.closePath();
  ctx.fillStyle = "#ffc85a";
  ctx.strokeStyle = "rgba(0,0,0,0.8)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fill();
  ctx.font = "800 10px var(--swgm-font, sans-serif)";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.lineWidth = 3;
  ctx.strokeText(label, x, top - 11);
  ctx.fillText(label, x, top - 11);
  ctx.restore();
}
