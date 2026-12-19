---
name: ui-ux-interaction-audit
description: Audits web and React UI components for interaction design, keyboard accessibility, visual contrast, and edge-case states, then captures a real-DOM headless Chromium screenshot for visual sign-off. Use whenever the user asks to review UI/UX, polish interface interactions, check accessibility, audit frontend components, or generate a live interface screenshot for visual verification.
---
# UI/UX Interaction Audit

Audit frontend components against concrete interaction design and accessibility criteria, fix discovered defects, and verify the rendered result with a real-DOM screenshot.

## When to Use

- Auditing a new or updated web or React UI for usability, polish, and accessibility before shipping.
- Reviewing interactive controls such as modals, menus, tabs, trees, forms, search inputs, and drawers.
- Generating a real-DOM screenshot of a rendered interface for visual layout, spacing, and contrast sign-off.

## Steps

### 1. Audit Semantic Styling and Visual Hierarchy

Inspect component stylesheets and theme tokens before changing markup:

- Verify every class name referenced in JSX/HTML is defined in CSS and uses semantic theme tokens (such as foreground, muted, surface, border, success, warning, and destructive variables) so both light and dark themes maintain at least 4.5:1 text contrast.
- Apply `font-variant-numeric: tabular-nums` to dynamic counters, latency badges, byte sizes, prices, and timestamps so numbers do not jitter during updates.
- Add `@media (prefers-reduced-motion: reduce)` rules to disable non-essential transitions and animations.
- Ensure every interactive element exposes a clear `:focus-visible` ring rather than suppressing outlines.

### 2. Audit Keyboard Navigation and Interactive Semantics

Check every clickable or focusable element for valid HTML semantics and full keyboard operation:

- Eliminate nested interactive elements (such as a `<button>` inside a `role="button"` container). Split row actions into sibling `<button>` elements inside a non-interactive flex wrapper.
- Use native `<button type="button">` for actions and `<a href>` for navigation instead of clickable `<div>` elements.
- Support `Escape` key dismissal on modals, popovers, and dropdown menus, and restore focus to the trigger element when the overlay closes.
- Implement roving keyboard navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`) on `role="tablist"` controls and maintain accurate `aria-selected` and `tabIndex` attributes.
- Add descriptive `aria-label` attributes to icon-only buttons and `aria-hidden="true"` to decorative icons.

### 3. Audit Forms, Search, and Empty States

Verify edge-case user inputs and zero-data views:

- Guard submission actions (button `disabled` state and `Enter` key handlers) against blank or whitespace-only required inputs.
- Set `spellCheck={false}` and appropriate `autoComplete` on URL, header, code, and identifier inputs.
- Provide a clear button on search inputs and distinguish between a true empty state (no items yet, with a primary call to action) and a no-match filter state (with a one-click reset action).
- Keep i18n dictionaries synchronized across all supported locales whenever adding or renaming labels, tooltips, or empty-state messages.

### 4. Verify Visually with a Real-DOM Headless Chromium Screenshot

Do not rely on static code inspection alone to sign off on layout or contrast. Capture a real rendered screenshot in the local environment:

1. Start the local app or mount the component in a lightweight local HTTP preview with representative mock data.
2. Launch headless Chromium with `--remote-debugging-port=<port>` (for example `9229`), `--headless=new`, `--no-sandbox`, and `--window-size=1440,900`.
3. Connect to the page WebSocket endpoint from `/json` using Node's native `WebSocket` (or equivalent CDP client), set device metrics with `Emulation.setDeviceMetricsOverride` at `deviceScaleFactor: 2`, wait for fonts and layout to settle, and call `Page.captureScreenshot`.
4. Inspect the saved PNG image directly to verify alignment, truncation, spacing, focus states, and theme contrast before presenting it to the user.

### 5. Run Verification Gates

Run the project's typecheck, build, and unit or integration tests after applying UI fixes to confirm zero regressions.

## Gotchas

- Headless Chromium `--screenshot` CLI mode can hang indefinitely in Linux containers without D-Bus. Use `--remote-debugging-port` with CDP `Page.captureScreenshot` instead for fast, deterministic captures.
- Never run `pkill -f chromium` inside a shell command whose own command string contains `chromium`, because it can terminate the current shell process. Track the spawned browser PID and kill only that PID.
- When splitting nested interactive tree rows into sibling buttons, verify click propagation and hover-reveal styling so keyboard focus (`:focus-within`) also reveals secondary row actions.
