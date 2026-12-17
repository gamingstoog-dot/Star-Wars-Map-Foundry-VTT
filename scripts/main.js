/**
 * Foundry VTT entry point. Everything game-system specific is avoided: the map
 * only uses core settings, sockets, scene controls and keybindings, which are
 * stable across Foundry v11, v12 and v13.
 */
import { DataStore } from "./core/data-store.js";
import { GalaxyMapWindow } from "./ui/map-window.js";

const MODULE_ID = "star-wars-galaxy-map";
const SOCKET = `module.${MODULE_ID}`;
const BASE = new URL("../", import.meta.url).href;

let store = null;
let storePromise = null;
let win = null;

const adapter = {
  get isGM() {
    return game.user?.isGM ?? false;
  },
  get showHooksToPlayers() {
    return game.settings.get(MODULE_ID, "showHooksToPlayers");
  },
  loadState() {
    return game.settings.get(MODULE_ID, "state") ?? {};
  },
  saveState(state) {
    return game.settings.set(MODULE_ID, "state", state);
  },
  listScenes() {
    return (game.scenes?.contents ?? [])
      .map((s) => ({ id: s.id, name: s.name, active: s.active }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  viewScene(id) {
    return game.scenes?.get(id)?.view();
  },
  activateScene(id) {
    return game.scenes?.get(id)?.activate();
  }
};

function getStore() {
  storePromise ??= new DataStore({ basePath: BASE, adapter })
    .init()
    .then((s) => (store = s))
    .catch((err) => {
      storePromise = null;
      console.error(err);
      ui.notifications?.error(`Galaxy Map failed to load its data: ${err.message}`);
      throw err;
    });
  return storePromise;
}

async function open(view = null) {
  const s = await getStore();
  if (!win?.isOpen) {
    win = new GalaxyMapWindow(s, {
      title: "Galaxy Map",
      onShare: showToPlayers,
      onClose: () => (win = null),
      notify: (msg, level) => ui.notifications?.[level === "error" ? "error" : "info"](msg)
    });
    win.open(document.body);
  }
  win.bringToFront();
  if (view) win.applyViewState(view);
  return win;
}

function close() {
  win?.close();
}

async function toggle() {
  if (win?.isOpen) close();
  else await open();
}

function showToPlayers(view) {
  if (!game.user.isGM) return;
  game.socket.emit(SOCKET, { action: "show", view: view ?? win?.viewState() ?? null });
  ui.notifications?.info("Galaxy map shown to all connected players.");
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "state", {
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: () => store?.reloadState()
  });
  game.settings.register(MODULE_ID, "showHooksToPlayers", {
    name: "Show plot hooks to players",
    hint: "When off, plot hooks and GM notes are only visible to the GM.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => store?.reloadState()
  });
  game.settings.register(MODULE_ID, "playerButton", {
    name: "Players can open the map",
    hint: "Adds the Galaxy Map button to the token controls for players as well as the GM.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true
  });
  game.keybindings?.register(MODULE_ID, "toggle", {
    name: "Open or close the Galaxy Map",
    editable: [],
    onDown: () => {
      toggle();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET, (msg) => {
    if (msg?.action === "show") open(msg.view);
  });
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = { open, close, toggle, showToPlayers, getStore };
  // keep scene names and "active" tags in the map current
  for (const hook of ["createScene", "updateScene", "deleteScene"]) Hooks.on(hook, () => store?._changed());
});

Hooks.on("getSceneControlButtons", (controls) => {
  const visible = game.user?.isGM || game.settings.get(MODULE_ID, "playerButton");
  if (!visible) return;
  const base = { name: MODULE_ID, title: "Galaxy Map", icon: "fas fa-globe", button: true, visible: true };
  if (Array.isArray(controls)) {
    // Foundry v11 / v12
    const tokens = controls.find((c) => c.name === "token");
    tokens?.tools.push({ ...base, onClick: () => toggle() });
  } else {
    // Foundry v13+: controls and tools are keyed records and use onChange
    const tokens = controls.tokens ?? controls.token;
    if (tokens) tokens.tools[MODULE_ID] = { ...base, order: Object.keys(tokens.tools).length, onChange: () => toggle() };
  }
});
