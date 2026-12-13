import { COMPOSITOR, createWindowState, read, type PointerMoveEvent, type WaylandWindow } from "shoji_wm";
import type { IpcServer } from "shoji_wm/ipc";
import { WINDOW_STATE_RECT, WINDOW_STATE_MINIMIZED, WINDOW_STATE_WORKSPACE_VISIBLE,
  WINDOW_STATE_FULLSCREEN, WINDOW_STATE_MAXIMIZED, WINDOW_STATE_ANIMATES_GAME, type HybridWindowManager } from "./window-manager";

// True while the character window is a card with its own background: it then stacks like any
// other window instead of staying above everything (read by compositorWindowZIndex in index.tsx).
export const WINDOW_STATE_ANIMATES_CARD = createWindowState<boolean>("animatesCard", { default: false });

type Rect = { x: number; y: number; width: number; height: number };
// Coarse outline of the visible character in window pixels: first/last opaque column per `band` rows.
type Shape = { revision: number; width: number; height: number; band: number; spans: number[] };
const MODES = ["transparent", "background", "pip", "enlarged", "holographic", "game"] as const;
type Mode = typeof MODES[number];
const NEAR = 28; // logical pixels around the visible character that still open her menu
const OVERLAY = "Animates Overlay: ";

export function registerAnimatesInput(ipc: IpcServer, wm: HybridWindowManager): void {
  let pointer: PointerMoveEvent | undefined;
  let shape: Shape | undefined, mode: Mode | undefined;
  let placement: { windowId: string; mode?: Mode; rect?: Rect; transparent?: Rect; until: number } | undefined;
  let lastTransparent: { windowId: string; rect: Rect } | undefined;
  let focus: { title: string; until: number } | undefined;
  let seen = 0, enabled = false, pttDown = false, key = "", requestedKey = "Alt_R", rightEnabled = false, wheelEnabled = false;
  let sequence = 0;
  const events: { seq: number; type: string; x: number; y: number; delta?: number }[] = [];
  const parked = (n: number) => `Super+Ctrl+Alt+Shift+F${25 + n}`;
  const pet = () => wm.listWindows().find(window =>
    ["AnimatesDesktop", "animates-desktop"].includes(window.appId() ?? "") &&
    window.state[WINDOW_STATE_WORKSPACE_VISIBLE]() && !window.state[WINDOW_STATE_MINIMIZED]());
  const alive = () => enabled && Date.now() - seen < 1500;
  function pttState(down: boolean) {
    pttDown = down;
    const base = key.split("+").at(-1)!;
    // Releasing PTT must work even if another modifier was pressed during recording.
    // Broad release bindings exist only for the duration of the hold.
    for (let mask = 0; mask < 16; mask++) {
      const modifiers = ["Ctrl", "Alt", "Shift", "Super"].filter((_, bit) => mask & (1 << bit));
      const shortcut = down ? [...modifiers, base].join("+") : `Super+Ctrl+Alt+Shift+F${mask + 1}`;
      COMPOSITOR.key.bind(`animates-ptt-up-${mask}`, shortcut, () => pttState(false), { on: "release" });
    }
  }
  function pttBinding(next: string) {
    if (key === next) return;
    key = next; pttState(false);
    // Explicit keysyms (Alt_R, Control_R...) are keys, unlike modifier-only tap bindings.
    const ownModifier = /Alt_[LR]$/.test(next) ? "Alt+" : /Control_[LR]$/.test(next) ? "Ctrl+" :
      /Shift_[LR]$/.test(next) ? "Shift+" : "";
    for (const [suffix, prefix] of [["plain", ""], ["modified", ownModifier]] as const) {
      const shortcut = suffix === "modified" && (!prefix || next.startsWith(prefix)) ? parked(4) : prefix + next;
      COMPOSITOR.key.bind(`animates-ptt-down-${suffix}`, shortcut, () => { if (alive() && !pttDown) pttState(true); });
    }
  }
  function push(type: string, delta?: number) {
    if (!alive() || !pointer) return;
    events.push({ seq: ++sequence, type, x: pointer.position.x, y: pointer.position.y, delta });
    if (events.length > 64) events.shift();
  }
  const rectOf = (window: WaylandWindow): Rect => {
    const rect = window.state[WINDOW_STATE_RECT]();
    return { x: read(rect.x), y: read(rect.y), width: read(rect.width), height: read(rect.height) };
  };
  function scenePlacement() {
    const windows = wm.listWindows().filter(window =>
      ["AnimatesDesktop", "animates-desktop"].includes(window.appId() ?? ""));
    if (windows.length !== 1) return { available: false, reason: windows.length ? "ambiguous-avatar-window" : "avatar-window-unavailable" };
    const window = windows[0]!;
    const outputs = COMPOSITOR.output.list.slice(0, 16).flatMap(name => {
      const output = COMPOSITOR.output.current[name];
      if (!output?.resolution || output.scale <= 0) return [];
      return [{ name, x: output.position.x, y: output.position.y,
        width: output.resolution.width / output.scale, height: output.resolution.height / output.scale,
        scale: output.scale }];
    });
    return { available: true, window_id: window.id, window: rectOf(window), outputs,
      workspace_visible: window.state[WINDOW_STATE_WORKSPACE_VISIBLE](),
      minimized: window.state[WINDOW_STATE_MINIMIZED](), fullscreen: window.state[WINDOW_STATE_FULLSCREEN](),
      maximized: window.state[WINDOW_STATE_MAXIMIZED](), captured_at_ms: Date.now() };
  }
  // The character's own menu belongs to her visible outline plus a small margin, never to the whole
  // transparent window: a right click farther away reaches the application underneath.
  function nearPet(window: WaylandWindow, onPet: boolean): boolean {
    const target = pointer?.target;
    if (!pointer || !target || target.kind === "layer") return false;
    if (onPet) return true;
    if (window.state[WINDOW_STATE_ANIMATES_GAME]()) return false;
    if (target.kind === "window" &&
        (wm.listWindows().find(other => other.id === target.windowId)?.title() ?? "").startsWith(OVERLAY)) return false;
    const rect = rectOf(window);
    // A player that sends no outline keeps the exact silhouette (the surface's own input region).
    if (!shape || rect.width <= 0 || rect.height <= 0) return false;
    const sx = shape.width / rect.width, sy = shape.height / rect.height;
    const x = (pointer.position.x - rect.x) * sx, y = (pointer.position.y - rect.y) * sy;
    const last = Math.min(shape.spans.length / 2 - 1, Math.floor((y + NEAR * sy) / shape.band));
    for (let band = Math.max(0, Math.floor((y - NEAR * sy) / shape.band)); band <= last; band++) {
      const from = shape.spans[band * 2]!, to = shape.spans[band * 2 + 1]!;
      if (from <= to && x >= from - NEAR * sx && x <= to + NEAR * sx) return true;
    }
    return false;
  }
  // Display modes of the original interface. The player switches camera, background and input (whole
  // window in modes with a background, the character's alpha otherwise); geometry is decided here because
  // X11 clients neither know nor control their real position. The overlay modes and pip stay above every
  // other window, fullscreen ones too; the background and holographic cards take part in the ordinary
  // window stack. Pip alone also stays with the user: see follow.
  //   transparent  the overlay as the player was given it; its geometry is kept and restored
  //   enlarged     the whole output, wide framing
  //   background   a 1:2 card with the scene background, 800 high
  //   holographic  a 2:3 card, 900 high
  //   pip          200x300 in the upper right corner of the usable area
  function modeRect(window: WaylandWindow, next: Mode, transparent: Rect | undefined): Rect | undefined {
    const current = rectOf(window);
    const centre = { x: current.x + current.width / 2, y: current.y + current.height / 2 };
    let name: string | undefined, area: Rect | undefined;
    for (const candidate of COMPOSITOR.output.list) {
      const output = COMPOSITOR.output.current[candidate];
      if (!output?.resolution || output.scale <= 0) continue;
      const rect = { x: output.position.x, y: output.position.y,
        width: output.resolution.width / output.scale, height: output.resolution.height / output.scale };
      if (!area || (centre.x >= rect.x && centre.x < rect.x + rect.width && centre.y >= rect.y && centre.y < rect.y + rect.height)) {
        const inside = !!area; name = candidate; area = rect;
        if (inside) break;
      }
    }
    if (!name || !area) return undefined;
    if (next === "transparent") return transparent ?? area;
    if (next === "enlarged" || next === "game") return area;
    const usable = COMPOSITOR.layer.usableArea(name) ?? area;
    if (next === "pip") return { x: usable.x + usable.width - 224, y: usable.y + 24, width: 200, height: 300 };
    const height = Math.min(next === "holographic" ? 900 : 800, usable.height);
    const width = Math.round(next === "holographic" ? height * 2 / 3 : height / 2);
    // The card appears where the character stood, on the bottom edge of the usable area.
    let anchor = centre.x;
    if (shape && current.width > 0) {
      let from = shape.width, to = -1;
      for (let index = 0; index < shape.spans.length; index += 2)
        if (shape.spans[index]! <= shape.spans[index + 1]!) { from = Math.min(from, shape.spans[index]!); to = Math.max(to, shape.spans[index + 1]!); }
      if (from <= to) anchor = current.x + (from + to) / 2 * current.width / shape.width;
    }
    return { x: Math.round(Math.max(usable.x, Math.min(anchor - width / 2, usable.x + usable.width - width))),
      y: Math.round(usable.y + usable.height - height), width, height };
  }
  // The knock on the glass: the player's camera comes close and her body runs down to the bottom edge
  // of her window. Where the user has left that edge above the bottom of the screen it would be a
  // straight cut across the desktop, so for the close-up the window is lowered until its edge is at
  // the bottom of its output - by the share the player asks for, 0..1, which follows its camera - and
  // put back as she leaves. Only the overlay is moved; a window the user takes hold of is theirs.
  let lowered: { windowId: string; from: number; by: number } | undefined;
  function lower(window: WaylandWindow | undefined, share: number) {
    if (lowered && (!window || window.id !== lowered.windowId || wm.isMovingWindow(window))) { lowered = undefined; return; }
    if (!window) return;
    const rect = rectOf(window);
    if (!lowered) {
      if (share <= 0 || mode !== "transparent" || window.state[WINDOW_STATE_FULLSCREEN]() || window.state[WINDOW_STATE_MAXIMIZED]()) return;
      const middle = rect.x + rect.width / 2;
      for (const name of COMPOSITOR.output.list) {
        const output = COMPOSITOR.output.current[name];
        if (!output?.resolution || output.scale <= 0) continue;
        const left = output.position.x, width = output.resolution.width / output.scale;
        const bottom = output.position.y + output.resolution.height / output.scale;
        if (middle < left || middle >= left + width || rect.y >= bottom) continue;
        const gap = Math.round(bottom - (rect.y + rect.height));
        if (gap > 2) lowered = { windowId: window.id, from: rect.y, by: gap };
        break;
      }
      if (!lowered) return;
    }
    const y = Math.round(lowered.from + lowered.by * Math.max(0, Math.min(1, share)));
    if (rect.y !== y) {
      window.state[WINDOW_STATE_RECT].set({ ...rect, y });
      wm.moveFloatingWindowTo(window, rect.x, y);
    }
    if (share <= 0) lowered = undefined;
  }
  function applyMode(window: WaylandWindow | undefined) {
    if (!window || !mode) return;
    if (placement?.windowId !== window.id) placement = { windowId: window.id, until: 0 };
    const card = mode === "background" || mode === "holographic";
    if (window.state[WINDOW_STATE_ANIMATES_CARD]() !== card) window.state[WINDOW_STATE_ANIMATES_CARD].set(card);
    // Both the transparent stage and the game cover the output. Only the game
    // asks for native fullscreen. Support players predating the game mode bit.
    const game = mode === "game" || (mode === "enlarged" && window.isFullscreen());
    if (window.state[WINDOW_STATE_ANIMATES_GAME]() !== game) {
      window.state[WINDOW_STATE_ANIMATES_GAME].set(game);
      if (game && !window.isFocused()) window.focus();
    }
    if (placement.mode !== mode) {
      if (placement.mode === "transparent") placement.transparent = rectOf(window);
      const freshTransparent = placement.mode === undefined && mode === "transparent";
      const previous = lastTransparent?.windowId !== window.id ? lastTransparent?.rect : undefined;
      const onOutput = previous && COMPOSITOR.output.list.some(name => {
        const output = COMPOSITOR.output.current[name];
        if (!output?.resolution || output.scale <= 0) return false;
        const { x, y } = output.position;
        return Math.min(previous.x + previous.width, x + output.resolution.width / output.scale) - Math.max(previous.x, x) >= 48 &&
          Math.min(previous.y + previous.height, y + output.resolution.height / output.scale) - Math.max(previous.y, y) >= 48;
      });
      const next = freshTransparent ? (onOutput ? previous : undefined) : modeRect(window, mode, placement.transparent);
      const now = rectOf(window);
      placement.rect = !freshTransparent && placement.mode === undefined && next && now.width === next.width && now.height === next.height ? undefined : next;
      placement.mode = mode; placement.until = Date.now() + 1500;
    }
    // The mode's rectangle is set once, on the switch. As soon as it holds, the user takes the window,
    // or toggles fullscreen/maximize, the window is theirs to move: nothing here pulls it back.
    if (!placement.until) {
      if (mode === "transparent" && !lowered && !wm.isMovingWindow(window) &&
          !window.state[WINDOW_STATE_FULLSCREEN]() && !window.state[WINDOW_STATE_MAXIMIZED]()) {
        const rect = rectOf(window);
        if (rect.width >= 48 && rect.height >= 48) lastTransparent = { windowId: window.id, rect };
      }
      return;
    }
    const wanted = placement.rect, rect = rectOf(window);
    if (!wanted || Date.now() > placement.until || wm.isMovingWindow(window) ||
        window.state[WINDOW_STATE_FULLSCREEN]() || window.state[WINDOW_STATE_MAXIMIZED]() ||
        (rect.x === wanted.x && rect.y === wanted.y && rect.width === wanted.width && rect.height === wanted.height)) {
      placement.until = 0;
      return;
    }
    window.state[WINDOW_STATE_RECT].set({ ...wanted });
    wm.moveFloatingWindowTo(window, wanted.x, wanted.y);
  }
  // The portrait in the corner is there on every desktop of its output: when the user switches
  // desktops it is carried along, like a window being dragged, and keeps the place the user gave it.
  // It never changes output. No other mode does this - the character then lives on the desktop she
  // was put on.
  function follow() {
    if (mode !== "pip" || !alive()) return;
    const window = wm.listWindows().find(candidate =>
      ["AnimatesDesktop", "animates-desktop"].includes(candidate.appId() ?? "") && !candidate.state[WINDOW_STATE_MINIMIZED]());
    if (window) wm.bringFloatingWindowToActiveWorkspace(window);
  }
  // ShojiWM refuses a client's own activation request; her interface host asks here for the one overlay
  // that needs the keyboard (text input, menu). A window still being mapped is granted focus when it appears.
  function grantFocus() {
    if (!focus) return;
    const request = focus;
    const window = alive() ? wm.listWindows().find(candidate => candidate.title() === request.title &&
      !candidate.state[WINDOW_STATE_MINIMIZED]()) : undefined;
    if (window) { focus = undefined; window.focus(); }
    else if (Date.now() > request.until) focus = undefined;
    else setTimeout(grantFocus, 30);
  }
  function bindings() {
    follow();
    const window = alive() ? pet() : undefined;
    pttBinding(window ? requestedKey : parked(3));
    applyMode(window);
    // Only the model surface owns the wheel. Transparent pixels retain the underlying application's scroll.
    const onPet = !!window && pointer?.target.kind === "window" && pointer.target.windowId === window.id;
    const near = !!window && nearPet(window, onPet);
    if (near !== rightEnabled) {
      rightEnabled = near;
      COMPOSITOR.key.bind("animates-menu", near ? "MouseRight" : parked(0), () => push("menu"));
    }
    if (onPet !== wheelEnabled) {
      wheelEnabled = onPet;
      COMPOSITOR.key.bind("animates-grow", onPet ? "WheelScrollUp" : parked(1), () => push("wheel", 1));
      COMPOSITOR.key.bind("animates-shrink", onPet ? "WheelScrollDown" : parked(2), () => push("wheel", -1));
    }
  }
  COMPOSITOR.event.onPointerMove(event => { pointer = event; bindings(); });
  const timer = setInterval(() => {
    if (!alive() && pttDown) pttState(false);
    // A player that went away mid-knock leaves its window where the user had it.
    if (!alive() && lowered) lower(wm.listWindows().find(window => window.id === lowered!.windowId), 0);
    bindings();
  }, 200);
  COMPOSITOR.onEnable(event => { lastTransparent = event.restore<typeof lastTransparent>("animates-transparent-rect"); });
  COMPOSITOR.onDisable(event => {
    clearInterval(timer);
    if (lastTransparent) event.persist("animates-transparent-rect", lastTransparent);
  });
  const whole = (value: unknown, least: number, most: number): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= least && value <= most;
  ipc.handle("animates.focus", raw => {
    const surface = (raw as { surface?: unknown } | undefined)?.surface;
    if (typeof surface !== "string" || !/^[a-z-]{1,40}$/.test(surface)) throw new TypeError("Invalid Ani focus request");
    const pending = !!focus;
    focus = { title: OVERLAY + surface, until: Date.now() + 600 };
    if (!pending) grantFocus();
    return true;
  });
  // The player drags its own window by the character's torso: like mateengine.move, the window
  // manager moves it, so it follows the pointer over every output. Global logical pixels.
  ipc.handle("animates.move", raw => {
    const request = raw as { x?: unknown; y?: unknown } | undefined;
    if (typeof request?.x !== "number" || typeof request.y !== "number" ||
        !Number.isFinite(request.x) || !Number.isFinite(request.y)) throw new TypeError("animates.move requires finite x and y");
    const window = alive() ? pet() : undefined;
    if (window) wm.moveFloatingWindowTo(window, Math.round(request.x), Math.round(request.y));
    return true;
  });
  ipc.handle("animates.input", raw => {
    const request = raw as { enabled?: unknown; key?: unknown; after?: unknown; mode?: unknown; shape?: Partial<Shape>; lower?: unknown };
    if (typeof request?.enabled !== "boolean" || typeof request.key !== "string" ||
        request.key.length > 64 || !/^[A-Za-z0-9_+]+$/.test(request.key) ||
        typeof request.after !== "number" || !Number.isSafeInteger(request.after) || request.after < 0) throw new TypeError("Invalid Ani input request");
    seen = Date.now(); enabled = request.enabled;
    requestedKey = request.key;
    // Older players send neither field: the mode is then left alone and the menu keeps the exact silhouette.
    if (MODES.includes(request.mode as Mode)) mode = request.mode as Mode;
    const outline = request.shape;
    if (outline && whole(outline.revision, 0, 2 ** 31) && whole(outline.width, 1, 8192) && whole(outline.height, 1, 8192) &&
        whole(outline.band, 4, 256) && Array.isArray(outline.spans) && outline.spans.length <= 1024 &&
        outline.spans.length % 2 === 0 && outline.spans.every(value => whole(value, -1, 8192))) shape = outline as Shape;
    bindings();
    // Older players send no "lower": the window is then never moved for the knock.
    const share = typeof request.lower === "number" && Number.isFinite(request.lower) ? request.lower : 0;
    if (share > 0 || lowered) lower(alive() ? pet() : undefined, share);
    return { pttDown: alive() && pttDown, sequence, shape: shape?.revision ?? -1,
      events: events.filter(event => event.seq > Number(request.after)), scene: scenePlacement() };
  });
}
