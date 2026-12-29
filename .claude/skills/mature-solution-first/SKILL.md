---
name: mature-solution-first
description: Enforces production-grade, mature-solution-first feature development before writing code. Use whenever designing, planning, implementing, or upgrading any non-trivial feature, subsystem, protocol integration, editor capability, file watcher, diff/sync engine, parser, scheduler, or workflow so agents reuse proven open-source libraries and industry-standard patterns instead of hand-rolling fragile shortcuts.
---
# Mature Solution First

Build every non-trivial feature on battle-tested libraries, existing repository dependencies, and proven production patterns rather than ad-hoc DIY shortcuts.

## When to Use

- Designing or implementing any new feature, subsystem, or architectural upgrade.
- Integrating protocols or infrastructure such as file watching, diffing, LSP, AST/CSS/config parsing, rich editors, virtualization, retries, or authentication.
- Reviewing a quick patch that might miss real-world production edge cases (atomic writes, concurrency races, large files, cursor/undo loss, cross-platform differences).

## Steps

### 1. Audit Existing Dependencies and Host Primitives First

Before designing custom logic, inspect `package.json` (and lockfiles) plus the repository's shared host modules (`server/runtime/`, `frontend/src/components/`, `shared/`).

- Reuse already-installed mature libraries (for example: `chokidar` for cross-platform file watching with atomic-save handling, `diff` for Myers line/char diffs, `vscode-languageserver-protocol` for LSP, `zod` for runtime validation) before introducing new dependencies or writing custom algorithms.
- Place reusable capabilities in shared host layers so every feature and plugin benefits instead of duplicating ad-hoc helpers inside one view or plugin.

### 2. Benchmark Against Mature Reference Implementations

Identify how production-grade tools in the same domain (such as VS Code, Zed, JetBrains, Chrome DevTools, or Postman) solve the problem and list the real-world edge cases they handle:

- **File sync and watching**: atomic write-and-rename inode replacement, debounced burst coalescing, external deletion, self-save echo suppression, large-file size caps, dirty-buffer immediate conflict banners, and minimal-diff edits that preserve cursor, scroll position, and undo stack.
- **LSP and protocols**: bidirectional server-initiated requests (`workspace/configuration`, `client/registerCapability`, progress tokens), dynamic capability updates, single-file/detached fallback modes, and bounded timeouts.
- **UI and editors**: keyboard accessibility, non-wrapping badges/tabs, dual-theme contrast, and zero full-state clobbering during live updates.

### 3. Reject Fragile Shortcuts Explicitly

Do not ship a "good enough for the happy path" shortcut when a mature approach is feasible in the same sprint:

- Avoid raw `fs.watch` on individual files when atomic saves are possible; use `chokidar` with `atomic` and `awaitWriteFinish`.
- Avoid full-document `setValue` overwrites for live editor sync; compute minimal edits via a proven diff library and apply them through `pushEditOperations` while preserving selection, scroll, and undo history.
- Avoid relying solely on internal hooks (such as AI tool callbacks) when external tools, terminals, or git commands can mutate the same state.

### 4. Verify Production Edge Cases Automatically

Pair every implementation with automated tests that exercise the exact real-world failure modes (atomic rename overwrites, external deletion, minimal-diff reconstruction, dynamic protocol registration, concurrency generations) and run the full repository check suite before finishing.

## Gotchas

- Reusing a mature library does not mean blindly trusting defaults: verify options like `depth`, `ignored`, `persistent: false`, and large-file fallback thresholds.
- Never add heavy third-party dependencies when a battle-tested library already exists in `package.json` or when a 10-line standard API genuinely covers all edge cases.
