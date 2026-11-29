# Global instruction templates

These templates describe the current KISA workflow for Codex, Gemini / Antigravity, and Claude Code: Z.A.E.B.A.L., Ponytail, Graphify, Choirboy Prompt, Deploychan MCP, Refero, SL UI Library, REA, and Craft Anything. Install the integrations separately using the links in [plugins.md](../plugins.md).

| File | Destination |
|---|---|
| [AGENTS.md](AGENTS.md) | `~/.codex/AGENTS.md` (or your configured Codex home) |
| [GEMINI.md](GEMINI.md) | `~/.gemini/config/AGENTS.md` (or `~/.gemini/config/GEMINI.md`) for Antigravity / Gemini CLI |
| [CLAUDE.md](CLAUDE.md) | `~/.claude/CLAUDE.md` |
| [codex/config.toml.example](codex/config.toml.example) | `~/.codex/config.toml` (sanitized settings example — replace placeholders) |
| [codex/hooks.json.example](codex/hooks.json.example) | `~/.codex/hooks.json` (sanitized hooks example — replace placeholders) |
| [codex/hooks/evidence-review.py](codex/hooks/evidence-review.py) | `~/.codex/hooks/evidence-review.py` |
| [gemini/mcp_config.json.example](gemini/mcp_config.json.example) | `~/.gemini/config/mcp_config.json` (sanitized MCP example — replace placeholders) |

## Codex `gpt-6.2-sol` warning

On the **`6.2 sol`** release, OpenAI broke the native Codex harness: the model cuts down its reasoning effort and performs tasks noticeably worse. In the sanitized [codex/config.toml.example](codex/config.toml.example), the model is pinned to `gpt-6.1-sol`. If you still run `gpt-6.2-sol`, wire up [codex/hooks/evidence-review.py](codex/hooks/evidence-review.py) via [codex/hooks.json.example](codex/hooks.json.example) so edits, errors, and final readiness claims require explicit verification.

## Install

Read and adapt the relevant template. Merge it with your existing global instructions; keep a backup before replacing an existing file. Replace all `<...>` placeholders in the `.example` config files with your own paths and tokens — no personal secrets, keys, or IPs are stored in this repository. The templates preserve KISA's preference for Russian private chat and English GitHub communication; change that preference for your own use if needed.

The templates do not install plugins, MCP servers or skills. Check availability in the active runtime before using an integration. Use [Deploychan MCP's documentation](https://github.com/howdeploy/deploychan_mcp) to connect the personal catalog.

## Working rules

- Understand the requested outcome and read the current implementation before editing.
- Make the smallest complete change, preserving existing behavior and unfinished user work.
- Use native tools and verify claims against files, command output and current sources.
- Ask about material scope decisions, new access, spending and destructive actions.
- Leave tests, builds, lint, typechecks, browser checks and subagents to an explicit user request.
- Report what changed, what was checked by reading, and what was not run.

## Optional local knowledge base

A personal knowledge base is not required to use the workflow. If you have one, add its canonical path and reading rules to your own instructions. Read relevant project context directly from files and write memory only within an explicit request. Obsidian may be used as a viewer; no separate writer or import pipeline is required.
