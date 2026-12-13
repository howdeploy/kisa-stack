# Optional widget integrations

The appearance works without any account. All account/session integrations and
weather are **disabled by default**, including on a machine whose CLIs are already
authenticated. Presets define placement; `Settings.enabled()` is an independent
permission gate before widget loaders become active. Python/Node collectors also
refuse direct execution unless their own enable flag is set.

Copy the example into the **installed**, local shell directory:

```bash
cp "${XDG_CONFIG_HOME:-$HOME/.config}/shoji-shell/integrations.env.example" \
   "${XDG_CONFIG_HOME:-$HOME/.config}/shoji-shell/integrations.env"
chmod 600 "${XDG_CONFIG_HOME:-$HOME/.config}/shoji-shell/integrations.env"
```

Edit only the flags you want, then restart the shell when ready. `scripts/start-shell`
sources this trusted shell file before starting Quickshell. Never source a stranger's
integration file. It should contain flags, paths and optional weather locations,
not API keys. Authentication remains owned by each locally installed CLI.

For GitHub/Node adapters on Arch, `dependencies/arch-integrations.txt` lists the
optional system packages. Install the chosen provider CLIs separately; that list
does not install Codex/Grok/Kimi, Vast or Hermes. See the
[software profiles](../dependencies/README.md). Enabling a flag is not a login.

| Flag | Prerequisites and access after opt-in |
| --- | --- |
| `SHOJI_ENABLE_GITHUB=1` | `gh` logged into **your** account; reads notifications, PRs, issues and discussion replies. Shows unread events, including merges and CI failures, using notification update times. Counts open PRs across your owned repositories and unread comments separately. Does not mark notifications read. Writes a local cache. |
| `SHOJI_ENABLE_VAST=1` | `vastai` configured for **your** account; reads balance, rentals, instance/volume counts and billing. Does not rent, stop or delete resources. Writes a local cache. |
| `SHOJI_ENABLE_LIMITS=1` | Node.js and your installed/authenticated Codex, Grok and/or Kimi CLIs; queries quotas, spawning their local protocol adapters. Missing providers show unavailable. CLI token refresh may update the CLI's own credential store. |
| `SHOJI_ENABLE_SESSIONS=1` | Your local Codex/Kimi/Grok session stores; reads titles and working-directory metadata. Clicking a session copies its resume command using `wl-copy`; it does not run it. Widget archiving writes its own local SQLite index. |
| `SHOJI_ENABLE_HERMES=1` | A compatible Hermes checkout/venv with `tui_gateway.entry`; starts only when you submit a message. It is a real agent with your configured tools, permissions and model costs. |
| `SHOJI_ENABLE_WEATHER=1` | `SHOJI_WEATHER_CITIES` with exactly two `[id,name,latitude,longitude]` entries. Sends those coordinates to Open-Meteo; no API key is required. |
| `SHOJI_ENABLE_VOICE=1` | Your local voice-router IPC; reads service health/recent chat titles and changes dictation mode or the selected chat on request. Does not start a voice engine or send an agent prompt. See [voice setup and protocol](voice.md). |

### Smart home and context menu

The **Умный дом** layout places the existing voice widget and a separate LilyGO
panel on the leftmost output. Each can be enabled independently. For LilyGO,
set `SHOJI_LILYGO_FEED` to the absolute path of your trusted Node.js OLED
adapter. The widget reads JSON from its standard output and calls it with
`select MODE PAGE` when you change the display. See `LilygoWidget.qml` for the
fields. The adapter, firmware and device state are external.

Voice alone never enables the [agent menu](voice.md#point-at-an-interface-element).
That separate opt-in allows a question with accessibility text to reach the
selected chat. [Work modes](configuration.md#work-modes) manage systemd units
independently of these widgets.

### Account adapters

Hermes uses `${HOME}/.hermes/hermes-agent` by default; override `SHOJI_HERMES_ROOT`.
Its adapter expects JSON-RPC methods such as `session.create`, `prompt.submit`,
`session.interrupt` and approval/secret response messages. An arbitrary Hermes
release is not guaranteed to implement this protocol. The desktop bundle does
not install an agent, enable tools or copy any model configuration for you.

The limits and session adapters track particular CLI protocols/schema versions;
those can change independently of the desktop. Check their source when updating
a CLI. A missing quota is not a zero balance. No token is supplied in this repository.

Music selects MPRIS sources belonging to the browser PID identified by the local
audio stream. Native browser sessions can identify YouTube even without a page
URL. Plasma Integration can report Paused during audible playback; that flag does
not override the captured stream. The playerctld mirror is excluded from selection.
The spectrum uses a local PipeWire/PulseAudio recording stream, with NumPy for FFT
processing. It does not upload audio. Neko reacts to the music energy.

For YouTube, the current native browser media title supplies the name immediately.
Plasma can retain an old watch URL across playlist transitions and publish muted
preview metadata. Its artist/artwork updates are accepted only when their title
matches native playback. The last matching tuple survives preview updates, while
old artwork is blocked on the next track until a new artwork URL arrives. The
widget does not query YouTube metadata endpoints or depend on the watch URL.
Other players keep their standard MPRIS metadata and artwork. The author's private
music catalog, artwork paths and site-specific adapter are not included.

Local caches and session metadata can contain private repository names, discussion
titles, rental labels and prompts. They are not publication material. Do not copy
`~/.cache/shoji-shell`, `~/.local/state/shoji-shell`, CLI homes or `integrations.env`
back into this repository. Disable integrations before recording a public demo.
