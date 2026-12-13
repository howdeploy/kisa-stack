import { outputSnapshot } from "../output-snapshot";
import {
  COMPOSITOR, animationVariable, createAnimationController, effect, signal,
  compileOverlayEffect, shaderInput, loadShader, uniformArray,
  type OverlayEffectHandle,
} from "shoji_wm";

// Legacy Quickshell SnowLayer flag — the new snow runs as a zero-capture compositor overlay.
export const SNOW_ENABLED = false;

const SHADER = loadShader("./src/effect/snow.frag");
const CLOCK = animationVariable("snow.phase");
const FLOOR_BINS = 32;
const MAX_WINDOWS = 8;
const CAP_SEGMENTS = 8;
const MAX_PUFFS = 32;
const STEP_INTERVAL_MS = 32;
const SCENE_REFRESH_MS = 120;

// Equilibrium parameters: snow visually builds up & blows away while staying low and unobtrusive.
const FLOOR_TARGET_PX = 16.5;
const FLOOR_MAX_PX = 25.0;
const CAP_TARGET_PX = 10.5;
const CAP_MAX_PX = 13.5;

export interface SnowWindowInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnowSceneSnapshot {
  extent: [number, number];
  fullscreen: boolean;
  windows: SnowWindowInfo[];
}

export type SnowSceneProvider = (outputName: string) => SnowSceneSnapshot | null;

type Vec4 = [number, number, number, number];

interface SnowPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  flutterPhase: number;
  gravity: number;
  sourceWindowId: string | null; // avoid immediately re-landing on the same window that shed it
}

interface TrackedWindow {
  x: number;
  y: number;
  width: number;
  height: number;
  caps: number[]; // length CAP_SEGMENTS
  shedCooldown: number;
}

interface OutputSnowState {
  extent: [number, number];
  floor: number[]; // length FLOOR_BINS
  windows: Map<string, TrackedWindow>;
  puffs: SnowPuff[];
  pointerX: number;
  pointerY: number;
  pointerVx: number;
  pointerVy: number;
  opacity: number;
  // Plain JS frame buffers read atomically on a single per-frame signal tick
  winCount: number;
  puffCount: number;
  winRects: Vec4[];
  winCap0: Vec4[];
  winCap1: Vec4[];
  floorPacked: Vec4[];
  puffVecs: Vec4[];
  cachedScene: SnowSceneSnapshot | null;
  lastSceneAt: number;
  // Single reactive trigger per output so overlay.ts fires updateOverlay ONCE per frame
  sFrame: ReturnType<typeof signal<number>>;
}

const enabled = signal(false);
const animation = createAnimationController(() => {});
const clockPhase = animation.variable(CLOCK);
const outputs = new Map<string, OutputSnowState>();
const draggingWindows = new Set<string>();

let sceneProvider: SnowSceneProvider = () => null;
let lastTickMs = 0;
let simTime = 0;
let currentWind = 0;
let currentGust = 0;
let scrollX = 0;
let scrollY = 0;
let gustTimer = 5.0;
let gustPhase = 0;
let gustDuration = 5.0;
let gustDir = 1;

function zeroVec4List(count: number): Vec4[] {
  return Array.from({ length: count }, (): Vec4 => [0, 0, 0, 0]);
}

function packVec4(values: number[], vecCount: number): Vec4[] {
  const out: Vec4[] = [];
  for (let i = 0; i < vecCount; i++) {
    const k = i * 4;
    out.push([
      values[k] ?? 0,
      values[k + 1] ?? 0,
      values[k + 2] ?? 0,
      values[k + 3] ?? 0,
    ]);
  }
  return out;
}

function createOutputState(extent: [number, number]): OutputSnowState {
  // Light initial dusting so the drift is visible right away and builds up naturally.
  const floor = Array.from({ length: FLOOR_BINS }, (_, i) => {
    const u = i / (FLOOR_BINS - 1);
    return 6.5 + 3.0 * Math.sin(u * Math.PI * 2.5 + 0.6) + 1.4 * Math.sin(u * Math.PI * 6.0);
  });
  return {
    extent,
    floor,
    windows: new Map(),
    puffs: [],
    pointerX: -1000,
    pointerY: -1000,
    pointerVx: 0,
    pointerVy: 0,
    opacity: 1,
    winCount: 0,
    puffCount: 0,
    winRects: zeroVec4List(MAX_WINDOWS),
    winCap0: zeroVec4List(MAX_WINDOWS),
    winCap1: zeroVec4List(MAX_WINDOWS),
    floorPacked: packVec4(floor, FLOOR_BINS / 4),
    puffVecs: zeroVec4List(MAX_PUFFS),
    cachedScene: null,
    lastSceneAt: 0,
    sFrame: signal(0),
  };
}

function getOutputState(name: string, extent?: [number, number]): OutputSnowState {
  let state = outputs.get(name);
  if (!state) {
    const info = outputSnapshot()[name];
    const resolved: [number, number] = extent ?? (
      info?.resolution && info.scale > 0
        ? [info.resolution.width / info.scale, info.resolution.height / info.scale]
        : [1920, 1080]
    );
    state = createOutputState(resolved);
    outputs.set(name, state);
  } else if (extent) {
    state.extent = extent;
  }
  return state;
}

function spawnPuff(
  state: OutputSnowState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  radius: number,
  sourceWindowId: string | null = null,
  gravity = 135,
  maxLife = 4.2,
): void {
  if (state.puffs.length >= MAX_PUFFS) {
    let oldest = 0;
    for (let i = 1; i < state.puffs.length; i++) {
      if (state.puffs[i].life > state.puffs[oldest].life) oldest = i;
    }
    state.puffs.splice(oldest, 1);
  }
  state.puffs.push({
    x: x + (Math.random() - 0.5) * 16,
    y: y + (Math.random() - 0.5) * 6,
    vx: vx + (Math.random() - 0.5) * 55,
    vy: vy + (Math.random() - 0.4) * 32,
    radius: Math.max(7.0, Math.min(16.0, radius)),
    life: 0,
    maxLife: maxLife * (0.75 + Math.random() * 0.5),
    flutterPhase: Math.random() * Math.PI * 2,
    gravity,
    sourceWindowId,
  });
}

function isOccluded(x: number, y: number, higherWindows: SnowWindowInfo[]): boolean {
  for (const w of higherWindows) {
    if (x >= w.x && x <= w.x + w.width && y >= w.y && y <= w.y + w.height) return true;
  }
  return false;
}

function stepOutput(
  name: string,
  state: OutputSnowState,
  dt: number,
  wind: number,
  gust: number,
  now = Date.now(),
): void {
  if (!state.cachedScene || now - state.lastSceneAt >= SCENE_REFRESH_MS) {
    state.cachedScene = sceneProvider(name);
    state.lastSceneAt = now;
  }
  const scene = state.cachedScene;
  if (scene) state.extent = scene.extent;
  const [W, H] = state.extent;
  const targetOpacity = scene?.fullscreen ? 0 : 1;
  state.opacity += (targetOpacity - state.opacity) * Math.min(1, dt * 4.5);

  const velDecay = Math.exp(-dt * 9.0);
  state.pointerVx *= velDecay;
  state.pointerVy *= velDecay;

  if (scene?.fullscreen && state.opacity < 0.01) {
    if (state.opacity !== 0) {
      state.opacity = 0;
      state.sFrame.value = state.sFrame.peek() + 1;
    }
    return;
  }

  const visible = (scene?.windows ?? []).slice(0, MAX_WINDOWS);
  const seenIds = new Set<string>();

  // 1. Track windows: velocity-based shedding on move/resize + accumulation on exposed segments.
  for (let wi = 0; wi < visible.length; wi++) {
    const win = visible[wi];
    seenIds.add(win.id);
    const higher = visible.slice(0, wi);
    let tracked = state.windows.get(win.id);
    if (!tracked) {
      tracked = {
        x: win.x, y: win.y, width: win.width, height: win.height,
        caps: Array.from({ length: CAP_SEGMENTS }, (_, s) => 3.2 + 1.1 * Math.sin(s * 1.3 + wi)),
        shedCooldown: 0,
      };
      state.windows.set(win.id, tracked);
    } else {
      tracked.shedCooldown = Math.max(0, tracked.shedCooldown - dt);
      const dx = win.x - tracked.x;
      const dy = win.y - tracked.y;
      const dw = win.width - tracked.width;
      const moveDist = Math.hypot(dx, dy) + Math.abs(dw) * 0.4;
      const speed = moveDist / Math.max(dt, 0.004); // px/s — independent of monitor refresh rate!

      if (speed > 45.0) {
        const winVx = dx / Math.max(dt, 0.004);
        const winVy = dy / Math.max(dt, 0.004);
        // Stronger shedding when moving fast or dropping downward (snow stays behind in air!).
        const downBonus = winVy > 40 ? Math.min(2.2, 1.0 + winVy / 350) : 1.0;
        const shedRate = Math.min(0.92, (speed / 260.0) * downBonus * dt * 3.8);

        // Shift remaining snow slightly opposite to horizontal motion (inertia).
        if (Math.abs(winVx) > 80) {
          const shiftDir = winVx > 0 ? -1 : 1; // moving right pushes snow left
          const shiftFrac = Math.min(0.28, Math.abs(winVx) / 1400 * dt * 12);
          const before = tracked.caps.slice();
          for (let s = 0; s < CAP_SEGMENTS; s++) {
            const fromIdx = s - shiftDir;
            const donor = fromIdx >= 0 && fromIdx < CAP_SEGMENTS ? before[fromIdx] : 0;
            tracked.caps[s] = before[s] * (1 - shiftFrac) + donor * shiftFrac;
          }
        }

        let spawned = 0;
        for (let s = 0; s < CAP_SEGMENTS; s++) {
          const h = tracked.caps[s];
          if (h <= 0.4) continue;
          const lost = h * shedRate;
          tracked.caps[s] = Math.max(0, h - lost);
          if (tracked.shedCooldown <= 0 && lost > 0.14 && spawned < 3 && Math.random() < 0.72) {
            // Spawn at the window's OLD top edge so snow visibly detaches and rains behind it!
            const segX = tracked.x + ((s + 0.5) / CAP_SEGMENTS) * tracked.width;
            const throwVx = -Math.max(-240, Math.min(240, winVx * 0.22)) + wind * 55;
            const throwVy = winVy > 50 ? 15 : -25 - Math.min(60, speed * 0.08);
            spawnPuff(state, segX, tracked.y - h * 0.3, throwVx, throwVy, 8.5 + h * 0.55, win.id);
            spawned++;
          }
        }
        if (spawned > 0) tracked.shedCooldown = 0.045;
      }

      tracked.x = win.x;
      tracked.y = win.y;
      tracked.width = win.width;
      tracked.height = win.height;
    }

    for (let s = 0; s < CAP_SEGMENTS; s++) {
      const segX = win.x + ((s + 0.5) / CAP_SEGMENTS) * win.width;
      const exposed = win.y > 4 && !isOccluded(segX, win.y - 1, higher);
      let h = tracked.caps[s];
      if (exposed) {
        const organicTarget = CAP_TARGET_PX + 1.8 * Math.sin(s * 1.15 + wi * 2.3);
        const room = Math.max(0, 1 - h / organicTarget);
        h += (0.52 * room + 0.035) * dt;
      }
      if (h > 5.5) {
        const excess = h - 5.5;
        const erode = excess * (0.045 + 0.24 * gust) * dt;
        if (gust > 0.38 && erode > 0.025 && Math.random() < dt * 1.1) {
          spawnPuff(state, segX, win.y - h * 0.5, wind * 155, -18, 7.5 + excess * 0.4, win.id, 95, 2.8);
        }
        h = Math.max(0, h - erode);
      }
      tracked.caps[s] = Math.min(CAP_MAX_PX, h);
    }

    const prev = tracked.caps.slice();
    for (let s = 0; s < CAP_SEGMENTS; s++) {
      const left = prev[Math.max(0, s - 1)];
      const right = prev[Math.min(CAP_SEGMENTS - 1, s + 1)];
      tracked.caps[s] = prev[s] + ((left + right) * 0.5 - prev[s]) * Math.min(0.18, dt * 0.6);
    }
  }

  // 2. Closed / minimized / off-workspace windows drop their entire snowcaps visibly!
  for (const [id, tracked] of state.windows) {
    if (seenIds.has(id)) continue;
    for (let s = 0; s < CAP_SEGMENTS; s++) {
      const h = tracked.caps[s];
      if (h > 1.0) {
        const segX = tracked.x + ((s + 0.5) / CAP_SEGMENTS) * tracked.width;
        spawnPuff(state, segX, tracked.y, wind * 65, 10 + Math.random() * 35, 9.0 + h * 0.55, null);
      }
    }
    state.windows.delete(id);
  }

  // 3. Advance falling/brushed/wind-blown snow clusters with gentle flutter & window/floor landing.
  for (let i = state.puffs.length - 1; i >= 0; i--) {
    const puff = state.puffs[i];
    const prevY = puff.y;
    puff.life += dt;

    // Air drag toward wind velocity + organic horizontal flutter so falling looks snowy, not stony.
    const flutter = Math.sin(puff.life * 5.2 + puff.flutterPhase) * 34;
    const targetVx = wind * 115 + flutter;
    puff.vx += (targetVx - puff.vx) * Math.min(1, dt * 2.1);
    puff.vy += puff.gravity * dt;
    puff.vy = Math.min(puff.vy, 145);
    puff.x += puff.vx * dt;
    puff.y += puff.vy * dt;

    // Can land on a lower window's top edge after falling slightly (life > 0.2s)!
    let landed = false;
    if (puff.vy > 10 && puff.life > 0.2) {
      for (const win of visible) {
        if (win.id === puff.sourceWindowId && puff.life < 0.7) continue;
        if (puff.x >= win.x + 8 && puff.x <= win.x + win.width - 8
            && prevY <= win.y + 4 && puff.y >= win.y - 3) {
          const tracked = state.windows.get(win.id);
          if (tracked) {
            const seg = Math.max(0, Math.min(CAP_SEGMENTS - 1,
              Math.floor(((puff.x - win.x) / Math.max(win.width, 1)) * CAP_SEGMENTS)));
            tracked.caps[seg] = Math.min(CAP_MAX_PX, tracked.caps[seg] + puff.radius * 0.14);
          }
          state.puffs.splice(i, 1);
          landed = true;
          break;
        }
      }
    }
    if (landed) continue;

    // Land on bottom monitor snowbank
    const binF = (puff.x / Math.max(W, 1)) * (FLOOR_BINS - 1);
    const bin = Math.max(0, Math.min(FLOOR_BINS - 1, Math.round(binF)));
    const floorY = H - state.floor[bin];
    if (puff.vy > 0 && puff.y >= floorY) {
      state.floor[bin] = Math.min(FLOOR_MAX_PX, state.floor[bin] + puff.radius * 0.15);
      state.puffs.splice(i, 1);
      continue;
    }

    if (puff.life >= puff.maxLife || puff.x < -60 || puff.x > W + 60 || puff.y > H + 30) {
      state.puffs.splice(i, 1);
    }
  }

  // 4. Bottom-of-monitor snowbank: organic accumulation + wind erosion & visible wind-lifted puffs!
  const floorPrev = state.floor.slice();
  const blowStep = wind * (0.4 + 2.1 * gust) * dt;
  for (let i = 0; i < FLOOR_BINS; i++) {
    const u = i / (FLOOR_BINS - 1);
    let h = floorPrev[i];

    const target = FLOOR_TARGET_PX
      + 3.2 * Math.sin(u * Math.PI * 2.2 + 0.5)
      + 1.6 * Math.cos(u * Math.PI * 5.0 - 0.3);
    const room = Math.max(0, 1 - h / target);
    h += (0.48 * room + 0.04) * dt;

    if (h > 6.5) {
      const excess = h - 6.5;
      const shear = excess * (0.032 + 0.21 * gust) * dt;
      h -= shear;
      // Visually peel powdery puffs off tall crests during wind gusts and sweep them downwind!
      if (gust > 0.32 && h > 9.5 && Math.random() < dt * gust * 0.85) {
        const bx = u * W;
        const dir = wind >= 0 ? 1 : -1;
        spawnPuff(
          state,
          bx,
          H - h - 2,
          dir * (190 + gust * 180),
          -28 - Math.random() * 34,
          8.0 + Math.random() * 4.5,
          null,
          48, // low gravity so windblown snow skims low along the bottom!
          2.2,
        );
      }
    }

    const upwind = blowStep >= 0
      ? (i > 0 ? floorPrev[i - 1] : 0)
      : (i < FLOOR_BINS - 1 ? floorPrev[i + 1] : 0);
    const advect = Math.min(0.24, Math.abs(blowStep) * 0.28);
    h += (upwind - floorPrev[i]) * advect * 0.55;

    const left = floorPrev[Math.max(0, i - 1)];
    const right = floorPrev[Math.min(FLOOR_BINS - 1, i + 1)];
    h += ((left + right) * 0.5 - floorPrev[i]) * Math.min(0.2, dt * 0.55);

    state.floor[i] = Math.max(0, Math.min(FLOOR_MAX_PX, h));
  }

  // 5. Pack plain frame arrays, then fire ONE signal write for the entire overlay update.
  state.winCount = visible.length;
  for (let i = 0; i < MAX_WINDOWS; i++) {
    const win = visible[i];
    if (win) {
      const caps = draggingWindows.has(win.id)
        ? [0, 0, 0, 0, 0, 0, 0, 0]
        : (state.windows.get(win.id)?.caps ?? [0, 0, 0, 0, 0, 0, 0, 0]);
      state.winRects[i] = [win.x, win.y, win.width, win.height];
      state.winCap0[i] = [caps[0], caps[1], caps[2], caps[3]];
      state.winCap1[i] = [caps[4], caps[5], caps[6], caps[7]];
    } else {
      state.winRects[i] = [0, 0, 0, 0];
      state.winCap0[i] = [0, 0, 0, 0];
      state.winCap1[i] = [0, 0, 0, 0];
    }
  }
  state.puffCount = Math.min(MAX_PUFFS, state.puffs.length);
  for (let i = 0; i < MAX_PUFFS; i++) {
    const puff = state.puffs[i];
    if (puff) {
      const t = puff.life / puff.maxLife;
      const fadeIn = Math.min(1, puff.life / 0.08);
      const fadeOut = 1 - Math.pow(Math.max(0, t), 2.0);
      state.puffVecs[i] = [puff.x, puff.y, puff.radius, Math.max(0, fadeIn * fadeOut)];
    } else {
      state.puffVecs[i] = [0, 0, 0, 0];
    }
  }
  state.floorPacked = packVec4(state.floor, FLOOR_BINS / 4);
  state.sFrame.value = state.sFrame.peek() + 1;
}

// Use effect() rather than .subscribe() because animation.variable() returns a lazy ComputedSignal
// that only tracks the animation progress after being read inside an active computation.
effect(() => {
  clockPhase();
  if (!enabled()) return;
  const now = Date.now();
  if (lastTickMs === 0) {
    lastTickMs = now;
    return;
  }
  const elapsedMs = now - lastTickMs;
  if (elapsedMs < STEP_INTERVAL_MS) return;
  const dt = Math.min(0.08, Math.max(0.001, elapsedMs / 1000));
  lastTickMs = now;
  simTime += dt;

  // Periodic wind gusts visibly sweep snow off the floor drift and tilt falling snow.
  gustTimer -= dt;
  let gust = 0;
  if (gustTimer <= 0) {
    gustPhase += dt / gustDuration;
    if (gustPhase >= 1) {
      gustPhase = 0;
      gustDuration = 4.2 + Math.random() * 3.5;
      gustTimer = 8.0 + Math.random() * 10.0;
      gustDir = Math.random() < 0.72 ? 1 : -1;
    } else {
      gust = Math.sin(gustPhase * Math.PI);
      gust = gust * gust;
    }
  }

  const baseWind = 0.28 * Math.sin(simTime * 0.21) + 0.14 * Math.sin(simTime * 0.53 + 1.2);
  currentWind = Math.max(-1.2, Math.min(1.2, baseWind + gustDir * gust * 0.95));
  currentGust = gust;

  // Integrate displacement (never wind * time) so gusts cannot teleport flakes.
  scrollX = (scrollX + currentWind * 58.0 * dt) % 100000;
  scrollY = (scrollY + (56.0 + gust * 14.0) * dt) % 100000;

  for (const [name, state] of outputs) {
    if (!COMPOSITOR.output.list.includes(name)) {
      outputs.delete(name);
    } else {
      stepOutput(name, state, dt, currentWind, currentGust, now);
    }
  }
});

export function configureSnowScene(provider: SnowSceneProvider): void {
  sceneProvider = provider;
}

export function isSnowEnabled(): boolean {
  return enabled.peek();
}

export function setSnowWindowDragging(windowId: string, dragging: boolean): void {
  const had = draggingWindows.has(windowId);
  if (had === dragging) return;
  if (dragging) draggingWindows.add(windowId);
  else draggingWindows.delete(windowId);
  if (!enabled.peek()) return;
  for (const state of outputs.values()) {
    state.cachedScene = null;
    state.lastSceneAt = 0;
  }
  lastTickMs = Date.now() - STEP_INTERVAL_MS;
}

export function getWindowSnowCaps(windowId: string): [Vec4, Vec4] | null {
  if (!enabled.peek()) return null;
  for (const state of outputs.values()) {
    const tracked = state.windows.get(windowId);
    if (!tracked) continue;
    let maxH = 0;
    for (let s = 0; s < CAP_SEGMENTS; s++) {
      if (tracked.caps[s] > maxH) maxH = tracked.caps[s];
    }
    if (maxH <= 0.25) return null;
    const c = tracked.caps;
    return [
      [c[0], c[1], c[2], c[3]],
      [c[4], c[5], c[6], c[7]],
    ];
  }
  return null;
}

export function setSnowEnabled(value: boolean): void {
  if (enabled.peek() === value) return;
  enabled.value = value;
  if (value) {
    lastTickMs = Date.now();
    animation.start(CLOCK, { from: 0, to: 1, duration: 60_000, repeat: "loop" });
  } else {
    animation.stop(CLOCK);
    outputs.clear();
  }
}

export function snowPointerMove(outputName: string, globalX: number, globalY: number): void {
  if (!enabled.peek()) return;
  const info = outputSnapshot()[outputName];
  if (!info?.resolution || info.scale <= 0) return;
  const state = outputs.get(outputName);
  if (!state) return;

  const lx = globalX - info.position.x;
  const ly = globalY - info.position.y;
  const dx = state.pointerX > -500 ? lx - state.pointerX : 0;
  const dy = state.pointerY > -500 ? ly - state.pointerY : 0;
  const speed = Math.hypot(dx, dy);

  state.pointerX = lx;
  state.pointerY = ly;
  state.pointerVx = Math.max(-600, Math.min(600, dx * 28));
  state.pointerVy = Math.max(-600, Math.min(600, dy * 28));

  if (speed < 1.0) return;
  const strength = Math.min(1.0, 0.30 + speed / 22.0);
  const [W, H] = state.extent;

  // Brush snowcaps off window top edges under the cursor -> toss visible falling clusters!
  for (const [winId, tracked] of state.windows) {
    if (ly < tracked.y - 28 || ly > tracked.y + 22) continue;
    if (lx < tracked.x - 16 || lx > tracked.x + tracked.width + 16) continue;
    const brushR = 52.0;
    for (let s = 0; s < CAP_SEGMENTS; s++) {
      const segX = tracked.x + ((s + 0.5) / CAP_SEGMENTS) * tracked.width;
      const dist = Math.abs(lx - segX);
      if (dist >= brushR) continue;
      const falloff = 1 - dist / brushR;
      const h = tracked.caps[s];
      if (h <= 0.2) continue;
      const cleared = h * falloff * strength * 0.72;
      tracked.caps[s] = Math.max(0, h - cleared);
      if (cleared > 0.32) {
        const swipeVx = Math.max(-280, Math.min(280, dx * 9.5)) + currentWind * 50;
        const swipeVy = Math.max(-130, Math.min(-25, dy * 4.5 - 48));
        spawnPuff(
          state,
          segX,
          tracked.y - h * 0.35,
          swipeVx,
          swipeVy,
          8.5 + cleared * 1.1,
          winId,
          125,
          4.4,
        );
      }
    }
  }

  // Brush snowbank at the bottom of the monitor under the cursor -> lively snow spray!
  if (ly >= H - 46) {
    const brushR = 58.0;
    for (let i = 0; i < FLOOR_BINS; i++) {
      const bx = (i / (FLOOR_BINS - 1)) * W;
      const dist = Math.abs(lx - bx);
      if (dist >= brushR) continue;
      const falloff = 1 - dist / brushR;
      const h = state.floor[i];
      if (h <= 0.3) continue;
      const cleared = h * falloff * strength * 0.62;
      state.floor[i] = Math.max(0, h - cleared);
      if (cleared > 0.45 && Math.random() < 0.75) {
        const swipeVx = Math.max(-300, Math.min(300, dx * 10.5)) + currentWind * 65;
        spawnPuff(
          state,
          bx,
          H - h * 0.7,
          swipeVx,
          -55 - Math.random() * 65,
          8.5 + cleared * 0.9,
          null,
          125,
          3.2,
        );
      }
    }
  }
}

export function snowOverlayEffect(outputName: string): OverlayEffectHandle {
  const info = outputSnapshot()[outputName];
  if (!info?.resolution || info.scale <= 0) throw new Error("Snow output disappeared");
  const extent: [number, number] = [info.resolution.width / info.scale, info.resolution.height / info.scale];
  const state = getOutputState(outputName, extent);
  stepOutput(outputName, state, 0.016, currentWind, currentGust);
  const frame = state.sFrame;
  return compileOverlayEffect({
    input: shaderInput(SHADER, {
      uniforms: {
        snow_time: frame(() => simTime % 3600),
        snow_wind: frame(() => currentWind),
        snow_gust: frame(() => currentGust),
        snow_opacity: frame(() => state.opacity),
        snow_extent: [frame(() => state.extent[0]), frame(() => state.extent[1])],
        snow_scroll: [frame(() => scrollX), frame(() => scrollY)],
        snow_pointer: [
          frame(() => state.pointerX),
          frame(() => state.pointerY),
          frame(() => state.pointerVx),
          frame(() => state.pointerVy),
        ],
        snow_win_count: frame(() => state.winCount),
        snow_puff_count: frame(() => state.puffCount),
        snow_win_rect: uniformArray.vec4(frame(() => state.winRects)),
        snow_win_cap0: uniformArray.vec4(frame(() => state.winCap0)),
        snow_win_cap1: uniformArray.vec4(frame(() => state.winCap1)),
        snow_floor: uniformArray.vec4(frame(() => state.floorPacked)),
        snow_puffs: uniformArray.vec4(frame(() => state.puffVecs)),
      },
    }),
    alpha: "preserve",
    invalidate: { kind: "always" },
    pipeline: [],
  });
}

export function startSnow(): void {
  // Snow is toggled live via ScreenShaders (Super+Shift+W); keep lifecycle hook safe.
}

export function stopSnow(): void {
  setSnowEnabled(false);
}
