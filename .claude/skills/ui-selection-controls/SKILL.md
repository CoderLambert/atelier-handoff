---
name: ui-selection-controls
description: Enforces consistent, accessible, theme-safe UI selection and form controls across React and web interfaces, replacing raw browser-native select, radio, checkbox, file, and number controls with unified design-system patterns. Use whenever building, refactoring, or reviewing forms, toolbars, modals, drawers, settings panels, tables, or any UI that contains dropdowns, selectors, checkboxes, radio groups, file pickers, number inputs, or tabs.
---
# UI Selection Controls

Standardize selection and form controls so every dropdown, toggle, radio group, file picker, and numeric input looks cohesive in both light and dark themes, works smoothly by keyboard, and avoids native OS rendering glitches across Electron, macOS, Windows, and Linux.

## When to Use

- Building new forms, toolbars, filter bars, settings dialogs, or property editors in React or web apps.
- Refactoring or unifying legacy native `<select>`, `<input type="radio">`, `<input type="checkbox">`, `<input type="file">`, or `<input type="number">` controls.
- Fixing dropdown menus that get clipped inside modals, drawers, or scrollable tables.
- Auditing UI consistency and keyboard accessibility before shipping frontend features.

## Control Selection Matrix

Choose the right control pattern based on option count and interaction density:

- **2 to 6 mutually exclusive options (always visible, fast switching)**: Use a segmented control (`role="radiogroup"` with `role="radio"` pill buttons) instead of native `<input type="radio">`.
- **Single choice from 4+ options, compact toolbar, or table cell**: Use a shared custom select component (`role="combobox"` + `role="listbox"`) instead of native `<select>`.
- **Boolean on/off in tables, filters, or forms**: Use a custom-styled checkbox (`appearance: none` with crisp check indicator and theme focus ring) rather than raw OS defaults.
- **File selection**: Use a styled button or dashed drop-target `<label>` wrapping a screen-reader-only `<input type="file">`, never a visible raw browser file input.
- **Numeric parameters (counts, timeouts, ports, concurrency)**: Use `<input type="number">` with native spin arrows hidden (`::-webkit-inner-spin-button` / `::-webkit-outer-spin-button` / `-moz-appearance: textfield`) and `font-variant-numeric: tabular-nums`.
- **View or panel switching**: Use `role="tablist"` + `role="tab"` with roving `tabIndex` and arrow-key navigation.

## Steps

### 1. Reuse Host or Shared Select Components First

Before creating a new dropdown, check whether the host UI kit or project already exports a custom select component. If none exists, build one shared `Select` component and reuse it across the entire app instead of mixing native `<select>` and custom menus:

- Expose semantic trigger props (`size`, `align`, `disabled`, `className`, `triggerClassName`, optional semantic data attributes such as `data-method` or option badges/subtitles) so compact table cells, capsule toolbars, and full-width modal fields all share one implementation.
- Implement full keyboard support: `ArrowDown` / `ArrowUp` to open and move highlight, `Home` / `End` to jump to boundaries, `Enter` / `Space` to commit, `Escape` to close and restore focus to the trigger, and `Tab` to close cleanly.

### 2. Render Dropdown Menus via Portal with Viewport-Aware Positioning

Never rely on `position: absolute` alone for dropdown menus that may appear inside modals, drawers, or `overflow: auto` / `overflow: hidden` tables:

- Mount the listbox via `createPortal` into the theme/plugin root container (falling back to `document.body`), guarding with `typeof document !== 'undefined'` for SSR safety.
- Measure the trigger with `getBoundingClientRect()` on open, resize, and capture-phase scroll (`window.addEventListener('scroll', handler, true)`), positioning the menu with `position: fixed` and a high `z-index`.
- Automatically flip the menu upward when remaining space below the trigger is insufficient and space above is larger, clamping `maxHeight` and horizontal edges within viewport padding.
- Check both the trigger container ref and the portaled menu ref in outside-click handlers so clicking an option does not close the menu before selection fires.

### 3. Unify Checkboxes, Radios, File Inputs, and Number Inputs

Eliminate every raw OS-rendered form control that breaks dark mode or cross-platform styling:

- **Checkboxes**: Scope custom CSS (`appearance: none`, fixed size, rounded border, semantic primary fill when checked, centered checkmark, `:hover`, `:focus-visible`, and `:disabled` states) under the app or plugin root selector.
- **Segmented Radios**: Render mutually exclusive mode selectors as a `role="radiogroup"` bar of `role="radio"` buttons with `aria-checked`, roving `tabIndex`, and `ArrowLeft` / `ArrowRight` / `Home` / `End` navigation.
- **File Pickers**: Wrap a visually hidden (`sr-only`) `<input type="file">` inside a styled `<label>` button with `:focus-within` ring so keyboard users still see focus clearly.
- **Number Inputs**: Suppress browser spin buttons and apply `font-variant-numeric: tabular-nums` so numeric values align cleanly in forms and tables.

### 4. Enforce Theme-Safe Contrast, CSS Scoping, and Tablist Accessibility

- Replace hardcoded hex colors in status indicators, validation banners, and badges with semantic CSS variables or explicit light and dark theme rules maintaining at least 4.5:1 WCAG AA text contrast.
- Keep all component CSS scoped under the app or plugin root attribute (including portaled menus) to prevent host/plugin style leakage.
- Verify every `role="tablist"` supports `ArrowLeft`, `ArrowRight`, `Home`, and `End` keyboard navigation with roving `tabIndex`.
- Add `@media (prefers-reduced-motion: reduce)` to disable non-essential transitions on custom checkboxes, triggers, and segmented controls.

### 5. Verify with Static Scans and Dual-Theme Visual Inspection

Run automated checks before committing:

- Scan source files to confirm zero remaining native `<select>` elements, zero unstyled `<input type="radio">`, and zero visible raw `<input type="file">` elements:

```bash
grep -rn "<select\b" src/
grep -rn 'type="radio"' src/
grep -rn 'type="file"' src/
```

- Run typecheck, build, and test suites (including any SSR render tests, ensuring portal calls are guarded when `document` is undefined).
- Inspect rendered controls side by side in both light and dark themes to confirm contrast, alignment, focus rings, and non-clipping dropdown placement.

## Gotchas

- **Portal breaks scoped CSS**: If stylesheets scope rules under a container attribute (such as `[data-plugin-id="..."]`), portaling straight to `document.body` drops all styles unless you portal into the closest scoped root element or include a dedicated portal selector.
- **SSR crashes on `createPortal`**: Tests using `renderToStaticMarkup` have no `document` object. Only invoke `createPortal` when the menu is open and `typeof document !== 'undefined'`.
- **Outside-click race with Portals**: Because a portaled menu is no longer a DOM descendant of the trigger wrapper, checking only `rootRef.current.contains(target)` will close the menu before option `onClick` fires. Always exclude `menuRef.current.contains(target)` as well.
- **CSS class contract regressions**: When replacing a native `<select className="foo">` with a custom select component, preserve any test-referenced or layout-critical class names on the wrapper or trigger.
