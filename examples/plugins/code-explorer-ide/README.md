# Code Explorer IDE (Tier 2 Reference Plugin)

Full-stack Tier 2 (`trusted-host`) IDE companion demonstrating the Atelier Workbench DSH-grade plugin architecture (Phases M1–M4):

- **Expandable File Explorer (`sidebar-section`)**: Lazy-loaded nested directory tree with inline SVG icons, live Git status badges (`M`/`A`/`D`/`U`), quick filter, **Changes** tab, and **Pinned** bookmarks persisted via `sdk.storage`.
- **Enhanced Code Preview (`code-viewer`)**: WS streaming (`stream.readFileChunks` with 256 KiB credit backpressure + RPC fallback), line/size stats, live in-file search with `highlightLines`, word-wrap toggle, one-click `@path` copy for chat prompts, pin toggle, and jump-to-diff.
- **Git Inspector (`diff-viewer`)**: Split changed-file list with per-file Unified/Split `DiffBlock` view plus a **History** tab powered by `git.log`.
- **Workspace Code Search (`workspace-search`)**: Fast bounded workspace text/regex search (`search.grep`) with grouped results that open files directly to the matching line.
- **Interactive Status Bar (`status-bar`)**: Clickable Git branch & dirty indicator, quick Search trigger, and live AI tool-call activity counter updated via `worker.event`.
- **Dual-Engine Agent Hooks & Slash Commands**: Injects active branch + modified file context in `beforePromptAssemble`, tracks tool activity, exposes `code_explorer_list_files` / `code_explorer_search` MCP tools, and provides `/explain`, `/repo-summary`, `/search`, and `/commits`.

## Local Install

1. Enable **Trusted Host Plugins** (`allowTrustedHostPlugins`) in Atelier Settings → Plugins.
2. Install this directory (`examples/plugins/code-explorer-ide`) as a local plugin and confirm the Tier 2 trust gate.
