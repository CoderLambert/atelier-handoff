---
name: independent-code-review
description: Conducts an independent, full-context code review of git diffs, branches, or pull requests by dispatching an isolated reviewer subagent against requirements or ADRs and full modified files. Use whenever the user asks to review code changes, audit an implementation, review a PR or branch diff, or re-verify fixes before merging.
---

# Independent Code Review

Review code changes with an isolated reviewer subagent so findings are grounded in the actual work product rather than the author's session history.

## When to Use

- Reviewing completed feature implementations, branch diffs, or pull requests before pushing or merging.
- Re-auditing code after applying fixes from an earlier review round.
- Auditing an implementation against a design document, specification, or ADR.

## Steps

### 1. Gather Review Boundaries

Identify the exact git range and requirements baseline before starting the review:

- Determine `BASE_SHA` and `HEAD_SHA` (or staged/unstaged diff if uncommitted).
- Locate the governing requirements document, ADR, or user specification.
- Check `git diff --stat <BASE_SHA>..<HEAD_SHA>` to map all touched areas.

### 2. Dispatch an Isolated Reviewer Subagent

Spawn a dedicated `Independent Code Reviewer` subagent instead of reviewing your own diff inline. Isolating the reviewer prevents confirmation bias and keeps the review focused on the actual code rather than prior implementation assumptions.

Provide the subagent with only:

- Repository path, `BASE_SHA`, and `HEAD_SHA`.
- Path to the governing ADR, design spec, or concise requirements summary.
- Explicit read-only audit instructions (do not edit files during review).

### 3. Enforce Full-Context Audit Rules

Instruct the reviewer to follow these verification rules:

- **Read full modified files, not isolated diff hunks**: Code that looks fine in a diff can break surrounding invariants, error swallowing, lease/transaction ordering, or React state lifecycles.
- **Repo-Wide Contract & Caller Cross-Check**: Whenever the diff changes a shared contract, default registry or catalog (such as default LSP adapters, builtin skills, or MCP tool allowlists), shared types, or common UI primitives, grep across the entire repository for untouched callers and existing test baselines—do not stop at files inside the diff or newly added tests.
- **Adversarial Red-Team Pass**: Beyond checking ADR/spec compliance, actively challenge the design and implementation from three adversarial angles: (1) _design & abstraction soundness_ (fragile assumptions, hidden coupling, pseudo-microkernel wrappers); (2) _abnormal termination & ownership_ (who cleans up child processes, PTYs, locks, timers, and partial state on mid-flight disconnect or cancellation); and (3) _cross-domain & permission bypasses_ (alternate entry points, degraded/fallback modes, or tool/IPC gates skipping validation or authorization).
- **Mature-Solution-First / Anti-DIY Gate (Blocking)**: Flag any newly introduced hand-rolled wheel where a mature library in `package.json`, standard runtime/CLI tool, or proven reference IDE pattern applies — including custom file watchers (`fs.watch`), custom recursive directory/search walkers without `.gitignore`/ripgrep, custom diff or full-file replacement edits, hand-rolled HTML/AST/tag/CSS/config parsers, hardcoded protocol capability tables instead of dynamic negotiation, or deprecated editor/platform APIs (such as Monaco `deltaDecorations`). Treat unjustified DIY shortcuts on non-trivial infrastructure as **Important** (or **Critical** when they break real-world edge cases like atomic saves, undo/cursor preservation, or protocol compliance) and block merge until replaced or explicitly justified.
- **Prioritize real bugs and broken contracts**: Check logic errors, swallowed errors or silent false positives, **silent branch fallbacks during type-narrowing/refactors** (removing `!` or adding null guards that silently fall through to a different code path or empty payload instead of returning/throwing an explicit conflict/error), **extracted React hook lifecycles** (missing generation/mount guards on async callbacks, unmount timer cleanup, or snapshotting DOM styles before running prior cleanup), error-code mismatches across frontend and backend, race conditions/TOCTOU, state reset bugs, detached/empty edge cases, and degraded-mode early returns.
- **Audit security via concrete exploit paths**: Verify input validation, trust boundaries, path traversal, and fail-closed behavior with concrete attacker-controlled inputs rather than generic warnings.
- **Check spec/ADR compliance line by line**: Verify every explicit rule, exclusion, and error code against the implementation.
- **Check test coverage of failure paths**: Flag untested error paths, boundary conditions, and security guards, not just happy paths.
- **Verify before flagging**: Cite exact `file:line`, concrete trigger scenario, and root cause. Never flag hypotheticals or untouched legacy code.

### 4. Produce a Graded Review Report

Require the reviewer to return a concise, matter-of-fact report without flattery:

1. **Assessment**: One clear verdict (`Approve`, `Approve with Minor Comments`, or `Request Changes`) with brief rationale.
2. **Issues by Severity**:
   - **Critical**: Must fix before merge (correctness bugs, silent failures, security boundary breaches, data loss).
   - **Important**: Should fix before merge (broken degraded modes, unjustified DIY shortcuts/deprecated APIs, edge-case bugs, misleading UX, missing failure-path tests).
   - **Minor**: Optional polish or maintainability improvements.
     Each issue must include location (`file:line`), trigger scenario, root-cause analysis, and concrete fix guidance.
3. **Spec / ADR Compliance Table**: Item-by-item pass/fail summary (including Mature-Solution-First compliance).
4. **Strengths**: Brief factual highlights of solid patterns.

### 5. Act on Feedback and Re-Verify

- Fix all Critical and Important issues (and chosen Minor items), add regression tests for each bug found, and run risk-tiered local verification gates (targeted tests + static checks for localized changes; full affected test suite whenever a PR modifies shared contracts, default registries/catalogs, or core runtime/architecture).
- After committing fixes, dispatch a fresh review pass on the updated `BASE_SHA..HEAD_SHA` to confirm all issues are resolved and no regressions were introduced.

## Gotchas

- Never pass your implementation thought process to the reviewer; give it the commit range and spec only.
- Do not skip reading helper functions called by changed code. Swallowed exceptions inside called helpers are a common source of silent 200 OK bugs.
- Always check both sides of a cross-layer boundary (such as server error code prefixes vs. frontend switch cases, or Web-mode degradation vs. desktop-bridge guards).
