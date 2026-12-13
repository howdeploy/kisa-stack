# Desktop architecture

```mermaid
flowchart TD
  Login[Wayland login session] --> WM[Upstream ShojiWM / native Rust compositor]
  WM --> TS[TSX config and window manager]
  TS --> FX[Window / layout / monitor GPU effects]
  TS --> Shell[Quickshell QML shell]
  TS --> Launcher[Patched Walker + Elephant]
  Shell --> Protocols[Wayland toplevels / workspaces / layers]
  Shell --> IPC[Local ShojiWM IPC]
  Shell --> Local[PipeWire / MPRIS / NetworkManager / BlueZ]
  Shell --> Gate[Explicit integration flags]
  Gate --> CLI[Installing user's CLI adapters]
```

## Compositor layer

`config/shojiwm/src/index.tsx` is the composition entrypoint. It configures outputs,
input, environment, processes and hotkeys; assigns window, layer and popup effects;
builds CSD/SSD window paths; and serves local IPC. `window-manager.ts` owns window
geometry, tiling/floating layout, focus, workspace state, fullscreen, minimization,
dragging and transitions. `window-animation.ts` provides animation helpers.

Runtime IPC is newline-delimited JSON over
`${XDG_RUNTIME_DIR}/shojiwm-${WAYLAND_DISPLAY}.sock`. Methods and handlers are in
`index.tsx` (`workspaces.get`, workspace/window activation, `dock.get`). The shell's
workspace strip uses `Quickshell.WindowManager`; its dock also asks custom IPC
about occlusion/fullscreen and pointer proximity. Replacing that socket with a
foreign compositor API is not a configuration-only change.

The SDK emits `onKeyboardLayoutChange`. The TSX entry caches the layout,
answers `keyboard.get` and broadcasts `keyboard.changed` to `Keyboard.qml`.
Its runtime JSON reader is a legacy fallback. Workspace changes use the
[overlay pipeline](shaders.md) in the user config. See [source pins](fork.md).

- `tile-layout.ts` stores a split as an axis, ratio and two child layouts.
  `window-manager.ts` handles drop targets, client limits and reload state.
- `animates.ts` handles optional Animates desktop windows, shape-based input
  and placement. Game mode hides the dock on the corresponding output.
  `KnockShake.qml` watches the local Animates desktop-shake event file.
  `ShakeBody.qml` and the input-transparent stage in `ScreenShell.qml`
  animate displaced panel controls. No character software is installed.
- `agent-context.ts` translates the pointer into client coordinates. The
  [opt-in menu](voice.md#point-at-an-interface-element) owns accessibility
  capture and the separate command that sends a question.

## Shell layer

`shell.qml` creates wallpaper surfaces for all outputs and controls on the chosen
primary output. `ScreenShell.qml` builds the top panel, tray, popups and dock UI.
`Dock.qml` groups toplevels and owns pin state. `Services.qml`, `Media.qml`,
`Keyboard.qml` and `Notifications.qml` expose local system state; `ControlCentre.qml`
and its children invoke explicit local controls.

`SystemSettings.qml` owns settings state and IPC; `SystemSettingsDrawer.qml` loads
`SystemSettingsContent.qml` for the selected output. The compositor's
`src/system-settings.ts` validates changes and rolls back unconfirmed display
trials. `WorkModesSettings.qml` delegates user service changes to `work-modes.py`.
`Lock.qml` owns the Wayland session lock and PAM password lifetime;
`LockFace.qml` renders each output and `LockPreview.qml` uses a mock controller.
`MotionIcon.qml` adapts the licensed SL UI geometry and motion to native Qt Shapes.
See [source attribution](../config/shoji-shell/SL-UI-SOURCES.md).

`LockScene.qml` coordinates native background availability and the post-PAM
snapshot handoff with `shojiwm/src/lock-scene.ts`. The upstream compositor filters
locked rendering to the lock surface, Wallpaper Engine roots and the selected
MateEngine root. Ordinary desktop windows and their input remain excluded.
The unlock transition reuses `live-wallpaper-wave.frag` through an expiring
output overlay, not a second wallpaper renderer. See [rollout limits](lock-scene.md).

The wallpaper pipeline is `Wallpapers.qml` (library/state) → `WallpaperPicker.qml`
(choice and previews) → `WallpaperTransition.qml` (two images and progress).
`WidgetLayouts.qml` defines sets/positions and registers transitions per output.
`WidgetWaveLoader.qml` creates eligible widgets; `WidgetWaveSnapshot.qml` preserves
their old positions during relocation; `WidgetWaveMask.qml` reveals/hides them.
`HermesHud.qml` participates in that transition while using its own layer windows
and opening the conversation above or below its strip according to placement.

Collectors emit JSON to QML `Process` objects. Public account gates live in
`Settings.qml`, collector entrypoints and the Hermes send path. Do not replace
disabled integrations with real data fixtures. The public tree contains no
wallpaper selections, dock pin state or account caches from the author's machine.

## Launcher and application layer

Elephant provides search data. Walker renders it and launches selected actions.
`patches/walker/shoji.patch` adds the favorites, clock/footer, result tags and icon
handling required by `config/walker/themes/shoji/layout.xml`. The native icon loader
handles application logos; Lucide is used for service/navigation controls.

Ghostty is the terminal target for launcher commands and the optional Codex session
chooser. The desktop session widget copies resume commands to the clipboard. System
applications, browser profiles, network credentials, model/provider settings and
GPU Screen Recorder preferences are outside the distribution.
