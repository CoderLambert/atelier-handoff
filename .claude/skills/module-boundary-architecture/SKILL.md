---
name: module-boundary-architecture
description: Enforces single-responsibility file decomposition, folder-over-prefix aggregation, directory sibling purity, and strict barrel/layer dependency boundaries for TypeScript, React, Node.js, and Electron codebases. Use whenever planning new modules, creating files, refactoring oversized files, reorganizing messy directories, or auditing module and folder structure before writing or merging code.
---
# Module Boundary Architecture

Keep codebases navigable, modular, and resilient to AI agent drift by enforcing single-responsibility files, cohesive subdirectories without redundant filename prefixes, pure directory ownership, and explicit public barrel boundaries.

## When to Use

- Planning file placement and folder layout for a new feature, plugin, or backend domain
- Refactoring oversized files (God files) that mix multiple responsibilities
- Cleaning up flat directories where unrelated modules sit side-by-side or filenames repeat module prefixes
- Auditing a branch, PR, or existing module for structural drift and dependency leaks
- Setting up or tightening repository architecture rules and static checks

## Steps

### 1. Classify Ownership Before Creating Any File

Before creating or moving a file, assign it to exactly one architectural layer and one domain owner. Placing business logic in host shells or transport layers is the primary driver of flat, mixed directories.

- **Shared contracts (`shared/`)**: Pure cross-end types, Zod schemas, constants, and i18n catalogs. Zero upward dependencies on frontend, server, or desktop runtime APIs.
- **Backend transport (`server/http/`)**: Thin route registration, request parsing, and response mapping only. Move archive parsing, file watchers, and business workflows into `server/modules/` or `server/infra/`.
- **Backend domains (`server/modules/<domain>/`)**: Self-contained domain services, protocol clients, and domain helpers.
- **Composition roots (`server/runtime/`, `frontend/src/app/`)**: Thin wiring, lifecycle management, and layout shell only. Never place rich business dialogs, heavy domain views, or multi-capability adapters directly inside host shell folders.
- **Frontend features (`frontend/src/features/<feature>/`)**: Cohesive user-facing capabilities with their own UI, state/hooks, helpers, and styles.
- **Plugins (`examples/plugins/<plugin>/`)**: Apply the same internal modularization rules as the host app so plugins do not grow into monolithic single-file bundles.

### 2. Enforce Folder-Over-Prefix Aggregation

Eliminate redundant filename prefixes and flat sprawl by using directories to express module namespaces.

- **Apply the Rule of 2-3**: As soon as 2 or more files share a domain prefix (for example, `archive-tar.ts`, `archive-preview.ts`, `archive-common.ts`) or serve the same sub-capability, aggregate them into a dedicated subdirectory (`archive/tar.ts`, `archive/preview.ts`, `archive/common.ts`, `archive/index.ts`).
- **Drop redundant prefixes inside folders**: Once files live inside `git/` or `branch-wave/`, name them `diff.ts`, `status.ts`, `dialog.tsx`, and `control-bar.tsx` instead of `git-diff.ts` or `branch-wave-dialog.tsx`.
- **Keep flat only for true singletons**: Leave a module as a single file only when it stays under 250 lines and has no companion types, sub-components, or helper files.

### 3. Enforce Directory Sibling Purity

Every directory must have a single clear organizing axis: either a technical layer (such as `http/`, `infra/`, `components/ui/`) or a cohesive domain module (such as `features/branch-orchestration/`, `modules/lsp/`).

- **Audit sibling files**: Inspect the target directory before adding a file. If unrelated domains already sit side-by-side (for example, a business workflow dialog living inside a generic browser shell folder), extract the foreign domain into its own feature or module directory rather than adding more siblings.
- **Limit flat directory fan-out**: When a directory accumulates more than 8-10 non-index source files, group related files into cohesive subdirectories by sub-capability.
- **Avoid catch-all dumping grounds**: Do not expand generic files like `utils.ts`, `helpers.ts`, `types.ts`, or `store.ts` with unrelated domain logic; co-locate helpers and types inside the domain folder that owns them.

### 4. Apply Single Responsibility (SRP) Decomposition Thresholds

Each file should have one primary reason to change. Oversized files bloat agent context, hide coupling, and increase merge conflicts.

- **Soft review threshold (300-400 lines)**: Pause and check if the file mixes distinct concerns (for example, UI rendering + network I/O + state persistence, or protocol transport + business orchestration).
- **Mandatory split threshold (600+ lines)**: Split the file along clear responsibility axes before adding new features to it, unless it is a pure declarative table or generated artifact.
- **Backend split axes**: Separate protocol/transport clients, lifecycle managers, capability adapters (filesystem, git, credentials, workspace), and pure domain transforms.
- **Frontend split axes**: Separate container/orchestration views, presentational sub-components, state stores/hooks, and pure formatting/validation utilities. When extracting React hooks, preserve async generation/mount guards and cleanup-before-snapshot ordering; when splitting files imported by NodeNext tests or configs, keep explicit `.js` extensions on relative imports.
- **CSS and test split axes**: Split monolithic stylesheets (> 500 lines) and mega test suites (> 1,000 lines) by sub-feature or behavioral area to mirror the source tree.

### 5. Lock Public Barrels and Dependency Boundaries

Make module boundaries enforceable so refactoring internals never cascades across the repository.

- **Expose explicit barrels**: Every multi-file module or feature directory provides a root `index.ts` with explicit named exports. Avoid blind `export *` that leaks internal helpers.
- **Forbid deep cross-module imports**: External callers, including composition roots (`server/runtime/`, `frontend/src/app/`), must import from a module's root `index.ts`, never from internal files.
- **Prevent DTO duplication and naming collisions**: Keep shared cross-end DTOs in `shared/` as the single source of truth. If two layers need different fields for a similar concept, give them distinct layer-specific names rather than reusing the same type name with different meanings.

### 6. Run Pre-Flight Structural Verification

Before finalizing a new module or refactor, verify every constraint with concrete checks:

1. List files in touched directories and confirm zero repeated module prefixes inside subdirectories and zero unrelated domain siblings.
2. Format first, then check line counts of modified and created files (`wc -l`) against the 400-line soft target and 600-line split threshold (borderline files can cross 600 after formatting).
3. Verify all cross-module imports go through root `index.ts` barrels with no upward or circular dependencies.
4. Run the repository's typecheck and architecture/dependency gates (for example, `npm run check`, `dependency-cruiser`, and relevant test suites) and confirm zero new violations.

## Gotchas

- **Over-fragmentation (micro-folder explosion)**: Do not wrap a single 50-line helper in its own folder with an `index.ts`. Wait until there are 2+ related files or a clear multi-part sub-domain before creating a subdirectory.
- **Barrel-only cosmetic refactoring**: Moving a 1,500-line God file into a subfolder without splitting its responsibilities does not solve SRP. Always decompose mixed concerns when relocating.
- **Forgotten composition roots and plugins**: Static dependency rules often cover `modules/` and `features/` while skipping `runtime/`, `scripts/`, or `examples/plugins/`. Apply the same boundary discipline in those directories even if automated gates do not yet block them.
- **Big-bang directory rewrites**: Never reorganize an entire repo in one commit. Migrate one module or feature at a time in small, verifiable batches that keep tests and imports green at every step.
