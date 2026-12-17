# Code Explorer IDE (Tier 2 Reference Plugin)

Full-stack Tier 2 (`trusted-host`) reference plugin demonstrating the complete Atelier Workbench DSH-grade IDE plugin architecture (Phases M1–M4):

- **Native Host UI Slots** (`sidebar-section` file tree + `status-bar` live Git branch indicator) sharing the host React singleton via Import Map (`import React from 'react'`).
- **Multi-Tab Surfaces** (`code-viewer` using `sdk.ui.components.CodeViewer` + `diff-viewer` using `sdk.ui.components.DiffBlock`) with `{ pluginId, surfaceId, resourceKey }` tab deduplication.
- **Extension Host & WS Streaming**: `worker/index.mjs` uses bidirectional `host-call` IPC (`fs`, `git`, `terminal`) and `stream.readFileChunks` with 256 KiB credit-window backpressure.
- **Dual-Engine Agent Hooks**: `beforePromptAssemble`, `beforeToolCall`, `afterToolCall`, and `onRunCompleted`.
- **Dynamic Slash Commands**: `/explain` (`mode: "prompt"`) and `/repo-summary` (`mode: "worker"`).

## Local Install

1. Enable **Trusted Host Plugins** (`allowTrustedHostPlugins`) in Atelier Settings → Plugins.
2. Install this directory (`examples/plugins/code-explorer-ide`) as a local plugin and confirm the Tier 2 trust gate.
