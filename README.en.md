<div align="center">

# atelier.

**A Local-First, Controllable AI Desktop Workbench for Your Projects**

[简体中文](README.md) · [English](README.en.md)

![Version](https://img.shields.io/badge/version-0.2.0-111827)
![Node](https://img.shields.io/badge/node-%3E%3D24-339933)
![Electron](https://img.shields.io/badge/Electron-45-47848F)
![Claude Agent SDK](https://img.shields.io/badge/Claude_Agent_SDK-0.3.332-D97757)
![Platform](https://img.shields.io/badge/Linux_x64-Verified-2563EB)
![Platform](https://img.shields.io/badge/Windows_%2F_macOS-Candidate-6B7280)

</div>

**atelier.** wraps the execution and tool-calling capabilities of the Claude Agent SDK into a **local-first, transparent, and permission-controlled** desktop workbench. Bind local repositories in a single window, collaborate with AI across code, terminal commands, Git commits, and web pages, and inspect every tool receipt, approval diff, and artifact snapshot.

![atelier Workbench and Git Panel](docs/assets/workbench-git.jpg)

## Why atelier.

- **Four-Tier Permission Model**: Switch per session between read-only analysis, per-action approval, automatic code edits (with command approvals kept intact), and native trust—backed by live diff previews and baseline verification.
- **Built Around Real Dev Workflows**: Integrated Git diff & AI commit planning, isolated Git Worktree dev sessions, multi-tab embedded terminal, and an in-app browser with instant human takeover for sign-ins.
- **Multi-Provider & Extensible**: Built-in Anthropic protocol bridge supporting major model providers and local Ollama, plus native discovery for project/host `.claude/skills`, `.claude/commands`, and MCP servers.
- **Local-First Data Ownership**: Sessions, run traces, approvals, attachments, and artifacts live locally in SQLite and your private data directory—with migration and backup support.

## Core Features

### 1. Chat & Agent Execution

- **Streaming & Full Traceability**: Live responses, structured tool receipts, parallel subagent tracking, token usage, and full run traces.
- **Parallel Same-Directory Sessions**: Aligned with Claude Code CLI—run multiple concurrent sessions on the same project directory (global cap of 3), while preserving per-session exclusion, nested directory overlap guards, and side-chat isolation.
- **Long-Session Control**: Conversation branching (Fork), Rewind, Side Chat, queued follow-ups with live/priority insertion, `/plan` read-only planning, `/compact` context compaction, and workspace-free standalone chats.
- **Rich Attachments & Artifacts**: Upload and preview code/text, PDF, DOCX, XLS/XLSX, images, and audio/video; explicitly published outputs are stored as immutable artifact snapshots linked to their originating run.
- **Input Assist**: Multi-protocol voice transcription (STT) and one-click text enhancement.

### 2. Integrated Workbench Panels

- **Git Board & AI Commits**: Review staged/unstaged diffs, branches, history, and worktrees in the side panel; run **Quick AI Commit** or **AI Multi-Commit Planning** (iteratively refine commit groups in natural language before creating local commits).
- **Isolated Worktree Sessions**: Spin up isolated Git worktrees from any branch or commit, with snapshot checks on archive and one-click restoration on reopen.
- **Embedded Interactive Terminal**: Open multiple interactive shells in the session's active directory (including worktrees) on Linux x64 desktop; hiding the panel keeps shells alive within the same runtime.
- **Built-in Browser & Human Takeover**: Grant per-project browser access for navigation, reading, screenshots, and interaction (clicks/typing require approval in controlled mode), take over manually at any time, and preview downloads in-app.

![Demo: review diffs, launch AI commit from Quick Actions, and browse branches & history](docs/assets/workbench-git-flow.gif)

<p align="center"><sub>Demo: review file diffs in the Git panel, launch AI commit from Quick Actions, and browse branches and history</sub></p>

### 3. Permission Tiers & Boundaries

Switch permission tiers directly from the session composer:

| Tier | File Read / Search | File Write / Edit | Shell Commands | Skill `` !`cmd` `` Injection | Best For |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Read-Only (`readonly`)** | Auto (in project) | Blocked | Blocked | Disabled | Code exploration, reviews, planning |
| **Approval (`approval`)** | Auto (in project) | Per-action approval | Per-action approval | Disabled | Careful edits and controlled debugging |
| **Auto Edits (`auto_edits`)** | Auto (in project) | Auto (in project) | Per-action approval | Disabled | Fast coding loops with guarded shell execution |
| **Native Trust (`trusted`)** | OS user permissions | OS user permissions | OS user permissions | Native execution | Full local development matching Claude CLI |

> See [Unified Execution & Approval Decision](docs/decisions/2026-12-06-unified-native-execution-and-approval.md) for details. Controlled modes enforce path validation, pre/post-approval baseline checks, and isolated execution, but are not a full OS sandbox; stopping a run does not roll back already-written files.

### 4. Models, Search & Extensions

- **Unified Model Providers**: Built-in Anthropic bridge and external gateways (including Shunt), with presets for Volcengine (including Agent Plan), DashScope, DeepSeek, Zhipu, OpenAI, Google, and Ollama, plus per-session model and reasoning-effort selectors.
- **Multi-Backend Hosted Web Search**: Explicitly select search providers with streaming results and verifiable sources.
- **Skills & Commands**:
  - Automatically discovers project `.claude/skills/` and `.claude/commands/` (with main-checkout fallback for worktrees) as well as opt-in host `~/.claude/skills/` in native mode.
  - Invocable from the `/` menu with `argument-hint` display, per-session overrides via `/session-skills`, an app-wide global Skill library, GitHub skill package imports, and SkillHub browsing.
- **MCP & Versioned Project Agents**: Streamable HTTP and stdio MCP (with optional cross-project manual sharing and per-tool permissions via `#`), plus versioned project agents with pinned instructions, capabilities, skills, and MCP tools.

![Model Providers and Settings](docs/assets/workbench-settings.jpg)

### 5. Automation & Remote Access

- **Scheduled & Automated Tasks**: Dual executors for **AI Agent tasks** and **local Bash script tasks**, supporting cron/interval/manual triggers, output-hash change detection, chained callbacks, and failure circuit breakers.
- **Telegram Channel**: Private-chat pairing, session routing, mobile tool-approval cards, voice message transcription, and scheduled task alerts.
- **Productivity**: Bilingual UI (Chinese / English), `Ctrl+Shift+K` Quick Action Launcher, `Ctrl+;` session switcher, and `Ctrl+Shift+;` chord navigation (all customizable in Settings).

![Quick Action Launcher demo: fuzzy-search terminal, Git, browser, and scheduled tasks](docs/assets/workbench-quick-actions.gif)

<p align="center"><sub>Demo: press <code>Ctrl+Shift+K</code> to fuzzy-search terminal, Git, browser, and scheduled tasks from the Quick Action Launcher</sub></p>

## Quick Start

### Prerequisites

- **Node.js**: `>= 24` (verified on `24.21.0`)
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
| `Ctrl+Shift+K` | Open Quick Action Launcher |
| `Ctrl+;` | Search and switch sessions |
| `Ctrl+Shift+;` | Chord navigation (`H`/`L` sidebars, `G`/`T`/`B` Git/Terminal/Browser, `I` focus composer) |

All bindings can be customized or disabled under **Settings → Shortcuts**.

## Contributing & Development

Read [AGENTS.md](AGENTS.md) before contributing.

### Checks & Tests

```sh
npm run format:check        # Check Prettier formatting (npm run format to fix)
npm run check:headers       # Verify file maintenance headers
npm run check               # Architecture, dependency, query, i18n, UI checks & full tsc
npm run desktop:build       # Build desktop main, preload, and frontend bundles
npm test                    # Run backend and frontend test suites
npm run test:cross-platform # Run cross-platform primitive tests
```

### Packaging & Live Verification

- **Linux x64 packaging**: `npm run package:linux` / `npm run smoke:linux -- --help` (see [Linux Release Decision](docs/decisions/2026-11-20-linux-release.md))
- **Windows source build & packaging**: `npm run package:windows` / `npm run install:windows` (see [Windows Build Guide](docs/windows-source-build.md))
- **Live model acceptance**: start an isolated server and run `npm run test:live -- --authorized` (consumes real model quota)

### Repository Layout

```text
desktop/                  Electron main process, preload, typed RPC, embedded browser & channels
frontend/src/             React 19 + Redux + TanStack Query/Router workbench UI
server/                   HTTP routes, SQLite/Drizzle store, Claude Agent SDK harness, permissions & domain modules
shared/                   Shared Zod schemas and TypeScript contracts
packages/markdown/        Standalone Markdown rendering workspace package
scripts/                  Architecture/UI/i18n checks, build, packaging, and smoke scripts
tests/                    Server and real-SDK integration tests
docs/                     Architecture decisions, comparisons, and guides
```

## Further Reading

- [Desktop Roadmap](openspec/roadmaps/build-atelier-desktop/roadmap.md) · [Local Release Notes](docs/local-release.md)
- [Unified Execution & Permission Tiers](docs/decisions/2026-12-06-unified-native-execution-and-approval.md) · [Claude Code Comparison](docs/claude-code-comparison.md)
- [Git Worktrees & Dev Sessions](docs/decisions/2026-11-24-git-development-sessions.md) · [Panel Development Guide](docs/panel-development.md)
- [OpenWiki Quickstart](openwiki/quickstart.md) · [OpenWiki MCP Adapter](docs/decisions/2026-11-27-atelier-openwiki-mcp.md)
