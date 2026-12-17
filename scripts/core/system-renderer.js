import { rng } from "./galaxy-model.js";
import { drawPlanet, drawDebris, drawPartyMarker } from "./planet-art.js";

const TAU = Math.PI * 2;

export class SystemRenderer {
  constructor(store, system) {
    this.store = store;
    this.system = system;
    this.days = 0;
    this.speed = 6; // standard days per real second
    this.paused = false;
    this.zoom = 1;
    this.offset = { x: 0, y: 0 };
    this.hover = null;
    this.selected = null;
    this.intro = 0;
    this._positions = [];
    this.maxA = Math.max(
      0.5,
      ...system.bodies.map((b) => b.orbit?.a ?? 1),
      ...system.belts.map((b) => b.outer ?? 1)
    );
    const rand = rng(system.id.length * 7919 + system.name.charCodeAt(0));
    this.bgStars = Array.from({ length: 260 }, () => ({ x: rand(), y: rand(), b: 0.2 + rand() * 0.8, s: rand() < 0.1 ? 1.8 : 1 }));
    this.belts = system.belts.map((belt) =>
      Array.from({ length: 360 }, () => ({
        a: belt.inner + rand() * (belt.outer - belt.inner),
        t: rand() * TAU,
        s: 0.6 + rand() * 1.4,
        c: rand() < 0.3 ? "#b9a894" : "#8e8a84"
      }))
    );
  }

  /* ---------- layout ---------- */

  _metrics(w, h) {
    const m = Math.min(w, h);
    const R = m * 0.44 * this.zoom;
    const starR = (m / 30) * Math.sqrt(this.zoom);
    return { m, R, starR, cx: w / 2 + this.offset.x, cy: h / 2 + this.offset.y };
  }

  orbitRadius(a, R, starR) {
    return starR * 1.8 + (R - starR * 1.8) * Math.sqrt(a / this.maxA);
  }

  zoomAt(factor, sx, sy, w, h) {
    const before = this.zoom;
    this.zoom = Math.min(12, Math.max(0.55, this.zoom * factor));
    const k = this.zoom / before;
    const cx = w / 2 + this.offset.x;
    const cy = h / 2 + this.offset.y;
    this.offset.x += (sx - cx) * (1 - k);
    this.offset.y += (sy - cy) * (1 - k);
    return this.zoom;
  }

  pan(dx, dy) {
    this.offset.x += dx;
    this.offset.y += dy;
  }

  resetView() {
    this.zoom = 1;
    this.offset = { x: 0, y: 0 };
  }

  update(dt) {
    if (!this.paused) this.days += (dt / 1000) * this.speed;
    if (this.intro < 1) this.intro = Math.min(1, this.intro + dt / 650);
  }

  /* ---------- drawing ---------- */

  draw(ctx, w, h, time) {
    const ease = 1 - Math.pow(1 - this.intro, 3);
    ctx.save();
    ctx.fillStyle = "#02030a";
    ctx.fillRect(0, 0, w, h);
    for (const s of this.bgStars) {
      ctx.globalAlpha = s.b * (0.6 + 0.4 * Math.sin(time / 900 + s.x * 40));
      ctx.fillStyle = "#dfe8ff";
      ctx.fillRect(s.x * w, s.y * h, s.s, s.s);
    }
    ctx.globalAlpha = ease;

    const { R, starR, cx, cy } = this._metrics(w, h);
    const zoomIn = 0.35 + 0.65 * ease;
    ctx.translate(cx, cy);
    ctx.scale(zoomIn, zoomIn);
    ctx.translate(-cx, -cy);

    this._positions = [];
    const faction = this.store.faction(this.store.controlOf(this.system.id));

    // orbits
    ctx.lineWidth = 1;
    for (const b of this.system.bodies) {
      const o = b.orbit ?? { a: 1 };
      const r = this.orbitRadius(o.a, R, starR);
      const e = o.e ?? 0;
      ctx.beginPath();
      ctx.ellipse(cx - r * e, cy, r, r * Math.sqrt(1 - e * e), 0, 0, TAU);
      const sel = this.selected === b.id || this.hover === b.id;
      ctx.strokeStyle = sel ? "rgba(255,225,150,0.7)" : "rgba(130,180,255,0.22)";
      ctx.setLineDash(sel ? [] : [3, 5]);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // asteroid belts
    this.system.belts.forEach((belt, i) => {
      for (const p of this.belts[i]) {
        const period = 365 * Math.pow(p.a, 1.5);
        const ang = p.t + (this.days / period) * TAU;
        const r = this.orbitRadius(p.a, R, starR);
        ctx.fillStyle = p.c;
        ctx.globalAlpha = 0.7 * ease;
        ctx.fillRect(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, p.s, p.s);
      }
    });
    ctx.globalAlpha = ease;

    // stars
    const starPositions = this.system.stars.map((st) => {
      if (st.binary) {
        const ang = ((this.days / st.binary.period + (st.binary.phase ?? 0)) % 1) * TAU;
        const d = starR * 1.1;
        return { st, x: cx + Math.cos(ang) * d, y: cy + Math.sin(ang) * d };
      }
      return { st, x: cx, y: cy };
    });
    for (const { st, x, y } of starPositions) {
      const sr = starR * (st.size ?? 1);
      const g = ctx.createRadialGradient(x, y, 0, x, y, sr * 4);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.18, st.color ?? "#fff2c0");
      g.addColorStop(0.35, (st.color ?? "#fff2c0") + "66");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, sr * 4, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, sr * 0.75, 0, TAU);
      ctx.fillStyle = "#fffdf4";
      ctx.fill();
    }
    if (faction) {
      ctx.beginPath();
      ctx.arc(cx, cy, starR * 2.6, 0, TAU);
      ctx.strokeStyle = faction.color + "aa";
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // planets and moons
    const pxSize = Math.max(5, Math.min(w, h) / 38) * Math.sqrt(this.zoom);
    for (const b of this.system.bodies) {
      const o = b.orbit ?? { a: 1, period: 365 };
      const r = this.orbitRadius(o.a, R, starR);
      const e = o.e ?? 0;
      const ang = ((this.days / (o.period ?? 365) + (o.phase ?? 0)) % 1) * TAU;
      const x = cx - r * e + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r * Math.sqrt(1 - e * e);
      const pr = pxSize * (b.size ?? 0.6);
      const light = Math.atan2(cy - y, cx - x);
      const info = this.store.planetInfo(b.id);

      // moon orbits
      for (const m of b.moons ?? []) {
        const mr = pr * (m.orbit?.a ?? 3) * 0.75 + pr * 0.6;
        ctx.beginPath();
        ctx.arc(x, y, mr, 0, TAU);
        ctx.strokeStyle = "rgba(130,180,255,0.14)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      if (b.rings && !info.destroyed) this._ring(ctx, x, y, pr, true);
      if (info.destroyed) drawDebris(ctx, b, x, y, pr, time);
      else {
        if (info.condition === "abandoned") ctx.globalAlpha = 0.55;
        drawPlanet(ctx, b, x, y, pr, light);
        ctx.globalAlpha = 1;
      }
      if (b.rings && !info.destroyed) this._ring(ctx, x, y, pr, false);
      if (info.condition) this._condition(ctx, info.condition, x, y, pr, time, info.faction?.color);
      this._positions.push({ id: b.id, x, y, r: Math.max(pr, 8), body: b });

      for (const m of b.moons ?? []) {
        const mr = pr * (m.orbit?.a ?? 3) * 0.75 + pr * 0.6;
        const mang = ((this.days / (m.orbit?.period ?? 20) + (m.orbit?.phase ?? 0)) % 1) * TAU;
        const mx = x + Math.cos(mang) * mr;
        const my = y + Math.sin(mang) * mr;
        const msize = Math.max(2.5, pxSize * (m.size ?? 0.2));
        const minfo = this.store.planetInfo(m.id);
        if (minfo?.destroyed) drawDebris(ctx, m, mx, my, msize, time);
        else drawPlanet(ctx, m, mx, my, msize, Math.atan2(cy - my, cx - mx));
        if (minfo?.condition) this._condition(ctx, minfo.condition, mx, my, Math.max(msize, 4), time, minfo.faction?.color);
        this._positions.push({ id: m.id, x: mx, y: my, r: Math.max(msize, 7), body: m, moon: true });
        if (this.selected === m.id || this.hover === m.id) this._highlight(ctx, mx, my, msize, time);
        if ((this.zoom > 1.6 || this.selected === m.id || this.hover === m.id) && m.name) {
          this._label(ctx, m.name, mx, my + msize + 3, 10, "#b9c8e6");
        }
      }

      if (this.selected === b.id || this.hover === b.id) this._highlight(ctx, x, y, pr, time);
      this._label(ctx, b.name, x, y + pr + 5, 12, this.hover === b.id ? "#ffe9a8" : "#e6ecff");
    }
    const party = this.store.party;
    if (party?.systemId === this.system.id) {
      const at = party.bodyId && this._positions.find((p) => p.id === party.bodyId);
      if (at) drawPartyMarker(ctx, at.x, at.y, at.r, time);
      else drawPartyMarker(ctx, cx, cy, starR, time);
    }
    ctx.restore();
  }

  /** Overlays for a world's condition: blockade ships, siege fire, quarantine ring, occupation banner. */
  _condition(ctx, cond, x, y, pr, time, factionColor) {
    ctx.save();
    if (cond === "blockaded") {
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + time / 6000;
        const r = pr + 9;
        ctx.save();
        ctx.translate(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.rotate(a + Math.PI / 2);
        ctx.fillStyle = "#ffb15e";
        ctx.beginPath();
        ctx.moveTo(0, -3);
        ctx.lineTo(2.2, 2.5);
        ctx.lineTo(-2.2, 2.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (cond === "siege") {
      const pulse = (Math.sin(time / 220) + 1) / 2;
      ctx.beginPath();
      ctx.arc(x, y, pr + 4 + pulse * 3, 0, TAU);
      ctx.strokeStyle = `rgba(255,70,70,${0.5 + pulse * 0.4})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const k = ((time / 700 + i / 4) % 1);
        const a = i * 1.7 + Math.floor(time / 700 + i / 4) * 2.3;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = "#ffcf7a";
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * pr * 0.6, y + Math.sin(a) * pr * 0.6, 1 + k * 3, 0, TAU);
        ctx.fill();
      }
    } else if (cond === "quarantined") {
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -time / 120;
      ctx.beginPath();
      ctx.arc(x, y, pr + 6, 0, TAU);
      ctx.strokeStyle = "rgba(232,216,74,0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (cond === "occupied") {
      ctx.beginPath();
      ctx.arc(x, y, pr + 5, 0, TAU);
      ctx.strokeStyle = (factionColor ?? "#c58cff") + "dd";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  _ring(ctx, x, y, pr, back) {
    ctx.save();
    ctx.beginPath();
    if (back) ctx.ellipse(x, y, pr * 2, pr * 0.55, -0.35, Math.PI, TAU);
    else ctx.ellipse(x, y, pr * 2, pr * 0.55, -0.35, 0, Math.PI);
    ctx.strokeStyle = "rgba(230,210,170,0.55)";
    ctx.lineWidth = Math.max(1.5, pr * 0.25);
    ctx.stroke();
    ctx.restore();
  }

  _highlight(ctx, x, y, r, time) {
    const pulse = (Math.sin(time / 280) + 1) / 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 5 + pulse * 2, 0, TAU);
    ctx.strokeStyle = "rgba(255,225,140,0.85)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  _label(ctx, text, x, y, size, color) {
    ctx.font = `600 ${size}px var(--swgm-font, sans-serif)`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  hitTest(sx, sy) {
    // moons are drawn last, so test them first
    let best = null;
    let bestD = Infinity;
    for (const p of this._positions) {
      const d = Math.hypot(p.x - sx, p.y - sy);
      const limit = p.r + 4;
      if (d < limit && d - (p.moon ? 3 : 0) < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }
}
