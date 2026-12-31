<div align="center">

# atelier.

**A Local-First, Controllable AI Desktop Workbench for Your Projects**

[简体中文](README.md) · [English](README.en.md) · [Core Modules](#core-modules-tour) · [Permissions](#permission-tiers--boundaries) · [Quick Start](#quick-start) · [Feature Guides (CN)](docs/features/README.md)

![Version](https://img.shields.io/badge/version-0.2.0-111827)
![Node](https://img.shields.io/badge/node-%3E%3D24-339933)
![Electron](https://img.shields.io/badge/Electron-45-47848F)
![Claude Agent SDK](https://img.shields.io/badge/Claude_Agent_SDK-0.3.358-D97757)
![Platform](https://img.shields.io/badge/Linux_x64-Verified-2563EB)
![Platform](https://img.shields.io/badge/Windows_%2F_macOS-Candidate-6B7280)

</div>

**atelier.** wraps the execution and tool-calling capabilities of the Claude Agent SDK into a **local-first, transparent, and permission-controlled** engineering workbench. Bind local repositories in a single window to collaborate with AI across code reading, diagnostics, Git diffs and parallel branches, interactive terminals, a controlled browser, API testing, and scheduled automation—with full tool receipts, approval diffs, and immutable artifact snapshots.

![atelier Workbench in Atelier Classic theme: live chat stream alongside the Git diff workspace](docs/assets/showcase/hero-workbench.jpg)

## Why atelier.

- **Four-Tier Permissions, Control Without Friction**: Switch per session between read-only analysis, controlled edits, auto-approved code edits (keeping shell approvals intact), and native trust. `approval` and `auto_edits` support live mid-run switching, backed by path validation and baseline checks.
- **Built Around Real Engineering Loops**: Brings a Monaco/LSP code workbench, Oxlint/ast-grep Problems panel, Git diff and parallel branch orchestration, multi-tab PTY terminals, and an in-app browser with instant human takeover into one session context.
- **Dual-Track Plugins & Open Extension Ecosystem**: Ships 8 official plugins (`Code Explorer IDE`, `API Studio`, `Git Release Pilot`, `Task Runner`, `Project Memory`, `Agent Guard`, `Notify Hub`, `Todo Kanban`), native discovery for `.claude/skills` and `.claude/commands`, a 22-item curated MCP catalog, and 11 model provider presets.
- **Local-First Data Ownership**: Sessions, run traces, approval records, attachments, and artifacts live in local SQLite and your private data directory with no mandatory cloud account, plus built-in import and migration support.

## Core Modules Tour

Quick overview of all 6 core modules (detailed guides under **[Feature Guides Index](docs/features/README.md)** are currently authored in Chinese):

| Module | Core Capabilities | Key Entry / Highlights | Deep Dive |
| :--- | :--- | :--- | :--- |
| **1. Chat & Permissions** | 4 permission tiers, parallel sessions, Fork/Rewind, GenUI, immutable artifacts | Live mid-run tier switch, `/plan`, `/compact` | [Chat & Permissions](docs/features/agent-chat-and-permissions.md) |
| **2. Code Workbench** | Monaco/LSP, inline Git blame, Markdown split & floating TOC, Problems, Snippets | One-click AI fix (Oxlint/TS/ast-grep), Vim `Space` Leader | [Code Workbench](docs/features/code-workbench-and-ide.md) |
| **3. Git & Parallel Branches** | Diff review, Quick/Multi-commit AI planning, isolated Worktrees, wave orchestration | `Ctrl+Shift+;` → `G`, Dry-Run merge matrix | [Git & Parallel Branches](docs/features/git-and-parallel-branches.md) |
| **4. Terminal & Browser** | Session-aware PTY terminal, Task Runner console, 13 CDP browser MCP tools | Persistent hidden shells, one-click human takeover | [Terminal & Browser](docs/features/terminal-and-browser.md) |
| **5. Plugins & Extensions** | 8 official plugins, `.claude/skills` & commands, 22 curated MCPs, 11 provider presets | Tier 1 sandbox / Tier 2 trusted host, `#` per-tool auth | [Plugins & Extensions](docs/features/plugins-and-extensions.md) |
| **6. Automation & Remote** | Dual AI Agent / Bash schedules, webhooks, Telegram remote approvals | `Ctrl+Shift+K` Quick Actions, `/menu` mobile cards | [Automation & Remote](docs/features/automation-and-remote.md) |

### 1. Agent Chat, Four-Tier Permissions & Artifacts

- **Transparent Execution & Long-Session Control**: Live tool receipts, parallel subagent traces, and token usage, plus same-directory concurrent sessions (global cap of 3), Fork, Rewind, Side Chat, queued follow-ups with priority insertion, `/plan`, and `/compact`.
- **GenUI Interactive Surfaces & Immutable Artifacts**: Built-in `mcp__atelier__render_ui` (24 components and 3 engineering templates for option comparison, risk checklists, and Git diff review); explicitly published outputs are saved as immutable snapshots linked to their originating run.

![Chat stream with the four-tier permission selector popover](docs/assets/showcase/agent-chat-permissions.jpg)

> Deep dive: [Agent Chat, Permissions & Artifacts](docs/features/agent-chat-and-permissions.md)

### 2. Code Workbench & IDE Capabilities

- **Monaco / LSP Editing Experience**: Multi-language syntax highlighting, inline Git blame and gutter markers, Markdown split source/live preview with a global floating table of contents, and progressive Vim `Space` Leader keytips.
- **Problems Panel "Send to AI" & Snippet Studio v2**: Aggregates Oxlint, TypeScript, and ast-grep diagnostics with one-click AI fix handoff; includes a 4-layer snippet library (`project` / `user` / `plugin` / `builtin`) and 6 on-demand MCP snippet tools.

![Code Explorer IDE with Markdown split preview, floating TOC, and Problems panel](docs/assets/showcase/code-workbench-markdown.jpg)

> Deep dive: [Code Workbench & IDE](docs/features/code-workbench-and-ide.md)

### 3. Git Workspace, Worktrees & Parallel Branch Orchestration

- **Git Board & AI Commit Planning**: Review file diffs, branches, and commit history in one panel; run **Quick AI Commit** or iteratively refine **AI Multi-Commit Planning** in natural language before creating local commits.
- **Isolated Worktrees & Parallel Branch Workbench**: Spin up isolated Git worktree sessions from any branch or commit; split larger tasks into parallel waves with `exclusivePaths` / `sharedAppendPaths` boundaries, Dry-Run merge matrix checks, and checkpointed merges.

![Git Workspace branch history and commit diff detail view](docs/assets/showcase/git-workspace-history.jpg)

> Deep dive: [Git Workspace & Parallel Branches](docs/features/git-and-parallel-branches.md)

### 4. Interactive Terminal & Controlled Browser

- **Session-Aware PTY Terminal & Task Console**: Open interactive shells in the session's active directory (including worktrees) or run auto-discovered `npm` and project scripts via **Task Runner**; hiding the panel keeps processes alive.
- **Controlled Browser & Human Takeover**: 13 CDP MCP tools for navigation, DOM reads, screenshots, and guarded interaction (clicks and typing require approval); take over manually for sign-ins or CAPTCHAs and hand control back seamlessly, with Vimium support.

![Code Workbench with the bottom Task Console showing auto-discovered npm scripts](docs/assets/showcase/terminal-workbench.jpg)

> Deep dive: [Terminal & Controlled Browser](docs/features/terminal-and-browser.md)

### 5. Plugin Ecosystem, Skills / MCP & Multi-Model Gateway

- **8 Official Plugins Out of the Box**: `Code Explorer IDE`, `API Studio`, `Git Release Pilot`, `Task Runner`, `Project Memory`, `Agent Guard`, `Notify Hub`, and `Todo Kanban`, running on a dual-track Tier 1 (`sandboxed`) and Tier 2 (`trusted-host`) architecture.
- **Open Capabilities**: Discovers project and host `.claude/skills/` and `.claude/commands/`, bundles a 22-entry curated MCP catalog (Streamable HTTP / stdio with `#` per-tool authorization), and includes 11 model provider presets plus the Shunt managed relay and local Ollama.

![API Studio executing a live local request and rendering formatted JSON](docs/assets/showcase/plugins-api-studio.jpg)

> Deep dive: [Plugins, Skills, MCP & Model Gateways](docs/features/plugins-and-extensions.md)

### 6. Scheduled Automation, Telegram Remote & Quick Actions

- **Dual-Executor Schedules**: Run both **AI Agent tasks** and **local Bash script tasks** across 6 timing modes (`manual`, `once`, `interval`, `daily`, `weekly`, `cron`) plus webhook triggers, with output-hash change detection, callback chaining, and failure circuit breakers.
- **Telegram Channel & Keyboard-First Navigation**: Private-chat pairing, `/menu` `/status` `/stop` commands, mobile inline approval cards, voice transcription, and alert delivery; on desktop, jump anywhere with `Ctrl+Shift+K` Quick Actions and `Ctrl+Shift+;` chord navigation.

![Scheduled Automation panel listing seeded AI Agent and Bash script tasks](docs/assets/showcase/automation-schedules.jpg)

> Deep dive: [Automation, Telegram & Quick Actions](docs/features/automation-and-remote.md)

## Permission Tiers & Boundaries

Switch permission tiers directly from the session composer:

| Tier | File Read / Search | File Write / Edit | Shell Commands | Skill `` !`cmd` `` Injection | Mid-Run Switch | Best For |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Read-Only (`readonly`)** | Auto (in project) | Blocked | Blocked | Disabled | Next run | Code exploration, reviews, planning |
| **Controlled Edits (`approval`)** | Auto (in project) | Per-action approval | Per-action approval | Disabled | Live switch | Careful edits and controlled debugging |
| **Auto Edits (`auto_edits`)** | Auto (in project) | Auto (in project) | Per-action approval | Disabled | Live switch | Fast coding loops with guarded shell execution |
| **Native Trust (`trusted`)** | OS user permissions | OS user permissions | OS user permissions | Native execution | Next run | Full local development matching Claude CLI |

> See [Unified Execution & Approval Decision](docs/decisions/2026-12-06-unified-native-execution-and-approval.md) for details. Controlled modes enforce path validation, pre/post-approval baseline checks, and isolated execution, but are not a full OS sandbox; stopping a run does not roll back already-written files.

## Quick Start

### Prerequisites

- **Node.js**: `>= 24` (pinned version recommended in `.node-version` / `mise.toml`)
- **Platform Status**: Linux x64 is the primary verified platform; Windows and macOS currently ship candidate build/install scripts without full platform sign-off.

### Option 1: Install Desktop Package (Linux x64)

If you have local packages under `dist/linux/`:

- **Arch / Omarchy**:
  ```sh
  sudo pacman -U ./dist/linux/atelier-0.2.0-1-x86_64.pkg.tar.zst
  ```
- **Portable tarball**:
  ```sh
  tar -xf dist/linux/atelier-0.2.0-linux-x64.tar.zst -C <empty-dir>
  ./atelier/atelier
  ```

Desktop builds store data in `$XDG_DATA_HOME/atelier` (default `~/.local/share/atelier`). Override with an absolute `ATELIER_DATA_DIR`, or migrate existing data with `atelier --import-data`. See [Linux Release Decision](docs/decisions/2026-11-20-linux-release.md).

### Option 2: Run from Source

```sh
git clone https://github.com/CoderLambert/atelier-handoff.git
cd atelier-handoff
npm ci
```

- **Electron desktop dev mode** (auto-rebuilds on `git pull` / branch switch and restarts once active runs and terminals finish):
  ```sh
  npm run desktop
  ```
- **Local web workbench** (`http://127.0.0.1:4317`):
  ```sh
  npm start
  ```
- **Hot-reload dev** (two terminals, open `http://127.0.0.1:5173`):
  ```sh
  npm run dev:server
  npm run dev
  ```

On first launch:
1. Open **Settings → Models & Gateway** to configure a model provider (or sign in via built-in Shunt / external gateway).
2. Click **Choose Folder…** to bind a local project and start a session.

## Configuration & Data

`.env` in the repository root is loaded automatically and excluded from Git. See [.env.example](.env.example):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ATELIER_PORT` | `4317` | Local HTTP port (bound to `127.0.0.1` only) |
| `ATELIER_DATA_DIR` | `.data/` (Desktop: `~/.local/share/atelier`) | Root for SQLite, attachments, artifacts, and browser profile (single-writer lock) |
| `ATELIER_GATEWAY` | `http://127.0.0.1:3001` | Default external gateway URL (UI settings take precedence) |
| `ATELIER_NATIVE_EXECUTION` | `1` (paired Linux desktop) | Set `0` to disable native execution and interactive terminals |
| `ATELIER_DISABLE_SUBAGENTS` | unset | Set `1` to disable new subagent delegation |

## Keyboard Shortcuts

| Shortcut (`Command` on macOS) | Action |
| :--- | :--- |
| `Ctrl+Shift+K` | Open Quick Action Launcher (fuzzy-search panels, commands, schedules) |
| `Ctrl+;` | Search and switch sessions |
| `Ctrl+Shift+;` | Chord navigation (`H`/`L` sidebars, `G`/`T`/`B` Git/Terminal/Browser, `I` focus composer, `1`/`2` chat/tickets, `Z`/`X` zoom) |
| `Alt+Shift+G` | Focus the right-hand tool rail |
| `Ctrl+Shift+\`` / `Ctrl+Shift+\` | Fullscreen terminal / fullscreen active side panel |
| `Alt+Shift+W` | Close active right-hand tool panel |

All global bindings can be customized or disabled under **Settings → Shortcuts**; inside the Code Workbench, Vim mode also provides progressive `Space` Leader keytips.

## Contributing & Development

Read [AGENTS.md](AGENTS.md) before contributing.

### Checks & Tests

```sh
npm run format:check          # Check formatting with Oxfmt (npm run format to fix)
npm run check:headers         # Verify file maintenance headers
npm run check:docs            # Verify links, anchors, and showcase image sizes (<= 300 KB)
npm run check                 # Architecture, cycle, query, i18n, UI, AST, Knip gates & full tsc
npm run check:lint:type-aware # Run type-aware Oxlint static analysis
npm run build:plugins         # Build all official plugins (npm run check:plugins to verify)
npm run desktop:build         # Build desktop main, preload, and frontend bundles
npm test                      # Run backend, frontend, and plugin test suites
npm run test:cross-platform   # Run cross-platform primitive tests
npm run test:e2e:affected     # Run Playwright web E2E specs affected by current changes
```

> Showcase screenshots under `docs/assets/showcase/` are generated and compressed via `npm run docs:screenshots` (after building the frontend) using the **Atelier Classic** theme (supports `-- --list` and `-- --only <id>` for incremental recapture).

### Packaging & Live Verification

- **Linux x64 packaging**: `npm run package:linux` / `npm run smoke:linux -- --help` (see [Linux Release Decision](docs/decisions/2026-11-20-linux-release.md))
- **Windows source build & packaging**: `npm run package:windows` / `npm run install:windows` (see [Windows Build Guide](docs/windows-source-build.md))
- **Live model acceptance**: start an isolated server and run `npm run test:live -- --authorized` (consumes real model quota)

### Repository Layout

```text
desktop/                  Electron main process, preload, typed RPC, embedded browser & Telegram channel
frontend/src/             React 19 + Redux + TanStack Query/Router workbench UI
server/                   HTTP routes, SQLite/Drizzle store, Claude Agent SDK harness, permissions & domain modules
shared/                   Shared Zod schemas, provider presets, and shortcut defaults
examples/plugins/         8 official workbench plugins (source and built bundles)
packages/markdown/        Standalone Markdown rendering workspace package
scripts/                  Architecture/UI/i18n/AST/Knip gates, build, packaging, smoke, and screenshot scripts
tests/                    Server, cross-platform primitive, and Playwright E2E tests
docs/                     Feature guides (features/), architecture decisions (decisions/), and dev docs
```

## Further Reading

- **Feature Guides**: [Overview](docs/features/README.md) · [Chat & Permissions](docs/features/agent-chat-and-permissions.md) · [Code Workbench](docs/features/code-workbench-and-ide.md) · [Git & Parallel Branches](docs/features/git-and-parallel-branches.md) · [Terminal & Browser](docs/features/terminal-and-browser.md) · [Plugins & Extensions](docs/features/plugins-and-extensions.md) · [Automation & Remote](docs/features/automation-and-remote.md)
- **Architecture & Decisions**: [Desktop Roadmap](openspec/roadmaps/build-atelier-desktop/roadmap.md) · [Unified Execution & Permission Tiers](docs/decisions/2026-12-06-unified-native-execution-and-approval.md) · [Claude Code Comparison](docs/claude-code-comparison.md) · [Parallel Branch Workbench Design](docs/parallel-branch-workbench-design.md)
- **Extensions & Guides**: [Plugin Development Guide](docs/plugin-development.md) · [Panel Development Guide](docs/panel-development.md) · [Git Worktrees & Dev Sessions](docs/decisions/2026-11-24-git-development-sessions.md) · [Local Release Notes](docs/local-release.md)
- **OpenWiki**: [OpenWiki Quickstart](openwiki/quickstart.md) · [OpenWiki MCP Adapter](docs/decisions/2026-11-27-atelier-openwiki-mcp.md)
