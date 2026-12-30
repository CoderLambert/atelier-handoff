---
name: guardrail-driven-sprint
description: Enforces steady, blind-spot-free feature and sprint delivery by pairing every feature increment with automated static contract checks, state lifecycle and failure-path tests, real-DOM dual-theme UI verification, and pre-push independent review. Use whenever planning or executing a development sprint, implementing multi-file client/worker features, hardening existing functionality, or continuing roadmap tasks so bugs are caught during implementation rather than piling up for post-hoc audits.
---

# Guardrail-Driven Sprint

Deliver feature sprints steadily without accumulating hidden regressions by embedding static contracts, behavioral tests, and real-DOM visual checks directly into each increment's definition of done.

## When to Use

- Executing multi-step feature sprints or parity roadmap items across frontend, state store, and backend/worker layers.
- Continuing incremental development on an active plugin, web app, or full-stack module where fast shipping previously left blind spots.
- Hardening completed features or establishing regression guardrails before starting the next sprint.

## Steps

### 1. Lock the Increment Scope and Invariants First

Before writing code for a sprint item, explicitly list the contracts it touches so blind spots are surfaced up front rather than discovered after merge:

- **5-Minute Design / ADR Red-Team Pre-Check**: For cross-module, core-runtime, or architectural increments, challenge the design before coding across four adversarial questions: (1) is any abstraction over-engineered or pseudo-microkernel; (2) who owns cleanup of child processes, PTYs, locks, and timers on mid-flight crash or disconnect; (3) are there cross-domain permission/gate bypasses; and (4) does a mature library or host primitive already solve this.

- **Cross-boundary contracts**: Every client-to-worker/API RPC method, request/response payload shape, and persistence schema.
- **State and concurrency invariants**: Tab/entity identity keys, optimistic update rollback behavior, async race conditions (such as in-flight requests finishing after local edits), and multi-case or multi-item isolation.
- **Security and data boundaries**: Secret storage and redaction across all output surfaces (UI, history, exports, code snippets, logs), redirect/SSRF isolation, and input size or precision bounds.
- **UI and theme invariants**: Host semantic theme tokens for both light and dark modes, focus stability during controlled input edits, empty/no-match states, and zero horizontal overflow inside constrained containers or modals.

Keep each increment small enough to verify completely before starting the next item. Do not batch multiple unverified features into a single sprint push.

### 2. Build Static Contract Guardrails Alongside Code

Do not rely on manual code reading to catch wiring drift. Add or update automated static assertions in the project test suite whenever adding new RPC methods, CSS classes, or theme tokens:

- **RPC/API Wiring Check**: Parse all client call sites (for example `sdk.worker.call('<method>')`) and assert every called method exists in the worker or server handler registry.
- **CSS Class and Token Check**: Parse all component class names matching the module prefix (for example `.as-*`) and assert every class is defined in the stylesheet; parse all `var(--*)` references and assert every non-host token is defined locally or belongs to the verified host token set.
- **Boundary Checks**: Run existing repository lint, architecture, type-safety, UI semantics, and build-freshness checks after each increment.
- **Mechanize & Prune Rules**: Whenever a recurring bug class can be enforced mechanically in `scripts/checks/`, `oxlint`, or `ast-rules`, add the automated check and prune duplicate prose rules so written guidelines stay concise and high-signal.
- **Hard-Zero vs. Boy-Scout Debt Triage**: Zero and lock small, high-leverage debt that blocks whole bug classes (e.g., `< ~60` type-aware/type-safety sites or 0-hit lint rules); for large semantic backlogs (`100+` sites such as disabled React Compiler rules or dead-export ratchets), lock a ratchet against regressions and clean opportunistically only in touched files instead of launching unsolicited repo-wide sweeps.

### 3. Write Behavioral Tests for Lifecycles, Not Just Happy Paths

Pure helper unit tests hide integration bugs in state stores and async flows. For every stateful feature, add tests covering:

- **Persistence and Failure Rollback**: Verify that async save or secret-write failures roll back optimistic UI state or surface the error cleanly without leaving stale dirty flags.
- **Concurrency and Stale-Response Protection**: Verify that an in-flight async action (such as sending a request or refreshing data) does not overwrite newer local user edits made while the action was running.
- **Identity and Cleanup**: Verify that switching, cloning, or deleting entities (tabs, cases, endpoints, items) preserves unique identifiers and prunes orphaned state.
- **Sandbox Failure Diffing**: Never weaken production security guards for container-sandbox-only limitations, but always diff full-suite runs against known sandbox-only failures so any failure outside that known set immediately blocks delivery.
- **Edge Inputs**: Verify malformed payloads, extreme numeric bounds, duplicate keys, and cross-origin or empty-value cases.

### 4. Verify Real DOM Behavior and Dual-Theme Visuals

Build passes and Node unit tests cannot catch React focus loss, CSS grid overflow, or dark-mode contrast failures. Before marking any UI-touching increment done:

- **Interactive Real-DOM Smoke Check**: Mount the changed views in headless Chromium (injecting HTML/CSS via `about:blank` if localhost navigation is blocked) and assert real user flows: typing in controlled inputs keeps `document.activeElement` stable, add/delete actions update the DOM cleanly, search no-match states expose a working clear action, and console exceptions remain empty.
- **Layout Overflow Assertion**: Programmatically assert `scrollWidth <= clientWidth` on modals, forms, and grid rows. Always use `minmax(0, ...)` and `min-width: 0` on CSS grid tracks containing text inputs.
- **Light and Dark Theme Visual Inspection**: Render with the actual host light and dark CSS tokens (such as `--ui-card`, `--ui-background`, `--ui-foreground`, `--ui-muted-foreground`, `--ui-border`) and visually inspect screenshots for contrast, alignment, and clipping.

### 5. Run Independent Review Before Declaring Done

Never rely solely on self-review after a multi-file change:

- Dispatch an isolated read-only reviewer subagent against the git diff and full modified files (combining code review with security or UI/UX audit checklists when those layers changed).
- Fix every Critical and Important finding, add a regression test or static guardrail for each class of bug found, and re-verify before committing.
- Update the sprint/parity tracker status to verified only after all automated gates, real-DOM checks, and independent review pass.
- Stage only files belonging to the task (never blindly stage unrelated build artifacts or untracked dependencies), commit cleanly, and push once verified locally.

## Gotchas

- **Do not defer tests to a "hardening sprint"**: Every bug left for later multiplies across subsequent sprints. Pair each feature with its contract, lifecycle, and DOM check immediately.
- **Avoid mock-only theme variables**: Using incomplete mock CSS variables during headless screenshots can hide or fabricate contrast issues. Pull the real host token names from the host stylesheet.
- **Never treat a green build as functional proof**: TypeScript and bundlers do not verify missing CSS classes, unmounted RPC handlers, React key remounting on input change, or CSS grid overflow.
- **Clean up browser processes safely**: Always record the exact spawned Chromium PID and terminate only that PID in a `finally` block rather than killing processes by name.
