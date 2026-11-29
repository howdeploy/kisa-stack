# Current personal workflow

This is the complete current list. Install each integration from its own documentation for the runtime you use; they are not all marketplace plugins for a single runtime.

| Component | Role | Source |
|---|---|---|
| Z.A.E.B.A.L. | Audit an agent's mistaken assumptions and actions | [Repository](https://github.com/howdeploy/Z.A.E.B.A.L) |
| Ponytail | Make the smallest complete change after reading the existing code | [Repository](https://github.com/dietrichgebert/ponytail) |
| Graphify | Build and query a source-backed project knowledge graph on request | [Package](https://pypi.org/project/graphifyy/) |
| Choirboy Prompt | Load established team decisions and project context | [Repository](https://github.com/howdeploy/choirboy-prompt) |
| Deploychan MCP | Retrieve curated knowledge and skill packs | [Repository](https://github.com/howdeploy/deploychan_mcp) · endpoint: `https://mcp.deploychan.webcam/mcp` |
| Refero | Research-first UI/product design (styles, screens, flows) via MCP and skill | [Website](https://refero.design) · endpoint: `https://api.refero.design/mcp` |
| SL UI Library | Source-backed UI component library (HTML/CSS/JS/React/Next.js) | [Repository](https://github.com/SLtowl/sl-ui-library) |
| REA (Reverse Engineer Anything) | Reverse engineer shipped binaries, packages, Electron/JS apps and runtimes | Local `rea mcp` server + `reverse-engineer-anything` skill |
| Craft Anything | Evidence-first investigation of shipped software with durable brief/findings | Local `craft-anything-cli mcp` server + `craft-anything` skill |

## How I use them

Start with the user's task and the existing implementation. Ponytail keeps the change focused. Load Choirboy context when established decisions matter; author or refresh its dossiers only when the user asks to update memory. Use Deploychan MCP for relevant material without treating a catalog recommendation as permission to install it.

For UI and frontend design, research styles, screens and flows through **Refero** before implementing, and use **SL UI Library** when real library component source is requested or already chosen for the project. For shipped binaries, packages, or compiled apps where source is unavailable, use **REA** or **Craft Anything** (skip both for ordinary source-repository analysis).

Run Graphify only on an explicit request. When a graph already exists, prefer the relevant `query`, `path` or `explain` operation and check the source before relying on an inferred relationship.

Z.A.E.B.A.L. applies to criticism addressed to the agent or an explicit audit request. A mention of the skill, a quotation or profanity about something else is not an audit request. Follow the user's restrictions on subagents and testing during an audit too.

## Codex `gpt-6.2-sol` note

On the **`6.2 sol`** release, OpenAI broke the native Codex harness — the model cuts down its reasoning effort and performs tasks noticeably worse. Pin to an earlier working release (e.g. `gpt-6.1-sol`) or enable [global-config/codex/hooks/evidence-review.py](global-config/codex/hooks/evidence-review.py) to enforce post-edit and pre-handoff verification.

The [global instruction templates](global-config/) describe the shared working rules for Codex, Gemini / Antigravity, and Claude Code. The [archived skills](skills/) and [desktop dotfiles](dotfiles/) are separate resources, not extra components of this workflow.
