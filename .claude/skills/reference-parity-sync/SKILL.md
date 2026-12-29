---
name: reference-parity-sync
description: Runs an end-to-end reference-driven product parity workflow against an official demo, live competitor, or benchmark application. Use whenever the user wants to benchmark against a reference product, deeply audit an official demo, build a feature parity matrix, sync missing UX/functional capabilities, or run side-by-side product research, implementation, and adversarial QA acceptance.
---
# Reference Parity Sync

Drive product parity against an official demo or reference product through four verifiable gates: live interactive discovery, collaborative scope lock, matrix-driven implementation, and independent side-by-side acceptance.

## When to Use

- Auditing an official demo or reference product to understand why the current product feels behind.
- Synchronizing features, interaction patterns, or visual hierarchy from a reference app without blind copying.
- Planning multi-phase parity sprints that combine product research, engineering delivery, and QA sign-off.
- Verifying whether claimed parity items genuinely match the reference product in behavior and visual polish.

## Workflow

### Phase 1: Live Interactive Discovery (Anti-Hallucination Audit)

Never infer a reference product's behavior from a single static screenshot or marketing page. Missing hidden menus, hover states, and empty/error states leads to shallow clones.

1. Identify the exact reference target (live demo URL, screenshots, or local app) and the user's current build.
2. Explore the reference product interactively in a real browser (or inspect every provided state screenshot). Exercise primary flows, secondary menus, dropdowns, keyboard shortcuts, empty states, loading states, and error states.
3. Record only observable signals rather than vague taste adjectives (avoid "clean" or "modern"). Capture concrete metrics such as clicks to primary task, layout hierarchy, column structure, control density, and state transitions.
4. Mark any area that could not be observed directly as `unverified` instead of guessing.
5. Create or update a living `PARITY_MATRIX.md` in the workspace or project docs directory with atomic, testable items:

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| P1-01 | Address Bar | Single capsule with read-only BaseURL chip + editable path + split Send button | Separate Select and full-URL Input | High | Pending | Gap |

### Phase 2: Collaborative Scope Lock

Do not jump straight into coding after discovery. Aligning scope with the user prevents copying irrelevant complexity and preserves the product's own strengths.

1. Present the highest-impact gaps from `PARITY_MATRIX.md` grouped by workflow area.
2. Classify each item with the user into one of three decisions:
   - `Must-Match`: Core workflow or UX gap that should match or beat the reference bar.
   - `Intentional-Divergence`: Deliberately different or superior because of the host platform's unique capabilities (record the rationale).
   - `Defer`: Explicitly out of scope for the current sprint.
3. Lock a concrete sprint slice (typically 4 to 8 atomic items) before editing code.

### Phase 3: Matrix-Driven Implementation

Every engineering change must trace back to an explicit `PARITY_MATRIX.md` ID so nothing is declared "done" with only a superficial shell.

1. Implement each locked item end-to-end across data model, core logic, UI, and state persistence.
2. Verify all interaction states for the item: default, active/hover, empty, loading, error, keyboard navigation, and light/dark theme contrast.
3. Write or update automated unit/integration tests covering the new behavior and edge cases.
4. Update `PARITY_MATRIX.md` status from `Gap` to `Ready for QA` only after local tests and builds pass.

### Phase 4: Independent Side-by-Side Acceptance

Avoid author self-approval. Separate verification catches subtle regressions and visual hierarchy drift that the implementer overlooks.

1. **Functional & Regression QA**: Execute every `Ready for QA` user flow against the running build, verify edge cases, and confirm automated regression tests fail before a fix and pass after.
2. **Visual & Interaction Comparison**: Capture live rendered screenshots of the updated build in the same scenarios as the reference product. Compare side-by-side against the observable signals logged in `PARITY_MATRIX.md`.
3. **Independent Reviewer Pass**: Dispatch an isolated read-only reviewer subagent (or run the user's code-review and UI/UX audit skills if available) with the `PARITY_MATRIX.md` slice, git diff, and screenshots to audit for missing states, accessibility gaps, or parity drift.
4. **Evidence-Based Status Flip**:
   - Mark an item `Verified` only when automated tests pass and visual/behavioral evidence matches the locked decision.
   - Mark partial implementations `Best-Effort` with explicit remaining gaps noted.
   - Log recurring pitfalls in a short `Lessons Learned` section at the bottom of `PARITY_MATRIX.md` for future sprints.

## Gotchas

- **Static-HTML or single-screenshot illusion**: Always note what was actually clicked and verified vs. `unverified` so the team never mistakes assumptions for facts.
- **Cosmetic-only parity**: Matching button colors while missing keyboard shortcuts, auto-add table rows, or error-state handling still feels inferior to users. Always audit the full state machine of each control.
- **Scope creep**: Official reference products often represent years of work. Enforce `Must-Match` vs. `Defer` per sprint so every cycle ships cleanly and gets verified.
- **Stale parity matrix**: Always update `PARITY_MATRIX.md` in the same commit or handoff as the verified code so it stays the single source of truth across sessions.
