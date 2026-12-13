# ShojiWM source and migration

The December 13 desktop uses [bea4dev/ShojiWM main at 75d86ae](https://github.com/bea4dev/ShojiWM/tree/75d86ae28ea810134ce33dd1e4efaacfd095ca72).
The installed compositor matches the local release built from that base with
[PR #252](https://github.com/bea4dev/ShojiWM/pull/252) at `606bee4`. Its production
changes are in [pointer-focus.patch](../patches/shojiwm/pointer-focus.patch).
When a popup releases a pointer grab, focus changes can run while Smithay holds
the pointer mutex. The patch defers constraint synchronization to the idle loop.

[build-shojiwm.sh](../scripts/build-shojiwm.sh) clones upstream, checks out the
recorded commit, applies that one patch and builds the compositor and portal.
The embedded Xwayland satellite comes from the upstream lockfile at `d995e79`.
The SDK installed under `/usr/lib/shojiwm/packages/shoji_wm` must accompany
the compositor. The user installer links the TSX package to that SDK.

## Moving from the old desktop branch

1. Keep the previous system package and a backup of the user portal configuration.
2. Follow [installation](install.md) for the compositor, SDK and patched shell.
   Skip the archived `patches/shojiwm/lock-scene.patch`. Upstream already has
   the session lock, overlay and keyboard event APIs used here.
3. Upgrade both user components together. The shell expects the current
   `dock.get`, keyboard and shader IPC handlers. Check your private flags
   and work-mode service list before enabling integrations.
4. Sign in to a new session when ready. A TSX reload alone cannot replace a
   running compositor or change its inherited environment.

The remote main tip observed on December 13 was `a54072a`. It includes later
portal work and is outside this snapshot. When advancing the pin, review the
pointer fix, SDK types, portal routing and [validation record](validation.md).
The old howdeploy desktop revisions are documented in the dated update notes.
