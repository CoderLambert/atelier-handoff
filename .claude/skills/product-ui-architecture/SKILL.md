---
name: product-ui-architecture
description: Enforces design-first, component-first frontend UI architecture before writing JSX or CSS so agents never start from raw native HTML elements or improvised layouts. Combines surface-mode planning (Operate, Read, Persuade, Experience), DESIGN.md visual contracts, host/design-system primitive reuse, and hard web interface guidelines. Use whenever designing, building, or reshaping any new page, view, dashboard, IDE workbench, documentation panel, modal, drawer, or complex UI feature.
---
# Product UI Architecture

Design before coding and compose from established UI primitives rather than primitive browser defaults. This skill bridges architecture planning and implementation so every new screen has intentional hierarchy, balanced proportions, and production-grade craftsmanship from the first pass.

## When to Use

- Creating a new page, view, workspace panel, documentation reader, settings dialog, or complex drawer.
- Redesigning an existing screen whose layout feels cramped, sparse, or like raw unstyled form controls.
- Bootstrapping or maintaining a `DESIGN.md` design-system contract for a repository.
- Planning component structure and layout geometry before writing JSX or CSS.

## Core Principles

- **Read `DESIGN.md` before coding**: Check the repository root (or feature folder) for `DESIGN.md`. Honor its tokens, surface modes, spacing rhythm, and component primitives. If none exists on a multi-view product, propose and write a concise `DESIGN.md` first.
- **Pick the right Surface Mode before choosing aesthetics**:
  - **Operate** (IDEs, dashboards, tables, editors, toolbars): Prioritize precision, scannable density, aligned grid columns, predictable keyboard shortcuts, and restrained chrome.
  - **Read** (API docs, articles, changelogs, knowledge bases): Prioritize reading comfort, centered or balanced two-column width, safe Markdown/callout rendering, and clear typographic hierarchy.
  - **Persuade** (landing pages, pricing, onboarding): Prioritize clear value hierarchy, focal contrast, and decisive calls to action.
  - **Experience** (portfolios, showcases, canvases): Let the artifact lead while chrome recedes.
- **Design-system primitives first, never raw OS defaults**: Reuse the host UI kit, shadcn/Radix primitives, or shared custom components (`Select`, `Dialog`, `Switch`, `Tabs`, `Button`, `Input`). Never fall back to raw `<select>`, unstyled `<input type="radio">`, unstyled `<input type="checkbox">`, or visible raw `<input type="file">` controls.
- **Refinement preserves; redesign replaces**: When refining an existing product surface, keep established identity and working flows while fixing hierarchy, spacing, and contrast. When redesigning, define the replacement system cleanly instead of half-polishing a broken layout.

## Steps

### 1. Shape the Surface Before Writing Code (Two-Pass Rule)

Before emitting JSX or CSS for a new or reshaped view, write a brief internal design plan covering:

- **Surface Mode**: Operate, Read, Persuade, or Experience.
- **Layout Skeleton**: Grid tracks, drawer/split behavior at 1280px to 1920px, and how the main content centers or adapts when side panels open (no dead whitespace walls).
- **Primitive Mapping**: Exact host or shared components for every control (dropdowns, segmented radios, dialogs, tables, code/Markdown viewers).
- **Real-Data Stress Cases**: Long multi-line descriptions with Markdown/callouts, 10+ table rows, missing/empty states, and nested or referenced structures (`$ref`, linked records).

### 2. Build Layout Geometry with Explicit Tracks

- Use CSS Grid (`grid-template-columns: minmax(0, 1fr) <fixed>`) for paired inputs or label-value rows so `width: 100%` controls never crush `flex: 1` siblings.
- Give reading panes a centered adaptive container (`width: 100%; max-width: 960px; margin: 0 auto`) or a responsive two-column grid so wide screens stay balanced with or without drawers open.
- Prevent compact toolbar, tab-bar, and status-badge wrapping with `white-space: nowrap; flex-shrink: 0` and scrollable tab strips (`min-width: 0; overflow-x: auto`).
- Mount floating menus and custom selects via Portal with viewport-aware positioning and auto-flip so `overflow: auto` / `overflow: hidden` ancestors never clip them.

### 3. Elevate Data, Copy, and Content Presentation

- Render technical prose, descriptions, and doc strings with an XSS-safe Markdown renderer (inline code pills, lists, safe `http`/`https` links, and semantic callouts such as `> [!NOTE]` / `> [!WARNING]`). In edit mode, provide a Preview / Markdown toggle with generous editor height instead of cramping multi-line text into 2 rows.
- Include aligned header rows on every editable grid or parameter table so checkboxes and narrow columns are self-explanatory.
- Render read-only inline previews for indirect references (such as schema `$ref` models or linked entities) alongside jump-to-source actions so users can inspect structure without losing context.
- Write clear, active-voice UI copy from the user's perspective. Treat empty states as invitations to act and error states as direct explanations with recovery actions.

### 4. Enforce Hard Web Interface Guidelines Before Shipping

Run through these non-negotiable checks before finishing:

- **Theming & Contrast**: Use semantic CSS variables (`--ui-foreground`, `--ui-muted`, `--ui-border`, `--ui-primary`) with at least 4.5:1 contrast in both light and dark modes; never hardcode dark-on-dark hex values.
- **Typography & Numbers**: Use `font-variant-numeric: tabular-nums` on counts, latency, sizes, prices, and timestamps; keep body line-height between 1.5 and 1.7.
- **Accessibility**: Native `<button type="button">` for actions, `aria-label` on icon-only buttons, visible `:focus-visible` rings, `Escape` dismissal with focus restoration on overlays, roving arrow-key navigation on `role="tablist"` and `role="radiogroup"`, and `@media (prefers-reduced-motion: reduce)`.
- **Performance & Resilience**: Guard against blank submissions, set `spellCheck={false}` on URLs/code/identifiers, virtualize large lists (500+ rows), and avoid layout shifts on hover or async load.

### 5. Verify Visually with Realistic Data

Capture a real-DOM screenshot in light and dark themes at desktop widths using realistic, messy content (multi-line Markdown, long labels, open drawers, referenced structures) before sign-off. Pair with `ui-selection-controls` for form controls and `ui-ux-interaction-audit` for deep visual/a11y sign-off.

## Gotchas

- **Jumping straight into JSX produces generic layouts**: Skipping the 30-second layout and primitive plan is the single biggest cause of raw `<select>` leaks, crushed flex rows, and left-pinned whitespace walls.
- **Applying Persuade aesthetics to Operate surfaces**: Marketing hero gradients, giant padding, or decorative animations hurt IDE and workbench usability. Match ambition to the Surface Mode.
- **Unscoped CSS in plugins or micro-frontends**: Always scope styles under the feature or plugin root attribute (including portaled overlays) to avoid host/plugin collisions.
