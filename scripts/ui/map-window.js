import { GalaxyRenderer } from "../core/galaxy-renderer.js";
import { SystemRenderer } from "../core/system-renderer.js";
import { REGIONS, UNKNOWN_REGIONS, GENERATOR_DEFAULTS } from "../core/galaxy-model.js";
import { formatDate, splitDate, joinDate, DAYS_PER_WEEK, DAYS_PER_MONTH, DAYS_PER_YEAR } from "../core/calendar.js";

/** World conditions the GM can set as the campaign unfolds. */
export const CONDITIONS = {
  normal: { label: "Normal", color: "#7d8aa8" },
  occupied: { label: "Occupied", color: "#c58cff" },
  blockaded: { label: "Blockaded", color: "#ff9f43" },
  siege: { label: "Under siege", color: "#ff4d4d" },
  quarantined: { label: "Quarantined", color: "#e8d84a" },
  abandoned: { label: "Abandoned", color: "#8a8a8a" },
  destroyed: { label: "Destroyed", color: "#b0b0b0" }
};

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const TYPE_LABELS = {
  ecumenopolis: "City world",
  gas: "Gas giant",
  grassland: "Temperate",
  tropical: "Tropical",
  fungal: "Fungal jungle",
  toxic: "Polluted",
  station: "Space station"
};
const WIKI = "https://starwars.fandom.com/wiki/";
const wikiArticle = (title) => WIKI + encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/");
const wikiSearch = (q) => `${WIKI}Special:Search?query=${encodeURIComponent(q)}`;
const wikiLink = (href, label) =>
  `<a class="swgm-wiki" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="Open on Wookieepedia, the Star Wars fan wiki">${esc(label)} ↗</a>`;

/** Wookieepedia link for a system: its article if it has known lore, otherwise a search. */
const systemWiki = (sys) =>
  sys.detailed || sys.lore ? wikiLink(wikiArticle(sys.wiki ?? `${sys.name} system`), "Wookieepedia") : wikiLink(wikiSearch(sys.name), "Search Wookieepedia");

/** Wookieepedia link for a planet: authored worlds and lore main worlds get their article. */
const bodyWiki = (body, sys) => {
  if (body.wiki) return wikiLink(wikiArticle(body.wiki), "Wookieepedia");
  const named = !/( [IVX]+| moon| [a-z])$/.test(body.name);
  if (sys.detailed && body.description && named) return wikiLink(wikiArticle(body.name), "Wookieepedia");
  if (sys.lore && body.main) return wikiLink(wikiArticle(body.name), "Wookieepedia");
  return "";
};

/** Feature lines may be "Name: note"; show the name in bold. */
const featureItem = (x) => {
  const i = x.indexOf(": ");
  return i > 0 ? `<li><b>${esc(x.slice(0, i))}</b>: ${esc(x.slice(i + 2))}</li>` : `<li>${esc(x)}</li>`;
};
const typeLabel = (t) => TYPE_LABELS[t] ?? (t ? t[0].toUpperCase() + t.slice(1) : "World");

const FACTION_TYPES = {
  government: "Government",
  military: "Military power",
  corporate: "Corporate",
  criminal: "Criminal syndicate",
  insurgent: "Insurgency",
  religious: "Religious order",
  hive: "Hive civilisation",
  independent: "Independent"
};
const ERAS = {
  "old-republic": "Old Republic",
  "clone-wars": "Clone Wars",
  imperial: "Imperial era",
  "new-republic": "New Republic",
  "first-order": "First Order era"
};

const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The map window. Works as a floating window (Foundry) or filling a container
 * (preview page). All Foundry-specific behaviour is injected through options.
 */
export class GalaxyMapWindow {
  constructor(store, options = {}) {
    this.store = store;
    this.options = { embedded: false, title: "Galaxy Map", onShare: null, onClose: null, notify: null, confirm: null, exportText: null, ...options };
    this.mode = "galaxy";
    this.galaxy = new GalaxyRenderer(store);
    this.system = null;
    this.tween = null;
    this.paint = { active: false, faction: null };
    this.tab = "factions";
    this.selectedBody = null;
    this.editing = false;
    this._unsub = store.onChange(() => this._onStoreChange());
  }

  /* ================= lifecycle ================= */

  open(container = document.body) {
    if (this.el) return this;
    const el = document.createElement("div");
    el.className = `swgm-window${this.options.embedded ? " swgm-embedded" : ""}`;
    el.innerHTML = this._template();
    container.appendChild(el);
    this.el = el;
    this.canvas = el.querySelector(".swgm-canvas");
    this.ctx = this.canvas.getContext("2d");
    this.stage = el.querySelector(".swgm-stage");
    this.tooltip = el.querySelector(".swgm-tooltip");
    this._bind();
    this._resize(true);
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.stage);
    this._renderSidebar();
    this._renderHud();
    this._last = performance.now();
    const loop = (t) => {
      if (!this.el) return;
      this._frame(t);
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
    return this;
  }

  close() {
    if (!this.el) return;
    cancelAnimationFrame(this._raf);
    this._ro?.disconnect();
    this._unsub?.();
    this.el.remove();
    this.el = null;
    this.options.onClose?.();
  }

  get isOpen() {
    return !!this.el;
  }

  bringToFront() {
    if (!this.el || this.options.embedded) return;
    const zs = [...document.querySelectorAll(".app, .application, .swgm-window")].map((e) => Number(getComputedStyle(e).zIndex) || 0);
    this.el.style.zIndex = String(Math.max(100, ...zs) + 1);
  }

  _template() {
    const gm = this.store.isGM;
    return `
      <header class="swgm-titlebar">
        <span class="swgm-title"><i class="swgm-logo"></i>${esc(this.options.title)}</span>
        <span class="swgm-title-actions">
          ${gm && this.options.onShare ? `<button type="button" class="swgm-btn swgm-share" title="Open this view on every player's screen">Show to players</button>` : ""}
          ${this.options.embedded ? "" : `<button type="button" class="swgm-icon-btn swgm-max" title="Maximise">▢</button><button type="button" class="swgm-icon-btn swgm-close" title="Close">✕</button>`}
        </span>
      </header>
      <div class="swgm-body">
        <div class="swgm-stage">
          <canvas class="swgm-canvas"></canvas>
          <div class="swgm-tooltip" hidden></div>
          <nav class="swgm-crumbs"></nav>
          <div class="swgm-zoom">
            <button type="button" class="swgm-icon-btn" data-zoom="in" title="Zoom in">+</button>
            <button type="button" class="swgm-icon-btn" data-zoom="out" title="Zoom out">−</button>
            <button type="button" class="swgm-icon-btn" data-zoom="home" title="Reset view">⌂</button>
            <button type="button" class="swgm-icon-btn swgm-goto-party" title="Go to the party" hidden>⚑</button>
          </div>
          <div class="swgm-time" hidden>
            <button type="button" class="swgm-icon-btn swgm-play" title="Pause / play">❚❚</button>
            <input type="range" class="swgm-speed" min="0" max="100" value="30" title="Orbital speed">
            <span class="swgm-clock"></span>
            <button type="button" class="swgm-icon-btn swgm-now" title="Back to the campaign date">⟲</button>
          </div>
          <div class="swgm-paint-banner" hidden></div>
        </div>
        <aside class="swgm-sidebar">
          <div class="swgm-search">
            <input type="search" placeholder="Search systems and planets…" aria-label="Search">
            <ul class="swgm-search-results" hidden></ul>
          </div>
          <div class="swgm-tabs" role="tablist">
            <button type="button" data-tab="factions" role="tab">Factions</button>
            <button type="button" data-tab="details" role="tab">Details</button>
          </div>
          <div class="swgm-panel"></div>
        </aside>
      </div>
      ${this.options.embedded ? "" : `<div class="swgm-resize" title="Resize"></div>`}`;
  }

  /* ================= events ================= */

  _bind() {
    const el = this.el;
    el.addEventListener("pointerdown", () => this.bringToFront());
    el.querySelector(".swgm-close")?.addEventListener("click", () => this.close());
    el.querySelector(".swgm-max")?.addEventListener("click", () => el.classList.toggle("swgm-maximised"));
    el.querySelector(".swgm-share")?.addEventListener("click", () => this.options.onShare?.(this.viewState()));
    el.querySelector(".swgm-goto-party")?.addEventListener("click", () => this.gotoParty());
    if (!this.options.embedded) {
      this._makeDraggable(el.querySelector(".swgm-titlebar"));
      this._makeResizable(el.querySelector(".swgm-resize"));
    }

    el.querySelectorAll("[data-zoom]").forEach((b) =>
      b.addEventListener("click", () => {
        const { w, h } = this._size();
        const z = b.dataset.zoom;
        if (this.mode === "galaxy") {
          if (z === "home") this._tweenGalaxy(this.galaxy.homeScale, 12.5, 10.5);
          else this._tweenGalaxyZoom(z === "in" ? 1.8 : 1 / 1.8);
        } else if (z === "home") this.system.resetView();
        else if (z === "out" && this.system.zoom <= 0.6) this.exitSystem();
        else this.system.zoomAt(z === "in" ? 1.5 : 1 / 1.5, w / 2, h / 2, w, h);
      })
    );

    el.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => this._setTab(b.dataset.tab)));

    const play = el.querySelector(".swgm-play");
    play.addEventListener("click", () => {
      if (!this.system) return;
      this.system.paused = !this.system.paused;
      play.textContent = this.system.paused ? "▶" : "❚❚";
    });
    el.querySelector(".swgm-now").addEventListener("click", () => {
      if (this.system) this.system.days = this.store.campaignDay;
    });
    el.querySelector(".swgm-speed").addEventListener("input", (ev) => {
      if (this.system) this.system.speed = this._speedFromSlider(ev.target.value);
    });

    // search
    const input = el.querySelector(".swgm-search input");
    const results = el.querySelector(".swgm-search-results");
    input.addEventListener("input", () => {
      const found = this.store.search(input.value);
      results.hidden = !found.length;
      results.innerHTML = found
        .map((r, i) => `<li><button type="button" data-i="${i}">${esc(r.label)}</button></li>`)
        .join("");
      results.querySelectorAll("button").forEach((b) =>
        b.addEventListener("click", () => {
          const r = found[Number(b.dataset.i)];
          results.hidden = true;
          input.value = "";
          if (r.kind === "system") this.enterSystem(r.system.id);
          else this.enterSystem(r.system.id, r.body.id);
        })
      );
    });

    // canvas interaction
    const c = this.canvas;
    let down = null;
    const pinch = new Map();
    c.addEventListener("pointerdown", (ev) => {
      c.setPointerCapture(ev.pointerId);
      pinch.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
      down = { x: ev.offsetX, y: ev.offsetY, lx: ev.offsetX, ly: ev.offsetY, moved: false, button: ev.button };
    });
    c.addEventListener("pointermove", (ev) => {
      const { w, h } = this._size();
      if (pinch.has(ev.pointerId) && pinch.size === 2) {
        const [a, b] = [...pinch.values()];
        const before = Math.hypot(a.x - b.x, a.y - b.y);
        pinch.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
        const [a2, b2] = [...pinch.values()];
        const after = Math.hypot(a2.x - b2.x, a2.y - b2.y);
        if (before > 0) this._zoom(after / before, (a2.x + b2.x) / 2, (a2.y + b2.y) / 2);
        down = null;
        return;
      }
      if (down && down.button === 0) {
        const dx = ev.offsetX - down.lx;
        const dy = ev.offsetY - down.ly;
        if (!down.moved && Math.hypot(ev.offsetX - down.x, ev.offsetY - down.y) > 4) down.moved = true;
        if (down.moved) {
          this.tween = null;
          if (this.mode === "galaxy") this.galaxy.pan(dx, dy);
          else this.system.pan(dx, dy);
          c.classList.add("swgm-grabbing");
        }
        down.lx = ev.offsetX;
        down.ly = ev.offsetY;
        this.tooltip.hidden = true;
        return;
      }
      this._hover(ev.offsetX, ev.offsetY, w, h);
    });
    const end = (ev) => {
      pinch.delete(ev.pointerId);
      c.classList.remove("swgm-grabbing");
      if (down && !down.moved && down.button === 0) this._click(ev.offsetX, ev.offsetY);
      down = null;
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", () => {
      pinch.clear();
      down = null;
    });
    c.addEventListener("pointerleave", () => {
      this.tooltip.hidden = true;
      this.galaxy.hover = null;
      if (this.system) this.system.hover = null;
    });
    c.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      if (this.mode !== "galaxy" || !this.paint.active || !this.store.isGM) return;
      const { w, h } = this._size();
      const sys = this.galaxy.hitTest(ev.offsetX, ev.offsetY, w, h);
      if (sys) this.store.clearControlEdit(sys.id).then(() => this.galaxy.flash.set(sys.id, performance.now()));
    });
    c.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const factor = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0015));
        this._zoom(factor, ev.offsetX, ev.offsetY);
      },
      { passive: false }
    );
    c.addEventListener("dblclick", (ev) => {
      if (this.mode === "galaxy" && !this.galaxy.hitTest(ev.offsetX, ev.offsetY, ...Object.values(this._size()))) {
        this._tweenGalaxyZoom(2, ev.offsetX, ev.offsetY);
      }
    });
  }

  _zoom(factor, sx, sy) {
    const { w, h } = this._size();
    this.tween = null;
    if (this.mode === "galaxy") {
      const atMax = this.galaxy.cam.scale >= this.galaxy.maxScale * 0.98;
      if (factor > 1 && atMax) {
        const sys = this.galaxy.hitTest(sx, sy, w, h, 70) ?? this.galaxy.hitTest(w / 2, h / 2, w, h, 120);
        if (sys) return this.enterSystem(sys.id);
      }
      this.galaxy.zoomAt(factor, sx, sy, w, h);
    } else {
      if (factor < 1 && this.system.zoom <= 0.56) return this.exitSystem();
      this.system.zoomAt(factor, sx, sy, w, h);
    }
  }

  _hover(x, y, w, h) {
    const tip = this.tooltip;
    if (this.mode === "galaxy") {
      const sys = this.galaxy.hitTest(x, y, w, h);
      this.galaxy.hover = sys?.id ?? null;
      this.canvas.style.cursor = sys ? (this.paint.active ? "copy" : "pointer") : "";
      if (!sys) return (tip.hidden = true);
      const f = this.store.faction(this.store.controlOf(sys.id));
      const hidden = this.store.isHidden(sys.id);
      tip.innerHTML = `<strong>${esc(sys.name)}</strong><span>${esc(sys.grid)} · ${esc(sys.sector ? `${sys.sector} · ` : "")}${esc(sys.region)}</span>
        <span class="swgm-chip" style="--c:${f?.color ?? "#666"}">${esc(f?.name ?? "Unclaimed")}</span>
        ${hidden ? `<span class="swgm-gm-tag">Hidden from players</span>` : ""}
        <em>${this.paint.active ? "Click to paint, right-click to revert" : "Click to open system"}</em>`;
    } else {
      const hit = this.system.hitTest(x, y);
      this.system.hover = hit?.id ?? null;
      this.canvas.style.cursor = hit ? "pointer" : "";
      if (!hit) return (tip.hidden = true);
      tip.innerHTML = `<strong>${esc(hit.body.name)}</strong><span>${esc(typeLabel(hit.body.type))}${hit.moon ? " moon" : ""}</span>`;
    }
    tip.hidden = false;
    const left = Math.min(x + 16, w - tip.offsetWidth - 6);
    const top = Math.min(y + 14, h - tip.offsetHeight - 6);
    tip.style.transform = `translate(${left}px, ${top}px)`;
  }

  async _click(x, y) {
    const { w, h } = this._size();
    if (this.mode === "galaxy") {
      const sys = this.galaxy.hitTest(x, y, w, h);
      if (!sys) return;
      if (this.paint.active && this.store.isGM) {
        await this.store.setControl(sys.id, this.paint.faction);
        this.galaxy.flash.set(sys.id, performance.now());
        return;
      }
      this.enterSystem(sys.id);
    } else {
      const hit = this.system.hitTest(x, y);
      this.selectBody(hit?.id ?? null);
    }
  }

  _makeDraggable(handle) {
    handle.addEventListener("pointerdown", (ev) => {
      if (ev.target.closest("button") || this.el.classList.contains("swgm-maximised")) return;
      const rect = this.el.getBoundingClientRect();
      const ox = ev.clientX - rect.left;
      const oy = ev.clientY - rect.top;
      const move = (e) => {
        this.el.style.left = `${Math.max(0, e.clientX - ox)}px`;
        this.el.style.top = `${Math.max(0, e.clientY - oy)}px`;
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });
  }

  _makeResizable(handle) {
    handle.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      const rect = this.el.getBoundingClientRect();
      const sx = ev.clientX;
      const sy = ev.clientY;
      const move = (e) => {
        this.el.style.width = `${Math.max(640, rect.width + e.clientX - sx)}px`;
        this.el.style.height = `${Math.max(420, rect.height + e.clientY - sy)}px`;
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });
  }

  /* ================= frame loop ================= */

  _size() {
    return { w: this._w, h: this._h };
  }

  _resize(initial = false) {
    const rect = this.stage.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this._w = Math.max(1, rect.width);
    this._h = Math.max(1, rect.height);
    this.canvas.width = Math.round(this._w * dpr);
    this.canvas.height = Math.round(this._h * dpr);
    this.canvas.style.width = `${this._w}px`;
    this.canvas.style.height = `${this._h}px`;
    this._dpr = dpr;
    const reset = initial || !this._fitted;
    this.galaxy.fit(this._w, this._h, reset);
    if (reset) this._fitted = this._w > 50;
  }

  _frame(t) {
    const dt = Math.min(100, t - this._last);
    this._last = t;
    const { w, h } = this._size();
    if (this.tween) this._stepTween(t);
    const ctx = this.ctx;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    if (this.mode === "galaxy") this.galaxy.draw(ctx, w, h, t);
    else {
      this.system.update(dt);
      this.system.draw(ctx, w, h, t);
      const clock = this.el.querySelector(".swgm-clock");
      const day = Math.floor(this.system.days);
      const key = `${day}|${this.system.speed}|${this.system.paused}`;
      if (clock._key !== key) {
        clock._key = key;
        const off = day - Math.floor(this.store.campaignDay);
        clock.textContent = `${formatDate(day)}${off ? ` (${off > 0 ? "+" : ""}${off} d)` : ""} · ${this.system.paused ? "paused" : this._speedLabel(this.system.speed)}`;
      }
    }
    if (this._fade) {
      const k = (t - this._fade.start) / this._fade.ms;
      if (k >= 1) this._fade = null;
      else {
        ctx.fillStyle = `rgba(200,230,255,${(1 - k) * 0.35})`;
        ctx.fillRect(0, 0, w, h);
      }
    }
  }

  /** Slider 0-100 to standard days per real second: about 1 hour/sec at the bottom, 10 days/sec at the top. */
  _speedFromSlider(v) {
    return 0.04 * Math.pow(10, (Number(v) / 100) * 2.4);
  }

  _speedLabel(s) {
    return s < 1 ? `${Math.max(1, Math.round(s * 24))} hour${Math.round(s * 24) === 1 ? "" : "s"}/sec` : `${s.toFixed(s < 10 ? 1 : 0)} days/sec`;
  }

  /* ================= camera tweens ================= */

  _tweenGalaxy(scale, x, y, ms = 650, then = null) {
    const c = this.galaxy.cam;
    this.tween = { from: { ...c }, to: { scale, x, y }, start: performance.now(), ms, then };
  }

  _tweenGalaxyZoom(f, sx, sy) {
    const { w, h } = this._size();
    sx ??= w / 2;
    sy ??= h / 2;
    const [wx, wy] = this.galaxy.toWorld(sx, sy, w, h);
    const scale = Math.min(this.galaxy.maxScale, Math.max(this.galaxy.minScale, this.galaxy.cam.scale * f));
    this._tweenGalaxy(scale, wx - (sx - w / 2) / scale, wy - (sy - h / 2) / scale, 350);
  }

  _stepTween(t) {
    const tw = this.tween;
    const k = Math.min(1, (t - tw.start) / tw.ms);
    const e = easeInOut(k);
    const c = this.galaxy.cam;
    c.scale = Math.exp(lerp(Math.log(tw.from.scale), Math.log(tw.to.scale), e));
    c.x = lerp(tw.from.x, tw.to.x, e);
    c.y = lerp(tw.from.y, tw.to.y, e);
    if (k >= 1) {
      this.tween = null;
      tw.then?.();
    }
  }

  /* ================= navigation ================= */

  enterSystem(systemId, bodyId = null) {
    const sys = this.store.system(systemId);
    if (!sys || !this.store.canSee(systemId)) return;
    if (this.mode === "system") {
      if (this.system.system.id === systemId) return bodyId && this.selectBody(bodyId);
      this.mode = "galaxy";
      this.system = null;
    }
    this._returnCam ??= { ...this.galaxy.cam };
    this.galaxy.selected = sys.id;
    this.tooltip.hidden = true;
    this._tweenGalaxy(this.galaxy.maxScale, sys.x, sys.y, 750, () => {
      this.mode = "system";
      this.system = new SystemRenderer(this.store, this.store.systemDetail(sys.id));
      this.system.speed = this._speedFromSlider(this.el.querySelector(".swgm-speed").value);
      this.system.days = this.store.campaignDay;
      this._shownDay = this.store.campaignDay;
      this.el.querySelector(".swgm-play").textContent = "❚❚";
      this._fade = { start: performance.now(), ms: 450 };
      this.selectedBody = null;
      this.editing = false;
      if (bodyId) this.selectBody(bodyId);
      else {
        this._setTab("details", false);
        this._renderSidebar();
      }
      this._renderHud();
    });
  }

  exitSystem() {
    if (this.mode !== "system") return;
    const sys = this.system.system;
    this.mode = "galaxy";
    this.system = null;
    this.selectedBody = null;
    this.editing = false;
    this.galaxy.cam = { x: sys.x, y: sys.y, scale: this.galaxy.maxScale };
    const back = this._returnCam ?? { scale: this.galaxy.homeScale, x: 12.5, y: 10.5 };
    this._returnCam = null;
    this._tweenGalaxy(Math.max(back.scale, 60), sys.x, sys.y, 600);
    this._fade = { start: performance.now(), ms: 300 };
    this._renderHud();
    this._renderSidebar();
  }

  selectBody(bodyId) {
    if (!this.system) return;
    this.selectedBody = bodyId;
    this.system.selected = bodyId;
    this.editing = false;
    this._setTab("details", false);
    this._renderSidebar();
  }

  /** Serialisable view, used for "show to players". */
  viewState() {
    return { systemId: this.mode === "system" ? this.system.system.id : null, bodyId: this.selectedBody };
  }

  applyViewState(view) {
    if (!view) return;
    if (view.systemId) this.enterSystem(view.systemId, view.bodyId ?? null);
    else if (this.mode === "system") this.exitSystem();
  }

  /* ================= HUD ================= */

  /** Fly to wherever the GM has put the party. */
  gotoParty() {
    const p = this.store.party;
    if (!p) return;
    if (this.mode === "system" && this.system.system.id === p.systemId) return this.selectBody(p.bodyId ?? null);
    this.enterSystem(p.systemId, p.bodyId ?? null);
  }

  _renderHud() {
    const partyBtn = this.el.querySelector(".swgm-goto-party");
    const party = this.store.party;
    partyBtn.hidden = !party;
    if (party) partyBtn.title = `Go to the party (${this._placeName(party)})`;
    const crumbs = this.el.querySelector(".swgm-crumbs");
    const time = this.el.querySelector(".swgm-time");
    const dateTag = `<span class="swgm-crumb-date" title="Campaign date">${esc(formatDate(this.store.campaignDay))}</span>`;
    if (this.mode === "galaxy") {
      crumbs.innerHTML = `<span class="swgm-crumb-current">Galaxy</span>${dateTag}`;
      time.hidden = true;
    } else {
      const s = this.system.system;
      crumbs.innerHTML = `<button type="button" class="swgm-crumb-back">◂ Galaxy</button>
        <span class="swgm-crumb-sep">›</span><span>${esc(s.region)}</span>
        ${s.sector ? `<span class="swgm-crumb-sep">›</span><span>${esc(s.sector)} sector</span>` : ""}
        <span class="swgm-crumb-sep">›</span><span class="swgm-crumb-current">${esc(s.name)} system</span>${dateTag}`;
      crumbs.querySelector(".swgm-crumb-back").addEventListener("click", () => this.exitSystem());
      time.hidden = false;
    }
    const banner = this.el.querySelector(".swgm-paint-banner");
    const showBanner = this.paint.active && this.mode === "galaxy";
    banner.hidden = !showBanner;
    if (showBanner) {
      const f = this.store.faction(this.paint.faction);
      banner.innerHTML = `Painting: <span class="swgm-chip" style="--c:${f?.color ?? "#666"}">${esc(f?.name ?? "Unclaimed")}</span> click systems to assign · right-click reverts`;
    }
  }

  /* ================= sidebar ================= */

  _setTab(tab, render = true) {
    this.tab = tab;
    this.el.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    if (render) this._renderSidebar();
  }

  _onStoreChange() {
    if (!this.el) return;
    if (this.mode === "system" && !this.store.canSee(this.system.system.id)) {
      this.exitSystem();
      this.galaxy.selected = null;
    }
    // the GM moved the campaign date: jump the orbits to it
    if (this.mode === "system" && this._shownDay !== this.store.campaignDay) {
      this._shownDay = this.store.campaignDay;
      this.system.days = this.store.campaignDay;
    }
    // generator settings changed: rebuild the open generated system
    if (this.mode === "system" && this.system.system.generated) {
      const fresh = this.store.systemDetail(this.system.system.id);
      if (fresh !== this.system.system) {
        const old = this.system;
        this.system = new SystemRenderer(this.store, fresh);
        Object.assign(this.system, { speed: old.speed, paused: old.paused, zoom: old.zoom, offset: old.offset, days: old.days, intro: 1 });
        if (this.selectedBody && !this.store.bodyEntry(this.selectedBody)) this.selectedBody = null;
        this.system.selected = this.selectedBody;
      }
    }
    if (this.editing) return; // don't blow away a form the GM is typing in
    this._renderSidebar();
    this._renderHud();
  }

  _renderSidebar() {
    if (!this.el) return;
    this.el.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === this.tab));
    const panel = this.el.querySelector(".swgm-panel");
    const scroll = panel.scrollTop;
    if (this.tab === "factions") this._renderFactions(panel);
    else this._renderDetails(panel);
    panel.scrollTop = scroll;
  }

  _renderFactions(panel) {
    const s = this.store;
    const gm = s.isGM;
    const preset = s.activePreset;
    const counts = s.countByFaction();
    const unclaimed = s.visibleSystems().length - s.factions.reduce((a, f) => a + (counts[f.id] ?? 0), 0);
    const edits = Object.keys(s.state.presets[s.activePresetId]?.control ?? {}).length +
      Object.keys(s.state.presets[s.activePresetId]?.planets ?? {}).length;
    const L = this.galaxy.layers;
    const regionCounts = s.countByRegion();
    const unknownTotal = s.systems.filter((x) => x.regionIndex === UNKNOWN_REGIONS).length;
    const unknownHidden = s.hiddenCount(UNKNOWN_REGIONS);
    const order = (f) => (f.major ? 0 : 1);
    const active = s.factions.filter((f) => counts[f.id]).sort((x, y) => order(x) - order(y) || (counts[y.id] ?? 0) - (counts[x.id] ?? 0));
    const inactive = s.factions.filter((f) => !counts[f.id]).sort((x, y) => x.name.localeCompare(y.name));

    panel.innerHTML = `
      <section class="swgm-section">
        <h3>Era preset</h3>
        ${
          gm
            ? `<select class="swgm-preset">${s.presetOrder
                .map((id) => `<option value="${esc(id)}" ${id === s.activePresetId ? "selected" : ""}>${esc(s.presets[id].name)}</option>`)
                .join("")}</select>`
            : `<div class="swgm-preset-name">${esc(preset?.name)}</div>`
        }
        <p class="swgm-muted">${esc(preset?.description)}</p>
        ${gm && edits ? `<p class="swgm-muted">${edits} GM change${edits === 1 ? "" : "s"} on this preset.</p>` : ""}
      </section>
      <section class="swgm-section">
        <h3>Factions ${gm ? `<button type="button" class="swgm-btn swgm-paint-toggle ${this.paint.active ? "active" : ""}">${this.paint.active ? "Stop painting" : "Paint territory"}</button>` : ""}</h3>
        ${this.paint.active ? `<p class="swgm-muted">Pick a faction below, then click systems on the map.</p>` : `<p class="swgm-muted">Click a faction for its details${gm ? ", or the brush to paint with it" : ""}.</p>`}
        <ul class="swgm-legend ${this.paint.active ? "painting" : ""}">
          ${active.map((f) => this._factionRow(f, counts[f.id] ?? 0)).join("")}
          <li class="${this.paint.active && this.paint.faction === null ? "selected" : ""}" data-faction="">
            <span class="swgm-swatch swgm-swatch-empty"></span><span class="swgm-fname">Unclaimed</span><span class="swgm-count">${unclaimed}</span>
          </li>
        </ul>
        ${
          gm && inactive.length
            ? `<details class="swgm-other-factions" ${this._showOther ? "open" : ""}><summary>Other factions, not active in this era (${inactive.length})</summary>
                <ul class="swgm-legend ${this.paint.active ? "painting" : ""}">${inactive.map((f) => this._factionRow(f, 0)).join("")}</ul></details>`
            : ""
        }
        ${
          gm
            ? this._factionEditing === "new"
              ? this._factionForm(null)
              : `<div class="swgm-row swgm-faction-tools"><button type="button" class="swgm-btn swgm-new-faction">+ New faction</button>
                 ${s.state.removedFactions.length ? `<button type="button" class="swgm-btn swgm-restore-factions">Restore deleted (${s.state.removedFactions.length})</button>` : ""}</div>`
            : ""
        }
      </section>
      <section class="swgm-section">
        <h3>Overlay</h3>
        <div class="swgm-segmented" role="radiogroup">
          ${[
            ["factions", "Factions"],
            ["regions", "Regions"],
            ["none", "None"]
          ]
            .map(([k, label]) => `<button type="button" data-overlay="${k}" class="${L.overlay === k ? "active" : ""}" role="radio" aria-checked="${L.overlay === k}">${label}</button>`)
            .join("")}
        </div>
        ${
          L.overlay === "regions"
            ? `<ul class="swgm-legend swgm-region-legend">${REGIONS.map((r, i) =>
                regionCounts[i] || (gm && i === UNKNOWN_REGIONS)
                  ? `<li><span class="swgm-swatch" style="--c:${r.color}"></span><span class="swgm-fname">${esc(r.name)}</span><span class="swgm-count">${regionCounts[i] ?? 0}</span></li>`
                  : ""
              ).join("")}</ul>`
            : ""
        }
        <div class="swgm-layers">
          ${[
            ["regionBorders", "Region borders"],
            ["hyperlanes", "Major hyperlanes"],
            ["minorLanes", "Minor hyperlanes"],
            ["localLanes", "Local routes (close zoom)"],
            ["grid", "Grid"],
            ["labels", "Labels"]
          ]
            .map(([k, label]) => `<label><input type="checkbox" data-layer="${k}" ${L[k] ? "checked" : ""}> ${label}</label>`)
            .join("")}
        </div>
      </section>
      ${
        gm
          ? `<section class="swgm-section">
              <h3>Unknown Regions</h3>
              <p class="swgm-muted">${unknownHidden} of ${unknownTotal} systems are hidden from players. Reveal single systems from their Details panel.</p>
              <div class="swgm-row">
                <button type="button" class="swgm-btn swgm-reveal-unknown" ${unknownHidden ? "" : "disabled"}>Reveal all</button>
                <button type="button" class="swgm-btn swgm-hide-unknown" ${unknownHidden < unknownTotal ? "" : "disabled"}>Hide all</button>
              </div>
            </section>`
          : ""
      }
      ${this._calendarSection()}
      ${gm ? this._generatorSection() : ""}
      ${
        gm
          ? `<section class="swgm-section">
              <h3>GM tools</h3>
              <div class="swgm-row">
                <button type="button" class="swgm-btn swgm-export">Export</button>
                <label class="swgm-btn">Import<input type="file" accept="application/json,.json" class="swgm-import" hidden></label>
                <button type="button" class="swgm-btn swgm-danger swgm-reset" ${edits ? "" : "disabled"}>Reset preset</button>
              </div>
            </section>`
          : ""
      }`;

    panel.querySelector(".swgm-preset")?.addEventListener("change", (ev) => s.setActivePreset(ev.target.value));
    panel.querySelectorAll("[data-gen]").forEach((input) => {
      const key = input.dataset.gen;
      const out = panel.querySelector(`[data-gen-out="${key}"]`);
      input.addEventListener("input", () => out && (out.textContent = input.value + (input.dataset.unit ?? "")));
      input.addEventListener("change", () => s.setGenerator({ [key]: input.type === "range" ? Number(input.value) : input.value }));
    });
    const dateForm = panel.querySelector(".swgm-date-form");
    dateForm?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const fd = new FormData(dateForm);
      s.setCampaignDay(joinDate(Number(fd.get("year")), fd.get("era"), Number(fd.get("day"))));
    });
    panel.querySelectorAll("[data-advance]").forEach((b) => b.addEventListener("click", () => s.setCampaignDay(s.campaignDay + Number(b.dataset.advance))));
    panel.querySelector(".swgm-gen-reroll")?.addEventListener("click", () => s.setGenerator({ seed: (s.generatorSettings.seed ?? 0) + 1 }));
    panel.querySelector(".swgm-gen-defaults")?.addEventListener("click", () => s.setGenerator({ ...GENERATOR_DEFAULTS }));
    panel.querySelectorAll("[data-layer]").forEach((cb) =>
      cb.addEventListener("change", () => (this.galaxy.layers[cb.dataset.layer] = cb.checked))
    );
    panel.querySelectorAll("[data-overlay]").forEach((b) =>
      b.addEventListener("click", () => {
        this.galaxy.layers.overlay = b.dataset.overlay;
        if (b.dataset.overlay !== "factions" && this.paint.active) this.paint.active = false;
        this._renderSidebar();
        this._renderHud();
      })
    );
    panel.querySelector(".swgm-reveal-unknown")?.addEventListener("click", () => s.setRegionHidden(UNKNOWN_REGIONS, false));
    panel.querySelector(".swgm-hide-unknown")?.addEventListener("click", () => s.setRegionHidden(UNKNOWN_REGIONS, true));
    panel.querySelector(".swgm-paint-toggle")?.addEventListener("click", () => {
      this.paint.active = !this.paint.active;
      if (this.paint.active) this.galaxy.layers.overlay = "factions";
      if (this.paint.active && this.paint.faction === null) this.paint.faction = s.factions[0]?.id ?? null;
      if (this.paint.active && this.mode === "system") this.exitSystem();
      this._renderSidebar();
      this._renderHud();
    });
    panel.querySelectorAll(".swgm-legend li").forEach((li) =>
      li.addEventListener("click", (ev) => {
        if (li.closest(".swgm-region-legend") || ev.target.closest(".swgm-faction-card, .swgm-faction-form")) return;
        const id = li.dataset.faction || null;
        if (this.paint.active && gm) {
          this.paint.faction = id;
        } else if (id) {
          this._factionOpen = this._factionOpen === id ? null : id;
          this._factionEditing = null;
        }
        this._renderSidebar();
        this._renderHud();
      })
    );
    panel.querySelectorAll(".swgm-brush").forEach((b) =>
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.paint.faction = b.closest("li").dataset.faction;
        this.paint.active = true;
        this.galaxy.layers.overlay = "factions";
        if (this.mode === "system") this.exitSystem();
        this._renderSidebar();
        this._renderHud();
      })
    );
    panel.querySelector(".swgm-other-factions")?.addEventListener("toggle", (ev) => (this._showOther = ev.target.open));
    panel.querySelectorAll("[data-goto-system]").forEach((b) => b.addEventListener("click", () => this.enterSystem(b.dataset.gotoSystem)));
    panel.querySelector(".swgm-new-faction")?.addEventListener("click", () => {
      this._factionEditing = "new";
      this.editing = true;
      this._renderSidebar();
    });
    panel.querySelector(".swgm-restore-factions")?.addEventListener("click", () => s.restoreBuiltInFactions());
    panel.querySelectorAll(".swgm-faction-edit").forEach((b) =>
      b.addEventListener("click", () => {
        this._factionEditing = b.dataset.id;
        this.editing = true;
        this._renderSidebar();
      })
    );
    panel.querySelectorAll(".swgm-faction-reset").forEach((b) => b.addEventListener("click", () => s.resetFaction(b.dataset.id)));
    panel.querySelectorAll(".swgm-faction-delete").forEach((b) =>
      b.addEventListener("click", () => {
        const f = s.faction(b.dataset.id);
        const msg = f?.custom
          ? `Delete ${f.name}? Systems assigned to it become unclaimed.`
          : `Delete ${f?.name}? Systems assigned to it become unclaimed. Built-in factions can be restored later.`;
        if (this._confirm(msg)) {
          this._factionOpen = null;
          s.removeFaction(b.dataset.id);
        }
      })
    );
    panel.querySelectorAll(".swgm-faction-form").forEach((form) => {
      form.querySelector(".swgm-cancel")?.addEventListener("click", () => {
        this._factionEditing = null;
        this.editing = false;
        this._renderSidebar();
      });
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const fd = new FormData(form);
        const data = {
          name: fd.get("name").trim(),
          color: fd.get("color"),
          type: fd.get("type"),
          status: fd.get("status").trim(),
          home: fd.get("home").trim(),
          description: fd.get("description").trim(),
          eras: fd.getAll("eras")
        };
        if (!data.name) return;
        const id = form.dataset.id;
        this._factionEditing = null;
        this.editing = false;
        if (id) await s.updateFaction(id, data);
        else this._factionOpen = await s.addFaction(data);
        this._renderSidebar();
      });
    });
    panel.querySelector(".swgm-export")?.addEventListener("click", () =>
      (this.options.exportText ?? downloadText)("galaxy-map-state.json", s.exportState())
    );
    panel.querySelector(".swgm-import")?.addEventListener("change", async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      try {
        await s.importState(await file.text());
        this._notify("Galaxy map state imported.");
      } catch (err) {
        this._notify(err.message, "error");
      }
    });
    panel.querySelector(".swgm-reset")?.addEventListener("click", () => {
      if (this._confirm("Discard every GM change to this preset and restore its defaults?")) s.resetActivePreset();
    });
  }

  _factionRow(f, count) {
    const gm = this.store.isGM;
    const open = this._factionOpen === f.id;
    return `<li class="${this.paint.active && this.paint.faction === f.id ? "selected" : ""} ${open ? "open" : ""}" data-faction="${esc(f.id)}">
      <span class="swgm-swatch" style="--c:${f.color}"></span>
      <span class="swgm-fname">${esc(f.name)}</span>
      <span class="swgm-count">${count}</span>
      ${gm && !this.paint.active ? `<button type="button" class="swgm-icon-btn swgm-brush" title="Paint with ${esc(f.name)}">✎</button>` : ""}
      ${open ? (this._factionEditing === f.id ? this._factionForm(f) : this._factionCard(f, count)) : ""}
    </li>`;
  }

  _factionCard(f, count) {
    const s = this.store;
    const gm = s.isGM;
    const held = count ? s.systemsOf(f.id) : [];
    const featured = held.filter((x) => x.detailed);
    const shown = [...featured, ...held.filter((x) => !x.detailed)].slice(0, 8);
    return `<div class="swgm-faction-card" style="--c:${f.color}">
      <div class="swgm-tags">
        <span class="swgm-tag">${esc(FACTION_TYPES[f.type] ?? "Faction")}</span>
        ${(f.eras ?? []).map((e) => `<span class="swgm-tag swgm-tag-era">${esc(ERAS[e] ?? e)}</span>`).join("")}
        ${f.custom ? `<span class="swgm-tag">Custom</span>` : ""}
      </div>
      ${f.home ? `<div class="swgm-meta">Base: ${esc(f.home)}</div>` : ""}
      <p>${esc(f.description || "No description yet.")}</p>
      <div class="swgm-meta">Status line: “${esc(f.status)}”</div>
      ${
        shown.length
          ? `<div class="swgm-held"><span class="swgm-meta">Holds ${count.toLocaleString()} system${count === 1 ? "" : "s"} in this era, including</span>
              <div class="swgm-row">${shown.map((x) => `<button type="button" class="swgm-chip-btn" data-goto-system="${esc(x.id)}">${esc(x.name)}</button>`).join("")}</div></div>`
          : `<div class="swgm-meta">Holds no systems in this era.</div>`
      }
      ${
        gm
          ? `<div class="swgm-row">
              <button type="button" class="swgm-btn swgm-faction-edit" data-id="${esc(f.id)}">Edit</button>
              ${s.isFactionEdited(f.id) ? `<button type="button" class="swgm-btn swgm-faction-reset" data-id="${esc(f.id)}">Undo my edits</button>` : ""}
              <button type="button" class="swgm-btn swgm-danger swgm-faction-delete" data-id="${esc(f.id)}">Delete</button>
            </div>`
          : ""
      }
    </div>`;
  }

  _factionForm(f) {
    const v = f ?? { name: "", color: "#e0c040", type: "independent", status: "", home: "", description: "", eras: [] };
    return `<form class="swgm-faction-form swgm-edit" data-id="${esc(f?.id ?? "")}">
      <h3>${f ? `Edit ${esc(f.name)}` : "New faction"}</h3>
      <div class="swgm-form-row">
        <label>Name<input name="name" value="${esc(v.name)}" required maxlength="60"></label>
        <label>Colour<input name="color" type="color" value="${esc(v.color)}"></label>
      </div>
      <label>Type<select name="type">${Object.entries(FACTION_TYPES)
        .map(([k, label]) => `<option value="${k}" ${v.type === k ? "selected" : ""}>${label}</option>`)
        .join("")}</select></label>
      <label>Status line <small>(shown on planets it holds)</small><input name="status" value="${esc(v.status)}" maxlength="140" placeholder="Held by ..."></label>
      <label>Base or capital<input name="home" value="${esc(v.home ?? "")}" maxlength="80"></label>
      <label>Description<textarea name="description" rows="4">${esc(v.description ?? "")}</textarea></label>
      <fieldset class="swgm-eras"><legend>Active in</legend>${Object.entries(ERAS)
        .map(([k, label]) => `<label class="swgm-inline"><input type="checkbox" name="eras" value="${k}" ${(v.eras ?? []).includes(k) ? "checked" : ""}> ${label}</label>`)
        .join("")}</fieldset>
      <div class="swgm-row">
        <button type="submit" class="swgm-btn swgm-primary">${f ? "Save" : "Create faction"}</button>
        <button type="button" class="swgm-btn swgm-cancel">Cancel</button>
      </div>
    </form>`;
  }

  _renderDetails(panel) {
    if (this.mode !== "system") {
      panel.innerHTML = `<section class="swgm-section"><p class="swgm-muted">Click a system on the map, or zoom right into it, to open its system view. Then click a planet for details. The map lists ${this.store.visibleSystems().length.toLocaleString()} systems; use search to find any of them.</p>
        <h3>Featured systems</h3><ul class="swgm-bodies">${this.store.detailedSystems
          .filter((x) => this.store.canSee(x.id))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((sys) => {
            const f = this.store.faction(this.store.controlOf(sys.id));
            return `<li><button type="button" data-system="${esc(sys.id)}"><span class="swgm-swatch" style="--c:${f?.color ?? "transparent"}"></span>${esc(sys.name)} <small>${esc(sys.grid)}</small></button></li>`;
          })
          .join("")}</ul></section>`;
      panel.querySelectorAll("[data-system]").forEach((b) => b.addEventListener("click", () => this.enterSystem(b.dataset.system)));
      return;
    }
    if (this.selectedBody) return this._renderPlanet(panel, this.selectedBody);
    this._renderSystemInfo(panel, this.system.system);
  }

  _renderSystemInfo(panel, sys) {
    const s = this.store;
    const gm = s.isGM;
    const fid = s.controlOf(sys.id);
    const f = s.faction(fid);
    const bodyItem = (b, moon = false) => {
      const info = s.planetInfo(b.id);
      return `<li class="${moon ? "swgm-moon" : ""}"><button type="button" data-body="${esc(b.id)}">
        <span class="swgm-dot swgm-type-${esc(b.type)}"></span>${esc(b.name)}
        <small>${info.destroyed ? "Destroyed" : info.condition ? esc(CONDITIONS[info.condition]?.label ?? "") : esc(typeLabel(b.type))}${moon && !info.destroyed && !info.condition ? " moon" : ""}</small></button></li>
        ${(b.moons ?? []).map((m) => bodyItem(m, true)).join("")}`;
    };
    panel.innerHTML = `
      <section class="swgm-section">
        <h2>${esc(sys.name)} system</h2>
        <div class="swgm-meta">${esc(sys.grid)}${sys.sector ? ` · ${esc(sys.sector)} sector` : ""} · ${esc(sys.region)} · ${systemWiki(sys)}</div>
        <div class="swgm-status" style="--c:${f?.color ?? "#777"}">
          <span class="swgm-chip" style="--c:${f?.color ?? "#777"}">${esc(f?.name ?? "Unclaimed")}</span>
          ${
            gm
              ? `<select class="swgm-control">${[`<option value="">Unclaimed</option>`, ...s.factions.map((x) => `<option value="${esc(x.id)}" ${x.id === fid ? "selected" : ""}>${esc(x.name)}</option>`)].join("")}</select>
                 ${s.isControlEdited(sys.id) ? `<button type="button" class="swgm-link swgm-revert-control" title="Use the preset's value">revert</button>` : ""}`
              : ""
          }
        </div>
        <p>${esc(sys.summary ?? (sys.generated ? `A system in the ${sys.region}${sys.sector ? ` (${sys.sector} sector)` : ""}. Its planets are generated from the system's name until the GM writes them up.` : ""))}</p>
        ${
          gm
            ? `<label class="swgm-inline swgm-visibility"><input type="checkbox" class="swgm-hidden-toggle" ${s.isHidden(sys.id) ? "checked" : ""}> Hidden from players</label>`
            : ""
        }
        ${sys.aliases?.length ? `<div class="swgm-meta">Also known as ${sys.aliases.map(esc).join(", ")}</div>` : ""}
        ${sys.history ? `<h3>History</h3><p>${esc(sys.history)}</p>` : ""}
        <div class="swgm-meta">Star${sys.stars.length > 1 ? "s" : ""}: ${sys.stars.map((st) => `${esc(st.name)} (${esc(st.class)}-class)`).join(", ")}</div>
      </section>
      <section class="swgm-section">
        <h3>Bodies</h3>
        <ul class="swgm-bodies">${sys.bodies.map((b) => bodyItem(b)).join("")}</ul>
        ${sys.belts.length ? `<div class="swgm-meta">${sys.belts.map((b) => esc(b.name)).join(", ")}</div>` : ""}
      </section>
      ${this._scenesSection(sys.id, null)}`;
    this._bindScenes(panel, sys.id, null);
    panel.querySelectorAll("[data-body]").forEach((b) => b.addEventListener("click", () => this.selectBody(b.dataset.body)));
    panel.querySelector(".swgm-control")?.addEventListener("change", (ev) => s.setControl(sys.id, ev.target.value || null));
    panel.querySelector(".swgm-revert-control")?.addEventListener("click", () => s.clearControlEdit(sys.id));
    panel.querySelector(".swgm-hidden-toggle")?.addEventListener("change", (ev) => s.setHidden(sys.id, ev.target.checked));
  }

  _renderPlanet(panel, bodyId) {
    const s = this.store;
    const gm = s.isGM;
    const info = s.planetInfo(bodyId);
    if (!info) return this._renderSystemInfo(panel, this.system.system);
    const color = info.destroyed ? "#8a8a8a" : info.faction?.color ?? "#777";
    const hooksVisible = s.canSeeHooks;
    this._hookSeeds ??= {};
    const suggested = hooksVisible ? s.suggestedHooks(bodyId, this._hookSeeds[bodyId] ?? 0, 3).filter((h) => !info.hooks.includes(h)) : [];

    if (this.editing && gm) {
      panel.innerHTML = `
        <section class="swgm-section">
          <button type="button" class="swgm-link swgm-back">◂ Cancel</button>
          <h2>Edit ${esc(info.name)}</h2>
          <p class="swgm-muted">Changes apply to the <b>${esc(s.activePreset?.name)}</b> preset and sync to players.</p>
          <form class="swgm-edit">
            <label>Description<textarea name="description" rows="4">${esc(info.description)}</textarea></label>
            <label>Current status<textarea name="status" rows="3">${esc(info.status)}</textarea></label>
            <label>Plot hooks <small>(one per line)</small><textarea name="hooks" rows="6">${esc(info.hooks.join("\n"))}</textarea></label>
            <label>GM notes <small>(never shown to players)</small><textarea name="gmNotes" rows="3">${esc(info.gmNotes)}</textarea></label>
            <label class="swgm-inline"><input type="checkbox" name="destroyed" ${info.destroyed ? "checked" : ""}> Destroyed (show as debris)</label>
            <div class="swgm-row">
              <button type="submit" class="swgm-btn swgm-primary">Save</button>
              ${info.edited ? `<button type="button" class="swgm-btn swgm-danger swgm-reset-planet">Restore preset text</button>` : ""}
            </div>
          </form>
        </section>`;
      panel.querySelector(".swgm-back").addEventListener("click", () => {
        this.editing = false;
        this._renderSidebar();
      });
      panel.querySelector(".swgm-edit").addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        this.editing = false;
        const description = fd.get("description").trim();
        await s.updatePlanet(bodyId, {
          ...(description && description !== info.description ? { description } : {}),
          status: fd.get("status").trim(),
          hooks: fd.get("hooks").split("\n").map((l) => l.trim()).filter(Boolean),
          gmNotes: fd.get("gmNotes").trim() || undefined,
          destroyed: fd.get("destroyed") === "on"
        });
      });
      panel.querySelector(".swgm-reset-planet")?.addEventListener("click", async () => {
        this.editing = false;
        await s.resetPlanet(bodyId);
      });
      return;
    }

    panel.innerHTML = `
      <section class="swgm-section">
        <button type="button" class="swgm-link swgm-back">◂ ${esc(info.system.name)} system</button>
        <h2>${esc(info.name)}</h2>
        <div class="swgm-meta">${esc(typeLabel(info.type))}${info.parent ? ` moon of ${esc(info.parent.name)}` : ""} · ${esc(info.system.grid)} · ${esc(info.system.region)}${(() => {
          const link = bodyWiki(info.body, info.system);
          return link ? ` · ${link}` : "";
        })()}</div>
        <div class="swgm-status" style="--c:${color}">
          <div class="swgm-status-head"><span>Current status</span>
            <span class="swgm-chip" style="--c:${color}">${info.destroyed ? "Destroyed" : esc(info.faction?.name ?? "Unclaimed")}</span></div>
          ${info.condition ? `<div class="swgm-condition" style="--c:${CONDITIONS[info.condition]?.color ?? "#999"}">${esc(CONDITIONS[info.condition]?.label ?? info.condition)}</div>` : ""}
          <p>${esc(info.status)}</p>
          ${
            gm
              ? `<label class="swgm-condition-pick">Condition <select class="swgm-condition-select">${Object.entries(CONDITIONS)
                  .map(([k, c]) => `<option value="${k}" ${(info.destroyed ? "destroyed" : info.condition ?? "normal") === k ? "selected" : ""}>${c.label}</option>`)
                  .join("")}</select></label>`
              : ""
          }
        </div>
        <p>${esc(info.description)}</p>
        ${info.features.length ? `<h3>Notable locations</h3><ul class="swgm-list">${info.features.map(featureItem).join("")}</ul>` : ""}
        ${info.history ? `<h3>Lore</h3><p>${esc(info.history)}</p>` : ""}
      </section>
      ${
        hooksVisible
          ? `<section class="swgm-section">
              <h3>Plot hooks ${gm && !s.adapter.showHooksToPlayers ? `<small class="swgm-gm-tag">GM only</small>` : ""}</h3>
              ${info.hooks.length ? `<ol class="swgm-hooks">${info.hooks.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}
              <div class="swgm-suggested">
                <div class="swgm-suggested-head"><span>Generated from this world's terrain, rulers, neighbours and routes</span>
                  ${gm ? `<button type="button" class="swgm-btn swgm-reroll" title="Generate different hooks">↻ New ideas</button>` : ""}</div>
                <ul>${suggested
                  .map(
                    (x, i) => `<li><span>${esc(x)}</span>${gm ? `<button type="button" class="swgm-link swgm-keep" data-i="${i}" title="Add to this planet's hooks">+ Keep</button>` : ""}</li>`
                  )
                  .join("")}</ul>
              </div>
            </section>`
          : ""
      }
      ${gm && info.gmNotes ? `<section class="swgm-section"><h3>GM notes <small class="swgm-gm-tag">GM only</small></h3><p>${esc(info.gmNotes)}</p></section>` : ""}
      ${this._scenesSection(bodyId, info)}
      ${gm ? `<section class="swgm-section"><button type="button" class="swgm-btn swgm-edit-btn">Edit planet</button></section>` : ""}`;

    this._bindScenes(panel, bodyId, info);
    panel.querySelector(".swgm-condition-select")?.addEventListener("change", (ev) => {
      const v = ev.target.value;
      // only store what differs from the preset, so the planet isn't marked as edited for nothing
      const base = s.activePreset?.planets?.[bodyId] ?? {};
      const baseDestroyed = !!(base.destroyed ?? info.body.destroyed);
      const baseCondition = base.condition ?? info.body.condition;
      s.updatePlanet(bodyId, {
        destroyed: v === "destroyed" ? (baseDestroyed ? undefined : true) : baseDestroyed ? false : undefined,
        condition: v === "destroyed" ? undefined : v === "normal" ? (baseCondition ? "normal" : undefined) : v
      });
    });
    panel.querySelector(".swgm-back").addEventListener("click", () => this.selectBody(null));
    panel.querySelector(".swgm-reroll")?.addEventListener("click", () => {
      this._hookSeeds[bodyId] = (this._hookSeeds[bodyId] ?? 0) + 1;
      this._renderSidebar();
    });
    panel.querySelectorAll(".swgm-keep").forEach((b) =>
      b.addEventListener("click", () => s.updatePlanet(bodyId, { hooks: [...info.hooks, suggested[Number(b.dataset.i)]] }))
    );
    panel.querySelector(".swgm-edit-btn")?.addEventListener("click", () => {
      this.editing = true;
      this._renderSidebar();
    });
  }

  /** The campaign date: everyone sees it, the GM can set or advance it. */
  _calendarSection() {
    const s = this.store;
    const { year, day } = splitDate(s.campaignDay);
    if (!s.isGM) return `<section class="swgm-section"><h3>Campaign date</h3><p>${esc(formatDate(s.campaignDay))}</p></section>`;
    const step = (n, label) => `<button type="button" class="swgm-btn" data-advance="${n}">${label}</button>`;
    return `<section class="swgm-section swgm-calendar">
      <h3>Campaign date</h3>
      <p class="swgm-muted">Galactic Standard Calendar: ${DAYS_PER_YEAR}-day years, ${DAYS_PER_MONTH}-day months, ${DAYS_PER_WEEK}-day weeks. Orbits are drawn for this date, and each era keeps its own.</p>
      <form class="swgm-date-form swgm-row">
        <label>Day <input type="number" name="day" min="1" max="${DAYS_PER_YEAR}" value="${day}"></label>
        <label>Year <input type="number" name="year" min="0" value="${Math.abs(year)}"></label>
        <select name="era"><option value="BBY" ${year < 0 ? "selected" : ""}>BBY</option><option value="ABY" ${year >= 0 ? "selected" : ""}>ABY</option></select>
        <button type="submit" class="swgm-btn swgm-primary">Set</button>
      </form>
      <div class="swgm-row">${step(1, "+1 day")}${step(DAYS_PER_WEEK, "+1 week")}${step(DAYS_PER_MONTH, "+1 month")}${step(DAYS_PER_YEAR, "+1 year")}${step(-1, "−1 day")}</div>
    </section>`;
  }

  /** GM controls for how catalogue systems without lore are generated. */
  _generatorSection() {
    const g = this.store.generatorSettings;
    const range = (key, label, min, max, unit = "") =>
      `<label class="swgm-gen-row"><span>${label}</span><input type="range" data-gen="${key}" min="${min}" max="${max}" value="${g[key]}" data-unit="${unit}"><output data-gen-out="${key}">${g[key]}${unit}</output></label>`;
    return `<section class="swgm-section swgm-generator">
      <h3>Generated systems</h3>
      <p class="swgm-muted">Systems without written lore are generated from these settings. Featured systems and lore are unaffected.</p>
      ${range("planets", "Planets per system", 1, 8)}
      ${range("habitable", "Habitable main worlds", 0, 100, "%")}
      ${range("moons", "Moons", 0, 100, "%")}
      ${range("binary", "Binary stars", 0, 40, "%")}
      <label class="swgm-gen-row"><span>Settlement</span><select data-gen="settlement">${["sparse", "normal", "dense"]
        .map((v) => `<option value="${v}" ${g.settlement === v ? "selected" : ""}>${v[0].toUpperCase() + v.slice(1)}</option>`)
        .join("")}</select><output></output></label>
      <div class="swgm-row">
        <button type="button" class="swgm-btn swgm-gen-reroll" title="Generate every system again with a new seed">↻ Reroll galaxy</button>
        <button type="button" class="swgm-btn swgm-gen-defaults">Defaults</button>
      </div>
      <p class="swgm-muted">Seed ${g.seed}. Rerolling changes generated planets, so edits you made to a generated planet may end up on a different world.</p>
    </section>`;
  }

  /* ================= scenes and party ================= */

  _placeName(p) {
    const sys = this.store.system(p.systemId);
    const body = p.bodyId ? this.store.planetInfo(p.bodyId) : null;
    return body ? `${body.name}, ${sys?.name ?? ""} system` : `${sys?.name ?? "?"} system`;
  }

  /** Party location and attached Foundry scenes for a system (info = null) or a planet. */
  _scenesSection(targetId, info) {
    const s = this.store;
    const gm = s.isGM;
    const sys = this.system.system;
    const bodyId = info ? targetId : null;
    const party = s.party;
    const here = party && party.systemId === sys.id && (info ? party.bodyId === bodyId : !party.bodyId);
    const inSystem = party && party.systemId === sys.id && !here && !info && party.bodyId;
    const partyHtml = here
      ? `<p class="swgm-party-here">⚑ The party is ${info ? "on" : "in"} ${esc(info?.name ?? `the ${sys.name} system`)}.</p>`
      : inSystem
        ? `<p class="swgm-party-here">⚑ The party is on <button type="button" class="swgm-link" data-body="${esc(party.bodyId)}">${esc(s.planetInfo(party.bodyId)?.name ?? "a world here")}</button>.</p>`
        : "";
    if (!gm) return partyHtml ? `<section class="swgm-section">${partyHtml}</section>` : "";

    const attached = s.scenesFor(targetId);
    const available = s.listScenes().filter((sc) => !attached.some((a) => a.id === sc.id));
    return `
      <section class="swgm-section swgm-scenes" data-target="${esc(targetId)}">
        <h3>Party &amp; scenes <small class="swgm-gm-tag">GM only</small></h3>
        ${partyHtml}
        <div class="swgm-row">
          ${here
            ? `<button type="button" class="swgm-btn swgm-party-clear">Clear party location</button>`
            : `<button type="button" class="swgm-btn swgm-party-set">⚑ Party is ${info ? "on this world" : "in this system"}</button>`}
        </div>
        ${attached.length
          ? `<ul class="swgm-scene-list">${attached
              .map(
                (sc) => `<li data-scene="${esc(sc.id)}">
                  <span class="swgm-scene-name">${esc(sc.name)}${sc.missing ? ` <small>(deleted)</small>` : sc.active ? ` <small class="swgm-tag">active</small>` : ""}</span>
                  ${sc.missing ? "" : `<button type="button" class="swgm-link swgm-scene-view" title="Open this scene for you only">View</button>
                  <button type="button" class="swgm-link swgm-scene-activate" title="Activate for everyone and move the party marker here">Activate</button>`}
                  <button type="button" class="swgm-link swgm-scene-remove" title="Detach this scene">✕</button>
                </li>`
              )
              .join("")}</ul>`
          : `<p class="swgm-muted">No scenes attached yet.</p>`}
        ${s.hasScenes
          ? `<select class="swgm-scene-pick"><option value="">Attach a scene…</option>${available
              .map((sc) => `<option value="${esc(sc.id)}">${esc(sc.name)}</option>`)
              .join("")}</select>
             <p class="swgm-muted swgm-drop-hint">Or drag a scene from the Scenes directory onto this box.</p>`
          : `<p class="swgm-muted">Scenes can be attached when the map runs inside Foundry.</p>`}
      </section>`;
  }

  _bindScenes(panel, targetId, info) {
    const s = this.store;
    const sysId = this.system.system.id;
    const bodyId = info ? targetId : null;
    panel.querySelectorAll(".swgm-party-here [data-body]").forEach((b) => b.addEventListener("click", () => this.selectBody(b.dataset.body)));
    const box = panel.querySelector(".swgm-scenes");
    if (!box) return;
    const find = (id) => s.listScenes().find((sc) => sc.id === id);
    box.querySelector(".swgm-party-set")?.addEventListener("click", () => s.setParty(sysId, bodyId));
    box.querySelector(".swgm-party-clear")?.addEventListener("click", () => s.setParty(null));
    box.querySelector(".swgm-scene-pick")?.addEventListener("change", (ev) => {
      const sc = find(ev.target.value);
      if (sc) s.attachScene(targetId, sc);
    });
    box.querySelectorAll("[data-scene]").forEach((li) => {
      const id = li.dataset.scene;
      li.querySelector(".swgm-scene-view")?.addEventListener("click", () => s.adapter.viewScene?.(id));
      li.querySelector(".swgm-scene-activate")?.addEventListener("click", async () => {
        await s.adapter.activateScene?.(id);
        await s.setParty(sysId, bodyId);
      });
      li.querySelector(".swgm-scene-remove")?.addEventListener("click", () => s.detachScene(targetId, id));
    });
    // accept scenes dragged from Foundry's Scenes directory
    box.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      box.classList.add("swgm-drop");
    });
    box.addEventListener("dragleave", () => box.classList.remove("swgm-drop"));
    box.addEventListener("drop", (ev) => {
      ev.preventDefault();
      box.classList.remove("swgm-drop");
      let data = null;
      try {
        data = JSON.parse(ev.dataTransfer.getData("text/plain"));
      } catch {
        return;
      }
      if (data?.type !== "Scene") return;
      const id = data.id ?? String(data.uuid ?? "").split(".").pop();
      const sc = find(id);
      if (sc) s.attachScene(targetId, sc);
      else this._notify("That scene could not be found in this world.", "error");
    });
  }

  _confirm(message) {
    return this.options.confirm ? this.options.confirm(message) : window.confirm(message);
  }

  _notify(msg, level = "info") {
    if (this.options.notify) this.options.notify(msg, level);
    else console[level === "error" ? "error" : "log"](msg);
  }
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

