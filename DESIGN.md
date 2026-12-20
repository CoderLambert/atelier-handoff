# Atelier Workbench — UI Design Contract (`DESIGN.md`)

> Single source of truth for UI architecture, layout geometry, form primitives, and visual polish across Atelier Workbench and its plugins (including `api-studio`). Read this contract before building or refactoring any frontend view.

## 1. Surface Modes

Every screen or panel belongs to one primary mode—match density, typography, and chrome restraint to that mode:

- **Operate** (IDE sidebar, Request Debugger, Design Contract Editor, Schema Editor, Load Test / Mock / WebSocket / SSE modals): High precision, compact aligned grids, predictable keyboard shortcuts, subtle chrome, zero decorative clutter.
- **Read** (API Doc Preview, Markdown Endpoint Descriptions, Schema Reference Previews, Diff Viewer): Comfortable reading measure, centered adaptive width, crisp inline code pills, semantic callouts, clear typographic hierarchy.

## 2. Semantic Theme Tokens (Light & Dark Safe)

Never hardcode raw hex text colors in TSX inline styles or unguarded dark-mode rules. Always consume host semantic CSS variables scoped under the plugin root (`[data-plugin-id="..."]`):

- **Surfaces**: `--ui-background` (canvas), `--ui-card` (elevated panel/card), `--ui-muted` (subtle fill/table header/code pill).
- **Text**: `--ui-foreground` (primary ink), `--ui-muted-foreground` (secondary labels/hints).
- **Borders & Accent**: `--ui-border`, `--ui-primary`, `--ui-destructive`, `--ui-warning`.
- **Contrast Floor**: Minimum WCAG AA **4.5:1** for body and status text in both light and dark themes (provide explicit `:is(.dark, [data-theme='dark'])` overrides for green/amber/red semantic badges).
- **Numbers**: Apply `font-variant-numeric: tabular-nums` to status codes, latencies, byte sizes, counts, percentages, and timestamps.

## 3. Component Primitives (Zero Raw OS Defaults)

Reuse host `ui` kit primitives (`Button`, `Input`, `Switch`, `CodeViewer`, `SchemaViewer`, `JsonTreeViewer`) and shared plugin primitives first:

- **Dropdowns**: Always use `StudioSelect` (`role="combobox"` + `role="listbox"`, Portal-mounted with viewport-aware fixed positioning and auto-flip). Never use raw `<select>`.
- **Mutually Exclusive Modes (2–6 options)**: Use segmented pill controls (`role="radiogroup"` + `role="radio"` with arrow-key navigation). Never use raw `<input type="radio">`.
- **Checkboxes**: Use the scoped custom rounded checkbox styling (never unstyled browser defaults).
- **File Pickers**: Use a styled button/dashed `<label>` wrapping a screen-reader-only (`sr-only`) `<input type="file">`. Never render a visible raw browser file input.
- **Numeric Inputs**: Hide OS spin arrows (`::-webkit-inner-spin-button` / `-moz-appearance: textfield`) and apply `tabular-nums`.
- **Rich Technical Descriptions**: Use `MarkdownText` / `InlineMarkdown` (zero-dependency, XSS-safe React renderer supporting `` `code` ``, `**bold**`, lists, `http`/`https` links, and `> [!NOTE]` / `> [!WARNING]` / `> [!TIP]` callouts). In edit views, provide a `Preview | Markdown` toggle with `rows >= 4`.

## 4. Layout Geometry & Overflow Rules

- **Paired Form Rows**: Use CSS Grid (`grid-template-columns: minmax(0, 1fr) <fixed>`) instead of mixing `width: 100%` controls with `flex: 1` siblings inside a flex row.
- **Reading Panes & Drawers**: Center reading panes (`width: 100%; max-width: 960px; margin: 0 auto`) so opening a side drawer at 1440px–1920px never creates a dead whitespace gap between content and drawer.
- **Compact Tab & Status Bars**: Apply `white-space: nowrap; flex-shrink: 0` on tabs and metadata pills, and `min-width: 0; overflow-x: auto` on tab containers so labels like `Headers (21)` and `120 B` never wrap onto two lines.
- **Editable Tables**: Always include a header row sharing the exact CSS Grid tracks as data rows so narrow columns (e.g., Required checkboxes) are immediately clear.
- **Referenced Structures (`$ref`)**: Display a compact read-only inline field preview directly below the reference banner alongside Jump-to-Model and Unlink actions.
- **Scrollbars & Motion**: Use subtle scoped thin scrollbars and honor `@media (prefers-reduced-motion: reduce)`.

## 5. Pre-Ship Verification Gates

1. Static scans confirm zero raw `<select>`, zero unstyled `<input type="radio">`, and zero visible raw `<input type="file">`.
2. `npm run build:plugins && npm run check:plugins && npm run check:headers` pass with 0 errors.
3. Guardrail Contract tests (`tests/api-studio-*.test.ts`) pass 100%, verifying all `.as-*` classes and CSS tokens are defined.
4. Real-DOM headless Chromium screenshot verified in both light and dark themes using realistic production-length data (multi-line Markdown with callouts, long parameter lists, `$ref` models, and open drawers).
