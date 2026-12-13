# KISA desktop dotfiles

A ShojiWM desktop with a Quickshell panel and dock, a customized Walker launcher,
Catppuccin Mocha colors, animated wallpaper/widget presets, and GPU window effects.
This directory contains the configuration sources, installation tools and a map
of how the parts fit together. It is a sanitized source distribution, not a disk
image or a backup of the author's home directory.

**December 13, 2026** · [bea4dev/ShojiWM](https://github.com/bea4dev/ShojiWM/tree/75d86ae28ea810134ce33dd1e4efaacfd095ca72)
from upstream `main` at `75d86ae`, plus the [pointer-focus fix](patches/shojiwm/pointer-focus.patch).
The [build recipe](scripts/build-shojiwm.sh) reads [sources.json](sources.json).
Use the matching SDK and patched Quickshell 0.3.2. [Build provenance](docs/fork.md)
explains the move off the desktop fork and the difference from a rolling checkout.

## Start here

1. Read [installation](docs/install.md): dependencies, pinned builds, preview,
   installation, backups and recovery. Arch/Manjaro is the reference platform;
   other Linux distributions need equivalent recent libraries and manual setup.
2. Read [desktop configuration](docs/configuration.md): keys, monitors, wallpaper,
   presets, icons, launcher and terminal.
3. Enable only the [optional integrations](docs/widgets.md) you want, using your
   own local CLI logins. They are off by default, even if a CLI is already logged in.
4. For changes, use [architecture](docs/architecture.md), [shader guide](docs/shaders.md)
   and [AGENTS.md](AGENTS.md).

The [software inventory and profiles](dependencies/README.md) list the recorded
installed applications separately from the core desktop dependencies. Animated
wallpapers have a [pinned private-runtime builder](docs/wallpaper-engine.md);
MateEngine's lock screensaver has [matching published bridge sources](docs/mateengine.md).
The default dock only pins installed Ghostty/Dolphin desktop entries.

The first launch uses the **empty** preset and a bundled neutral SVG background.
`Super+W` opens the wallpaper/preset picker. The original arrangements remain,
joined by Home Zone and Gaming Home Zone; integrations stay absent until enabled.
The UI currently retains the original Russian labels. Documentation is in English.

## Current desktop

| Where to start | What you can do |
| --- | --- |
| [Windows and workspaces](docs/configuration.md) | Switch among four persistent workspaces per output, swap or split tiles by dragging, pin windows and span outputs |
| `Super+I` → [Work modes](docs/configuration.md#work-modes) | Edit sets of user services and choose which ones run and start at login |
| `Super+W` / `Super+Shift+W` | Choose wallpapers and widget sets, then preview [CRT, aquarium or snow](docs/shaders.md) |
| `Super+Shift+S` | Freeze a monitor, include the cursor if needed, edit a region, crop a window or copy OCR text |
| [Voice and agent context](docs/voice.md) | Connect a local router and optionally ask about the interface element under the pointer |
| [Gaming and wallpapers](docs/wallpaper-engine.md) | Pause renderers during games and show cached stills |
| [Notifications](docs/notifications.md) and [lock](docs/lock-scene.md) | Configure DND exceptions, idle timers and background selection |

The [validation record](docs/validation.md) separates this source refresh from
older installation reports. The [November](docs/update-2026-11-09.md) and
[October](docs/update-2026-10-28.md) notes describe earlier snapshots.

## Categories

| Directory | Contents |
| --- | --- |
| `config/shojiwm/` | TSX compositor configuration, window management, GLSL effects, session scripts |
| `config/shoji-shell/` | QML panels, widgets, wallpaper picker, Qt shaders, data collectors |
| `config/walker/`, `patches/walker/` | Launcher theme, tagged favorites, source patch for custom controls |
| `config/elephant/` | Launcher providers and portable home-directory search |
| `config/ghostty/` | Terminal colors, GTK styling and layout-independent keyboard shortcuts |
| `config/xdg-desktop-portal/` | ShojiWM screen casting, wlr screenshots, KDE file chooser and GTK fallback |
| `data/icons/Shoji/` | Local SVG override theme inheriting Papirus Dark |
| `bin/` | Optional Codex session chooser in Ghostty |
| `scripts/` | Pinned builds, shader compilation, preview/install and publication checks |
| `docs/`, `dependencies/` | Setup, behavior, dependencies, privacy and provenance |

## AI-assisted customization

Two portable skills ship in the main skill catalog:

- [shojiwm](../skills/shojiwm/SKILL.md): understand and modify this desktop safely.
- [shoji-shaders](../skills/shoji-shaders/SKILL.md): translate references into effects,
  choose the correct shader pipeline and preserve animation lifecycle behavior.

Install them with the existing repository installer, from the repository root:

```bash
./install.sh shojiwm --codex
./install.sh shoji-shaders --codex
# --claude and --hermes are also supported by the installer.
```

## Privacy and validation

No credential stores, browser profiles, personal wallpapers, application launchers
with private flags, session databases, account caches or local integration settings
are shipped. No account is supplied by these dotfiles. Read [privacy](docs/privacy.md)
before contributing changes or publishing screenshots.

[Validation](docs/validation.md) distinguishes source checks from a complete clean-machine
desktop test. This is an experimental compositor stack; keep an existing working
desktop session available while setting it up. [Attribution and licensing](NOTICE.md)
apply to the individual components.
