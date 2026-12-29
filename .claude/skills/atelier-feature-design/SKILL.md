---
name: atelier-feature-design
description: Designs, critiques, and optimizes product features, agentic developer workflows, IDE workbench panels, and interactive prototypes using pragmatic utility filtering, Plan-First plus Optimistic Apply with Checkpoint rollback, quiet native-first surfaces, Undo-first error prevention, and three-part error diagnosis. Use whenever planning a new feature, writing a feature spec or PRD, designing AI edit or diff review flows, auditing UX friction, or refining interactive prototypes before implementation.
---
# Atelier Feature Design

A pragmatic feature design and UX review workflow for agentic developer tools and IDE workbenches. It optimizes for real daily developer leverage over demo theater: keeping the interface quiet when nothing is wrong, letting Agents edit directly under checkpoint protection, and reserving human gates strictly for high-consequence boundaries.

## When to Use

- Designing or scoping a new product feature, panel, or cross-module workflow before coding.
- Designing AI Agent interaction surfaces such as multi-file edits, checkpoints, diff review, inline hints, or automated fixes.
- Auditing or simplifying an existing prototype, wireframe, or user flow to eliminate approval fatigue and visual clutter.
- Turning a rough feature idea into an actionable spec with clear scope boundaries and failure recovery.

## Steps

### 1. Pragmatic Utility and Anti-Theater Gate

Filter out demo-ware before sketching UI or writing code.

- Define the primary Job-to-be-Done (JTBD) in one sentence: who uses this, what concrete daily friction it removes, and how often it occurs.
- Run the **Week-2 Survival Check**: ask whether a developer working 8 hours a day would keep this enabled or turn it off as noise. Cut always-on animations, redundant status panels, and manual bookkeeping buttons (such as manual snapshot managers) in favor of automatic behavior.
- **Native-First Placement**: prefer piggybacking on existing editor affordances (LSP diagnostic squiggles, Hover cards, gutter icons, SCM diff views, automatic per-task session state) instead of inventing a new permanent side panel.
- Map the critical flow end to end (happy path, empty state, dirty-buffer conflict, failure, and recovery) and explicitly list what is out of scope.

### 2. Plan-First, Optimistic Apply, and Checkpoint Rollback

Avoid per-hunk pre-approval friction ("Accept / Keep" clicking on every edit), which blocks compilers, tests, and hot reload while causing approval fatigue.

- Follow the three-stage agentic editing rhythm:
  - **Plan First (complex or cross-layer tasks)**: align on approach and constraints in read-only exploration before editing files.
  - **Optimistic Apply (default for code edits)**: let the Agent write directly to the workspace so `tsc`, linters, tests, and live preview verify real state immediately.
  - **Checkpoint and Targeted Revert**: create an automatic per-turn checkpoint so the user can revert the entire Run, a single file, or a single hunk after the fact without losing unrelated good edits.
- Classify every Agent action on two axes (reversibility and blast radius):
  - **Auto**: Read-only lookups, local indexing, and code edits covered by a turn checkpoint. Execute directly and log.
  - **Notify + Undo**: Reversible workspace state changes (toggling extensions, applying quick fixes, reverting a hunk). Execute immediately and surface a 5-to-10-second Undo toast.
  - **Confirm Gate (synchronous)**: Truly irreversible, external, or high-blast-radius actions (deleting files, shell commands with side effects like `rm`/`mv`, database migrations, security/auth policy changes, `git push`, external API writes). Require explicit confirmation with enough context to decide in under 30 seconds.
  - **Forbidden**: Out-of-policy or unsafe operations (force-pushing protected branches, bypassing security checks). Remove from the toolset rather than gating behind a button.
- Be explicit about recovery boundaries: session checkpoints cover file-tool edits, while shell scripts and external side effects rely on Git commits or Confirm gates.

### 3. Quiet Surfaces and Dirty-Buffer Protection

Stay out of the developer's way until intervention is genuinely needed.

- **Invisible When Clean**: architecture guards, rule checks, and budget monitors should stay silent when passing and surface only on violation via standard diagnostic squiggles plus Hover Quick Fix links.
- **Zero Code Occlusion**: never render inline blame pills, badges, or annotations that overlap or truncate source code. Place attribution in the gutter, Hover card, or muted end-of-line space that wraps cleanly.
- **Dirty-Buffer Protection**: only trigger non-destructive Ghost Diff or 3-way merge previews when the user has unsaved edits in the exact file the Agent wants to modify. Do not distract the user with live "Agent is reading" cursor animations during normal editing.

### 4. Three-Part Error Diagnosis and Undo-First Recovery

Make failures immediately actionable while preserving user work.

- Structure every surfaced error around three explicit parts:
  - **What happened**: plain-language summary and exact file/line location.
  - **Root cause**: why it failed in domain terms, not just a raw stack trace.
  - **Fix preview**: concrete proposed change or jump-to-source action shown before applying.
- Preserve user inputs (API request payloads, filters, unsaved code drafts) across errors and retries.
- Close the rejection loop: when a user reverts an Agent hunk or rejects a fix, offer optional quick-pick reasons that feed back into Agent context (capped at 1 automatic revision before pausing).

### 5. Simplicity Focus, Automation, and Keyboard Efficiency

Reduce chrome and steps-to-value while keeping power-user flows fast.

- Enforce one clear primary CTA per panel or view; demote secondary actions to subtle controls or progressive disclosure.
- Automate recurring state (per-task open tabs, active file, panel context) instead of asking users to manually save or name workspace snapshots.
- Pair discoverable UI controls with keyboard shortcuts and a fuzzy Command Palette (`Cmd+K` / `Ctrl+K`) for switching files, tasks, and tools in two keystrokes.

### 6. Pre-Implementation Verification Checklist

Before finalizing a feature spec or prototype, verify all six gates:

- Passes the Week-2 Survival Check (stays silent when clean; adds no permanent panel where native LSP/Hover/SCM suffices).
- Code edits default to Optimistic Apply + Run/File/Hunk Revert rather than mandatory per-hunk Accept clicking.
- Synchronous Confirm gates are reserved strictly for irreversible, destructive, or external actions.
- Unsaved user drafts are protected via dirty-buffer Ghost Diff without noisy always-on reading cursors.
- Every reversible click provides an Undo toast, and every error shows what happened, root cause, and fix preview while preserving input.
- Task context restores automatically without manual snapshot management, and `Cmd+K` covers core navigation.

## Gotchas

- **Keep/Accept fatigue**: Requiring the user to click "Accept" on every hunk breaks test-driven loops and wastes screen space. Default to applied state plus fast Revert.
- **Permanent nag panels**: Putting architecture rules, ADR docs, or line-count meters in a dedicated sidebar turns into wallpaper within days. Surface them only on violation via diagnostics and Hover.
- **Manual bookkeeping**: Adding "Save Snapshot" buttons forces users to manage tool state by hand. Bind workspace state automatically to tasks or conversations.
- **Inline code occlusion**: Absolute-positioned or unwrapping inline badges can cover code on narrow viewports. Keep annotations off the code text or in Hover/gutter slots.
- **False checkpoint safety**: Never imply that session checkpoints undo shell commands or external pushes; pair checkpoints with Git and Confirm gates.
