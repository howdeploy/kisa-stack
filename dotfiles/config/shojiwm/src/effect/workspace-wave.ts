import {
  COMPOSITOR, animationVariable, compileOverlayEffect, createAnimationController,
  cubicBezier, loadShader, shaderStage, signal, snapshotSource,
  type AnimationController, type OverlayHandle,
} from "shoji_wm";
import { driveAquariumWorkspaceWave } from "./aquarium";
import { resumeBelowLayersScreenShader, suspendBelowLayersScreenShader } from "./retro-screen";

export const WORKSPACE_WAVE_DURATION = 940;
export const WORKSPACE_WAVE_EASING = cubicBezier(0.22, 0.1, 0.36, 1);
const PROGRESS = animationVariable("workspace.wave.progress");
const SESSION = Date.now().toString(36);
const WAVE_ACCENT: [number, number, number] = [203 / 255, 166 / 255, 247 / 255];
const WAVE_SHADER = loadShader("./src/effect/workspace-wave.frag");

interface Wave {
  animation: AnimationController;
  generation: number;
  direction: number;
  directionSignal: ReturnType<typeof signal<number>>;
  progressSignal: ReturnType<typeof signal<number>>;
  overlay: OverlayHandle | null;
  pendingCommit: (() => void) | null;
  unsubscribe: () => void;
  timer?: ReturnType<typeof setTimeout>;
}
const waves = new Map<string, Wave>();

function disposeWaveOverlay(output: string, wave: Wave, resumeScreenShader = true): void {
  const handle = wave.overlay;
  wave.overlay = null;
  handle?.dispose();
  if (resumeScreenShader) resumeBelowLayersScreenShader(output);
}

function flushPendingCommit(wave: Wave): void {
  const commit = wave.pendingCommit;
  wave.pendingCommit = null;
  commit?.();
}

function publish(output: string): void {
  const wave = waves.get(output);
  if (!wave) return;
  const id = `${SESSION}-${wave.generation}`;
  const progress = wave.animation.variable(PROGRESS).peek();
  wave.progressSignal.value = progress;
  driveAquariumWorkspaceWave(output, id, progress, wave.direction);
  if (progress >= 1 && !wave.pendingCommit) {
    disposeWaveOverlay(output, wave);
  }
}

function waveFor(output: string): Wave {
  let wave = waves.get(output);
  if (!wave) {
    const animation = createAnimationController(() => publish(output));
    wave = {
      animation,
      generation: 0,
      direction: 1,
      directionSignal: signal(1),
      progressSignal: signal(1),
      overlay: null,
      pendingCommit: null,
      unsubscribe: animation.variable(PROGRESS).subscribe(() => publish(output)),
    };
    waves.set(output, wave);
    animation.set(PROGRESS, 1);
  }
  return wave;
}

/**
 * Capture the current workspace into a frozen overlay first, then invoke
 * `commitScene()` once the compositor has captured the old frame, and animate
 * the radial wave from 0 to 1 to reveal the new workspace underneath.
 */
export function runWorkspaceWaveTransition(
  output: string,
  direction: number,
  commitScene: () => void,
): void {
  const wave = waveFor(output);
  clearTimeout(wave.timer);
  flushPendingCommit(wave);
  disposeWaveOverlay(output, wave, false);

  wave.generation++;
  const generation = wave.generation;
  wave.direction = direction;
  wave.directionSignal.value = direction;
  wave.progressSignal.value = 0;
  wave.animation.set(PROGRESS, 0);
  wave.pendingCommit = commitScene;
  suspendBelowLayersScreenShader(output);

  void COMPOSITOR.effect.overlay(output, {
    placement: "below-layers",
    maxDuration: 3_000,
    effect: compileOverlayEffect({
      input: snapshotSource(),
      alpha: "preserve",
      pipeline: [shaderStage(WAVE_SHADER, {
        uniforms: {
          progress: wave.progressSignal,
          direction: wave.directionSignal,
          theme_accent: WAVE_ACCENT,
        },
      })],
    }),
  }).then((handle) => {
    if (waves.get(output) !== wave || wave.generation !== generation) {
      handle.dispose();
      return;
    }
    wave.overlay = handle;
    void handle.closed.then(() => {
      if (wave.overlay === handle) {
        wave.overlay = null;
        if (wave.generation === generation) resumeBelowLayersScreenShader(output);
      }
    });
    flushPendingCommit(wave);
    wave.animation.start(PROGRESS, {
      from: 0,
      to: 1,
      duration: WORKSPACE_WAVE_DURATION,
      easing: WORKSPACE_WAVE_EASING,
    });
    wave.timer = setTimeout(() => {
      if (wave.generation !== generation) return;
      wave.animation.set(PROGRESS, 1);
      disposeWaveOverlay(output, wave);
      wave.timer = undefined;
    }, WORKSPACE_WAVE_DURATION + 34);
  }).catch(() => {
    if (waves.get(output) !== wave || wave.generation !== generation) return;
    flushPendingCommit(wave);
    wave.animation.set(PROGRESS, 1);
    disposeWaveOverlay(output, wave);
  });
}

export function beginWorkspaceWave(output: string, direction: number): void {
  const wave = waveFor(output);
  clearTimeout(wave.timer);
  flushPendingCommit(wave);
  disposeWaveOverlay(output, wave, false);
  wave.generation++;
  const generation = wave.generation;
  wave.direction = direction;
  wave.directionSignal.value = direction;
  wave.progressSignal.value = 0;
  wave.animation.set(PROGRESS, 0);
  suspendBelowLayersScreenShader(output);
  void COMPOSITOR.effect.overlay(output, {
    placement: "below-layers",
    maxDuration: 3_000,
    effect: compileOverlayEffect({
      input: snapshotSource(),
      alpha: "preserve",
      pipeline: [shaderStage(WAVE_SHADER, {
        uniforms: {
          progress: wave.progressSignal,
          direction: wave.directionSignal,
          theme_accent: WAVE_ACCENT,
        },
      })],
    }),
  }).then((handle) => {
    if (waves.get(output) !== wave || wave.generation !== generation || wave.progressSignal.peek() >= 1) {
      handle.dispose();
      if (wave.generation === generation) resumeBelowLayersScreenShader(output);
      return;
    }
    wave.overlay = handle;
    void handle.closed.then(() => {
      if (wave.overlay === handle) {
        wave.overlay = null;
        if (wave.generation === generation) resumeBelowLayersScreenShader(output);
      }
    });
  }).catch(() => {
    if (wave.generation === generation) resumeBelowLayersScreenShader(output);
  });
}

export function setWorkspaceWaveProgress(output: string, progress: number): void {
  waveFor(output).animation.set(PROGRESS, Math.max(0, Math.min(1, progress)));
}

export function finishWorkspaceWave(output: string, commit = true, completed?: () => void): void {
  const wave = waveFor(output);
  clearTimeout(wave.timer);
  const to = commit ? 1 : 0;
  const duration = Math.max(1, WORKSPACE_WAVE_DURATION
    * Math.abs(to - wave.animation.variable(PROGRESS).peek()));
  wave.animation.start(PROGRESS, { to, duration, easing: WORKSPACE_WAVE_EASING });
  wave.timer = setTimeout(() => {
    completed?.();
    wave.animation.set(PROGRESS, 1);
    disposeWaveOverlay(output, wave);
    wave.timer = undefined;
  }, duration + 34);
}

export function stopWorkspaceWave(output: string): void {
  const wave = waves.get(output);
  if (!wave) return;
  clearTimeout(wave.timer);
  flushPendingCommit(wave);
  wave.animation.set(PROGRESS, 1);
  disposeWaveOverlay(output, wave);
}

export function stopWorkspaceWaves(): void {
  for (const [output, wave] of waves) {
    stopWorkspaceWave(output);
    wave.unsubscribe();
  }
  waves.clear();
}
