# Private animated wallpaper engine

Static wallpapers work without an external engine. Animated scenes/videos need
the installing user's own Wallpaper Engine assets and Workshop content. The
source build below supplies the renderer; it does not download Steam content.

## Games and manual pause

`live-wallpaper.py` checks for Steam games, active game-fps sessions and a
manual pause flag every two seconds. A pause retires renderers and supplies
still frames to the shell. FFmpeg can extract a video frame when needed.
After all pause conditions clear, the supervisor waits eight seconds before
restarting. This is separate from the renderer's per-output fullscreen pause.

```bash
shell_dir="${XDG_CONFIG_HOME:-$HOME/.config}/shoji-shell"
python3 "$shell_dir/live-wallpaper.py" --pause
python3 "$shell_dir/live-wallpaper.py" --resume
# --toggle switches only the manual flag.
```

For Gaming Home Zone telemetry, use the installed `game-fps` path followed by
`%command%` in Steam launch options. For a Minecraft launcher wrapper use
`game-fps --minecraft` followed by the game command. MangoHud supplies FPS.
Brotato (Steam 1942280) skips MangoHud and uses Gamescope when available
at 1920×1080, 100 Hz. Adjust those reference values for your display.

The wallpaper picker batches up to 16 thumbnail requests per process.
Changing only the widget layout leaves the live wallpaper selection intact.

## Pinned sources

`sources.json` records the engine base, mpv and NVIDIA codec-header revisions.
The engine media patch is exported from
[PR #711 revision 7f94c77](https://github.com/Almamu/linux-wallpaperengine/commit/7f94c7739b83790c384ded3c03074763495eeb3a).
It includes asynchronous D-Bus requests, a 250 ms application deadline, bounded
dispatch, metadata retries and failed-player cooldown, plus regression cases.
After a delayed frame, available replies are read/dispatched before applying
the deadline and completed replies take priority over expiry. A new request
also gets an immediate zero-timeout I/O attempt.
Completed replies are applied between dispatched messages so a later pause/stop
signal is not overwritten by an older Playing reply. Incomplete-request expiry
is checked after the dispatch batch.
PropertiesChanged signals must come from a current owner of an MPRIS service.
Startup discovery resolves owners asynchronously with GetNameOwner; authenticated
NameOwnerChanged signals keep that registry current and revoke former owners.

| Patch | Purpose |
| --- | --- |
| `engine-media-memory.patch` | Actual polling intervals, resource cleanup and the asynchronous recovery path above |
| `existing-crop-upscale.patch` | Shell crop/zoom and bounded bicubic upscaling before slicing multi-output spans |
| `mpv-opengl-fence.patch` | Prevent undrained swapchain fences when the libmpv render API has no swap-buffers callback |
| `fullscreen-output-pause.patch` | Ignore minimized/inactive-workspace windows and pause only when all outputs used by that renderer have a relevant fullscreen window |

The mpv fix is already upstream in mpv-player/mpv#17303. It is retained here
because the reproducible source recipe uses the earlier pinned mpv revision.
Do not apply it again to a moving upstream checkout.

## November 3 memory patch publication

The builder now also applies `mpv-nvdec-lazy-pool.patch` to the pinned mpv 0.41.0
source. When NVDEC supports a device context, it selects that path so FFmpeg
avoids preallocating a separate CUDA frame pool unused by decoder-owned output.
This complements the OpenGL fence-lifetime fix; neither patch is a system-wide
RAM limit. Static image decoding and transition textures are addressed separately
by the [desktop refactor](update-2026-11-03.md).

The engine repair and both mpv patches are also published independently on
[howdeploy/linux-wallpaperengine's memory-fix branch](https://github.com/howdeploy/linux-wallpaperengine/tree/fix/wallpaper-memory-20261103/contrib/wallpaper-memory).
That kit includes application instructions and historical memory observations.
The earlier local incident nearly exhausted system RAM; no percentage reduction
or fixed memory ceiling is established for this combined source publication.

## Build, review, install

Install the core dependencies and the additional
[`arch-wallpaper.txt`](../dependencies/arch-wallpaper.txt) profile first.
For Arch/Manjaro, from the repository root:

```bash
grep -v '^#' dotfiles/dependencies/arch-wallpaper.txt | xargs sudo pacman -S --needed
./dotfiles/scripts/build-wallpaper-engine.sh
```

The script reads pins from `sources.json`, builds pinned codec headers into its
work directory, builds private mpv with both patches, applies the three engine patches, and builds
the full engine executable and CEF resources. CEF is downloaded by upstream's
CMake configuration. Default build parallelism is two; override it with a
positive `CMAKE_BUILD_PARALLEL_LEVEL` if needed. Native build libraries and disk
space for CEF are required. Hardware decoding still depends on the user's GPU
driver and FFmpeg capabilities.

The result is a bundle under an ignored `dotfiles/.build/wallpaper-engine.*/`
directory. The script prints the exact install command:

```bash
python3 dotfiles/scripts/install.py --component wallpaper-engine \
  --wallpaper-bundle /absolute/path/printed/by/the/build/bundle --apply
```

Omit `--apply` to preview. Installation verifies the expected artifacts and
source pins before moving existing files. It copies the complete runtime to
`${XDG_DATA_HOME:-$HOME/.local/share}/shoji-shell/wallpaper-engine/runtime`
and private mpv to the sibling `lib/`. Existing engine directories are backed
up using the same private manifest mechanism as desktop configs. Sources remain
in the build checkout. No system library, running engine or session is replaced.

## Launch and fallback

The published `live-wallpaper.py` starts the private executable directly with
its own runtime as working directory and its private library paths. This avoids
distribution shell wrappers that prepend a system engine library ahead of our
patched library. Other desktop applications keep their normal system mpv.

If no private executable exists, a separately installed `linux-wallpaperengine`
remains a compatibility fallback. Its version and patches are outside this
bundle; the helper records that fallback in its local log. Use the private build
for the reference patched behavior. A partial private runtime is rejected,
rather than silently replaced with a stock engine.

## Fullscreen and workspace autopause

The detector commits toplevel state at the protocol `done` event and tracks output
membership by name. Minimized windows are excluded; ShojiWM uses that state for
inactive workspaces as well. A multi-output panorama keeps playing while any of
its outputs remains exposed. Closing windows and output hot-unplug remove the
associated resources. Unknown output names or a failed display roundtrip keep
playback running. Named-output detection requires wl_output version 4.

Rebuild and reinstall the wallpaper bundle to receive this native fix; copying
QML alone cannot update the renderer. Existing memory, media and crop patches are
retained. No personal wallpaper assets or current selections are distributed.

Install the desktop configs separately, then deliberately select your own live
wallpaper with Super+W. A renderer failure is reported by the helper; static
wallpapers and the neutral background remain available. Backups can be restored
using their manifest from another working session after stopping the renderer.

## Validation boundary

The earlier synchronous repair had a local build, 32 mpv tests, an ASan D-Bus
harness and NVIDIA/NVDEC 4K playback observations. Those results do **not**
validate the subsequent asynchronous revision or this new bundle builder.
They also predate the NVDEC pool patch and do not validate its memory impact.

The current source recipe, installer changes and launch-path regression tests
have not been built or run. A clean-machine build, deliberate playback and memory
observation remain outstanding. Optional checks after prerequisites are ready:

```bash
python3 dotfiles/scripts/test-live-wallpaper.py
python3 dotfiles/scripts/check-install.py
# In a separately configured engine BUILD_TESTING build:
dbus-run-session -- env LWE_TEST_PRIVATE_BUS=1 ./build/tests "[dbus-media]"
```

Retain upstream licenses when sharing modified source or binaries; see
[NOTICE](../NOTICE.md). These dotfiles distribute source patches, not renderer,
CEF, mpv or Steam binaries.
