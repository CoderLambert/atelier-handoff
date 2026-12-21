// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/code-explorer-ide/src/client/index.tsx
import { useCallback as useCallback3, useEffect as useEffect5, useState as useState7 } from "react";

// examples/plugins/code-explorer-ide/src/client/styles.css
var styles_default = "[data-plugin-id='community.code-explorer-ide'] {\n  --ce-radius: var(--radius-sm, 6px);\n  --ce-bg: var(--ui-background);\n  --ce-fg: var(--ui-foreground);\n  --ce-card: var(--ui-card, var(--ui-background));\n  --ce-sidebar: var(--ui-sidebar, var(--ui-background));\n  --ce-muted: var(--ui-muted);\n  --ce-muted-fg: var(--ui-muted-foreground);\n  --ce-hover: var(--ui-accent);\n  --ce-active: var(--ui-selected);\n  --ce-primary: var(--ui-primary);\n  --ce-primary-fg: var(--ui-primary-foreground);\n  --ce-border: var(--ui-border);\n  --ce-success: var(--ui-success);\n  --ce-warning: var(--ui-warning);\n  --ce-destructive: var(--ui-destructive);\n  --ce-info: var(--ui-info);\n  --ce-font-body: var(--font-body, system-ui, -apple-system, sans-serif);\n  --ce-font-mono: var(\n    --font-mono,\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Monaco,\n    Consolas,\n    monospace\n  );\n\n  color: var(--ce-fg);\n  font-family: var(--ce-font-body);\n}\n\n/* \u2500\u2500 Shared Controls \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: inherit;\n  border-radius: var(--ce-radius);\n  padding: 2px 7px;\n  height: 24px;\n  font-size: 11px;\n  font-weight: 450;\n  line-height: 1.3;\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn:hover:not(:disabled) {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn:disabled {\n  opacity: 0.55;\n  cursor: default;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn[data-active='true'] {\n  background: var(--ce-active);\n  border-color: color-mix(in srgb, var(--ce-primary) 28%, transparent);\n  color: var(--ce-fg);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-outline {\n  border-color: var(--ce-border);\n  background: var(--ce-card);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-primary {\n  background: var(--ce-primary);\n  color: var(--ce-primary-fg);\n  border-color: var(--ce-primary);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-primary:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--ce-primary) 88%, var(--ce-bg));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 22px;\n  height: 22px;\n  border: none;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  border-radius: 5px;\n  cursor: pointer;\n  padding: 0;\n  flex-shrink: 0;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn--sm {\n  width: 18px;\n  height: 18px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn[data-pinned='true'] {\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input {\n  width: 100%;\n  min-width: 0;\n  height: 26px;\n  padding: 0 8px;\n  border-radius: var(--ce-radius);\n  border: 1px solid var(--ce-border);\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  font-size: 11px;\n  font-family: var(--ce-font-body);\n  outline: none;\n  transition:\n    border-color 120ms ease,\n    box-shadow 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input::placeholder {\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input:focus {\n  border-color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--clearable {\n  padding-right: 22px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--find {\n  width: 148px;\n  height: 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--search {\n  flex: 1;\n  height: 28px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 2px;\n  border-radius: calc(var(--ce-radius) + 1px);\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs .ce-btn {\n  height: 20px;\n  padding: 0 7px;\n  border-radius: calc(var(--ce-radius) - 2px);\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs .ce-btn[data-active='true'] {\n  background: var(--ce-card);\n  border-color: var(--ce-border);\n  color: var(--ce-fg);\n  font-weight: 550;\n  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));\n}\n\n/* \u2500\u2500 Rows & Tree \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-row {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  width: 100%;\n  min-width: 0;\n  padding: 3px 6px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: inherit;\n  font-size: 12px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row[data-active='true'] {\n  background: var(--ce-active);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-label {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-label--compact {\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-actions {\n  opacity: 0;\n  transition: opacity 100ms ease;\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row:hover .ce-row-actions,\n[data-plugin-id='community.code-explorer-ide'] .ce-row:focus-within .ce-row-actions {\n  opacity: 1;\n}\n\n/* \u2500\u2500 Pills, Badges & Dots \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-pill {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  border-radius: 999px;\n  padding: 0 5px;\n  min-width: 16px;\n  height: 16px;\n  font-size: 10px;\n  font-family: var(--ce-font-mono);\n  font-weight: 600;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--muted {\n  background: var(--ce-hover);\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--active {\n  background: var(--ce-active);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--success {\n  color: var(--ce-success);\n  background: color-mix(in srgb, var(--ce-success) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--warning {\n  color: var(--ce-warning);\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--destructive {\n  color: var(--ce-destructive);\n  background: color-mix(in srgb, var(--ce-destructive) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--info {\n  color: var(--ce-info);\n  background: color-mix(in srgb, var(--ce-info) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dot--warning {\n  background: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dot--success {\n  background: var(--ce-success);\n}\n\n/* \u2500\u2500 File & Folder Icon Accents \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-muted {\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-folder-icon {\n  color: var(--ce-info);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon {\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--ts {\n  color: var(--ce-info);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--js,\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--json {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--css {\n  color: color-mix(in srgb, var(--ce-info) 65%, var(--ce-destructive));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--py {\n  color: var(--ce-success);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--rs {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--md,\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--default {\n  color: var(--ce-muted-fg);\n}\n\n/* \u2500\u2500 Sidebar Explorer \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-sidebar {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-sticky {\n  position: sticky;\n  top: 0;\n  z-index: 2;\n  background: var(--ce-sidebar);\n  padding-bottom: 4px;\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-bar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-filter-wrap {\n  position: relative;\n  display: flex;\n  align-items: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-filter-clear {\n  position: absolute;\n  right: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-list {\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-loading-row {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding-block: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-empty {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding: 8px 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-error {\n  font-size: 11px;\n  color: var(--ce-destructive);\n  padding: 2px 4px;\n}\n\n/* \u2500\u2500 Surfaces (CodeViewer, Git Inspector, Search) \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-surface {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  min-height: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 2px 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-group {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-mono {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-branch-tag {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n}\n\n/* \u2500\u2500 Git Inspector Split \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-diff-split {\n  display: flex;\n  gap: 10px;\n  min-height: 0;\n  align-items: flex-start;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diff-files {\n  width: 210px;\n  flex-shrink: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  max-height: 30vh;\n  overflow-y: auto;\n  border-right: 1px solid var(--ce-border);\n  padding-right: 8px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diff-pane {\n  flex: 1;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-commit-list {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  max-height: 30vh;\n  overflow-y: auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-commit-row {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  padding: 5px 8px;\n  border-radius: var(--ce-radius);\n  border: 1px solid var(--ce-border);\n  background: var(--ce-card);\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-commit-sha {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  padding: 1px 6px;\n  border-radius: 4px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-commit-msg {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-commit-meta {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-commit-date {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n  font-family: var(--ce-font-mono);\n}\n\n/* \u2500\u2500 Workspace Search \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-search-form {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-summary {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-results {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  max-height: 28vh;\n  overflow-y: auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-group {\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  overflow: hidden;\n  background: var(--ce-card);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-group-hdr {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 4px 8px;\n  background: var(--ce-muted);\n  font-size: 11px;\n  font-family: var(--ce-font-mono);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match {\n  border-radius: 0;\n  padding: 3px 8px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-line {\n  color: var(--ce-muted-fg);\n  min-width: 34px;\n  text-align: right;\n  flex-shrink: 0;\n}\n\n/* \u2500\u2500 Status Bar \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-status-bar {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-branch {\n  font-family: var(--ce-font-mono);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-dirty {\n  color: var(--ce-warning);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-tools {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding-left: 2px;\n}\n\n/* \u2500\u2500 Monaco Editable Surface, Conflict Banner & Problems Drawer \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-surface--editor {\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 360px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-shell {\n  flex: 1 1 auto;\n  min-height: 260px;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  overflow: hidden;\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-mono,\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count,\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-loc,\n[data-plugin-id='community.code-explorer-ide'] .ce-pill {\n  font-variant-numeric: tabular-nums;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-item:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-danger {\n  background: var(--ce-destructive);\n  color: var(--ui-destructive-foreground, #ffffff);\n  border-color: var(--ce-destructive);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-danger:hover:not(:disabled) {\n  opacity: 0.9;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dirty-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 1px 7px;\n  height: 20px;\n  border-radius: 999px;\n  font-size: 11px;\n  font-weight: 550;\n  white-space: nowrap;\n  flex-shrink: 0;\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n  color: var(--ce-warning);\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 35%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dirty-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-trigger,\n[data-plugin-id='community.code-explorer-ide'] .ce-status-diag {\n  display: inline-flex;\n  align-items: center;\n  gap: 7px;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-diag {\n  padding: 0 6px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count--error {\n  color: var(--ce-destructive);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count--warning {\n  color: var(--ce-warning);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-conflict-banner {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  flex-wrap: wrap;\n  padding: 7px 10px;\n  margin-bottom: 8px;\n  border-radius: var(--ce-radius);\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));\n  background: color-mix(in srgb, var(--ce-warning) 12%, var(--ce-card));\n  color: var(--ce-fg);\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-conflict-copy {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-conflict-copy svg {\n  color: var(--ce-warning);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-drawer {\n  display: flex;\n  flex-direction: column;\n  margin-top: 8px;\n  max-height: 220px;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  background: var(--ce-card);\n  overflow: hidden;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 5px 8px;\n  border-bottom: 1px solid var(--ce-border);\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-title {\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--ce-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-list {\n  overflow-y: auto;\n  padding: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-empty {\n  padding: 16px 12px;\n  text-align: center;\n  font-size: 12px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-group + .ce-problems-group {\n  margin-top: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-group-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 3px 6px;\n  font-size: 11px;\n  font-weight: 550;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-path {\n  font-family: var(--ce-font-mono);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-item {\n  display: grid;\n  grid-template-columns: 16px minmax(0, 1fr) auto auto;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 4px 8px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  line-height: 1.4;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--error {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--warning {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--info,\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--hint {\n  color: var(--ce-info);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-message {\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-code {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-loc {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-btn,\n  [data-plugin-id='community.code-explorer-ide'] .ce-icon-btn,\n  [data-plugin-id='community.code-explorer-ide'] .ce-row,\n  [data-plugin-id='community.code-explorer-ide'] .ce-row-actions {\n    transition: none;\n  }\n}\n";

// examples/plugins/code-explorer-ide/src/client/BranchStatusBar.tsx
import { useEffect, useState } from "react";

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/createLucideIcon.mjs
import { forwardRef as forwardRef2, createElement as createElement3 } from "react";

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toKebabCase.mjs
var toKebabCase = (string) => string?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toLucideIconData.mjs
function toLucideIconData(iconName, iconNode, aliases = []) {
  if (iconNode == null) {
    throw new Error("[lucide]: iconNode is required when icon name is used");
  }
  return {
    name: toKebabCase(iconName),
    size: 24,
    node: iconNode,
    ...aliases.length > 0 ? { aliases } : {}
  };
}

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toCamelCase.mjs
var toCamelCase = (string) => {
  let out = "";
  let upperNext = false;
  for (const ch of string) {
    if (ch === "-" || ch === "_" || ch <= " ") {
      upperNext = out.length > 0;
      continue;
    }
    if (out.length === 0) {
      out += ch.toLowerCase();
    } else {
      out += upperNext ? ch.toUpperCase() : ch;
    }
    upperNext = false;
  }
  return out;
};

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toPascalCase.mjs
var toPascalCase = (string) => {
  const camelCase = toCamelCase(string);
  return camelCase.charAt(0).toUpperCase() + camelCase.slice(1);
};

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/Icon.mjs
import { forwardRef, createElement as createElement2 } from "react";

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/mergeClasses.mjs
var mergeClasses = (...classes) => {
  const tokens = /* @__PURE__ */ new Set();
  for (const cls of classes) {
    if (typeof cls !== "string") continue;
    for (const token of cls.split(/\s+/)) {
      if (token) tokens.add(token);
    }
  }
  return [...tokens].join(" ");
};

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/build/defaultAttributes.mjs
var defaultAttributes = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": 2,
  "stroke-linecap": "round",
  "stroke-linejoin": "round"
};

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconNode.mjs
function isDefined(value) {
  return value !== null && value !== void 0;
}
function buildLucideIconNode(icon, params = {}) {
  const attributeNames = params.attributeNames ?? {};
  const getAttributeName = (attributeName) => attributeNames[attributeName] ?? attributeName;
  const viewBoxWidth = icon.size ?? icon.width ?? defaultAttributes["width"];
  const viewBoxHeight = icon.size ?? icon.height ?? defaultAttributes["height"];
  const aliasClassNames = icon.aliases?.filter((alias) => typeof alias === "string" && alias.trim() !== "").map((alias) => `lucide-${alias}`) ?? [];
  const iconClassNames = [...icon.name ? [`lucide-${icon.name}`] : [], ...aliasClassNames];
  const classNamesFromClassName = params.className?.split(" ").filter(Boolean) ?? [];
  const className = params.includeDefaultClasses === false ? mergeClasses(...classNamesFromClassName) : mergeClasses("lucide", ...iconClassNames, ...classNamesFromClassName);
  const calculatedStrokeWidth = params.absoluteStrokeWidth ? Number(params.strokeWidth ?? defaultAttributes["stroke-width"]) * Number(icon.size ?? icon.width ?? defaultAttributes["width"]) / Number(params.size ?? params.width ?? defaultAttributes["width"]) : params.strokeWidth ?? defaultAttributes["stroke-width"];
  const attributes = {
    ...Object.entries(defaultAttributes).reduce((attrs, [attrName, value]) => {
      attrs[getAttributeName(attrName)] = value;
      return attrs;
    }, {}),
    ..."color" in params && params.color && {
      [getAttributeName("stroke")]: params.color
    },
    ..."size" in params && isDefined(params.size) && {
      [getAttributeName("width")]: params.size,
      [getAttributeName("height")]: params.size
    },
    ..."width" in params && isDefined(params.width) && {
      [getAttributeName("width")]: params.width
    },
    ..."height" in params && isDefined(params.height) && {
      [getAttributeName("height")]: params.height
    },
    [getAttributeName("stroke-width")]: calculatedStrokeWidth,
    ...className && {
      [getAttributeName("class")]: className
    },
    [getAttributeName("viewBox")]: `0 0 ${viewBoxWidth} ${viewBoxHeight}`,
    ...params.hasA11yProp === false ? {
      [getAttributeName("aria-hidden")]: "true"
    } : {},
    ..."attributes" in params && params.attributes
  };
  return [
    "svg",
    attributes,
    icon.node.map((child) => {
      const [name, attrs, children] = child;
      const nextAttrs = params.nonScalingStroke ? { [getAttributeName("vector-effect")]: "non-scaling-stroke", ...attrs } : attrs;
      return children ? [name, nextAttrs, children] : [name, nextAttrs];
    })
  ];
}

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconForReact.mjs
function buildLucideIconForReact(icon, params = {}) {
  return buildLucideIconNode(icon, {
    ...params,
    attributeNames: {
      ...params.attributeNames,
      class: "className",
      "stroke-width": "strokeWidth",
      "stroke-linecap": "strokeLinecap",
      "stroke-linejoin": "strokeLinejoin",
      "vector-effect": "vectorEffect"
    }
  });
}

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/hasA11yProp.mjs
var hasA11yProp = (props) => {
  if (props == null || typeof props !== "object") {
    return false;
  }
  for (const prop in props) {
    if (Object.prototype.hasOwnProperty.call(props, prop) && (prop.startsWith("aria-") || prop === "role" || prop === "title") && props[prop] != null) {
      return true;
    }
  }
  return false;
};

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/context.mjs
import { createContext, useContext, useMemo, createElement } from "react";
var LucideContext = createContext({});
var useLucideContext = () => useContext(LucideContext);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/Icon.mjs
var Icon = forwardRef(
  ({
    color,
    size,
    width,
    height,
    strokeWidth,
    absoluteStrokeWidth,
    nonScalingStroke,
    className = "",
    children,
    iconNode = [],
    icon = {
      node: iconNode,
      aliases: [],
      size: 24
    },
    ...rest
  }, ref) => {
    const {
      size: contextSize = 24,
      strokeWidth: contextStrokeWidth = 2,
      absoluteStrokeWidth: contextAbsoluteStrokeWidth = false,
      nonScalingStroke: contextNonScalingStroke = false,
      color: contextColor = "currentColor",
      className: contextClass = ""
    } = useLucideContext() ?? {};
    const hasAccessibleProp = Boolean(children) || hasA11yProp(rest);
    const [name, svgAttributes, builtIconNode = []] = buildLucideIconForReact(icon, {
      color: color ?? contextColor,
      width: width ?? size ?? contextSize,
      height: height ?? size ?? contextSize,
      strokeWidth: strokeWidth ?? contextStrokeWidth,
      absoluteStrokeWidth: absoluteStrokeWidth ?? contextAbsoluteStrokeWidth,
      nonScalingStroke: nonScalingStroke ?? contextNonScalingStroke,
      className: mergeClasses(contextClass, className),
      hasA11yProp: hasAccessibleProp,
      attributes: rest
    });
    return createElement2(
      name,
      {
        ref,
        ...svgAttributes
      },
      [
        ...builtIconNode.map(([tag, attrs]) => createElement2(tag, attrs)),
        ...Array.isArray(children) ? children : [children]
      ]
    );
  }
);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/createLucideIcon.mjs
function createLucideIcon(iconDataOrName, iconNode = [], aliases = []) {
  const iconData = typeof iconDataOrName === "string" ? toLucideIconData(iconDataOrName, iconNode, aliases) : iconDataOrName;
  const Component = forwardRef2(
    ({ className, ...props }, ref) => createElement3(Icon, {
      ref,
      icon: iconData,
      className,
      ...props
    })
  );
  if (iconData.name) {
    Component.displayName = toPascalCase(iconData.name);
  }
  return Component;
}

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/check.mjs
var __iconData = {
  name: "check",
  size: 24,
  node: [["path", { d: "M20 6 9 17l-5-5", key: "1gmf2c" }]]
};
__iconData.node;
var Check = createLucideIcon(__iconData);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/chevron-down.mjs
var __iconData2 = {
  name: "chevron-down",
  size: 24,
  node: [["path", { d: "m6 9 6 6 6-6", key: "qrunsl" }]]
};
__iconData2.node;
var ChevronDown = createLucideIcon(__iconData2);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/chevron-right.mjs
var __iconData3 = {
  name: "chevron-right",
  size: 24,
  node: [["path", { d: "m9 18 6-6-6-6", key: "mthhwq" }]]
};
__iconData3.node;
var ChevronRight = createLucideIcon(__iconData3);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/circle-exclamation-point.mjs
var __iconData4 = {
  name: "circle-exclamation-point",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["line", { x1: "12", x2: "12", y1: "8", y2: "12", key: "1pkeuh" }],
    ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16", key: "4dfq90" }]
  ],
  aliases: ["alert-circle", "circle-alert"]
};
__iconData4.node;
var CircleExclamationPoint = createLucideIcon(__iconData4);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/copy.mjs
var __iconData5 = {
  name: "copy",
  size: 24,
  node: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2", key: "17jyea" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", key: "zix9uf" }]
  ]
};
__iconData5.node;
var Copy = createLucideIcon(__iconData5);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/external-link.mjs
var __iconData6 = {
  name: "external-link",
  size: 24,
  node: [
    ["path", { d: "M15 3h6v6", key: "1q9fwt" }],
    ["path", { d: "M10 14 21 3", key: "gplh6r" }],
    ["path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", key: "a6xqqp" }]
  ]
};
__iconData6.node;
var ExternalLink = createLucideIcon(__iconData6);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/file-code-corner.mjs
var __iconData7 = {
  name: "file-code-corner",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M4 12.15V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-3.35",
        key: "1wthlu"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    ["path", { d: "m5 16-3 3 3 3", key: "331omg" }],
    ["path", { d: "m9 22 3-3-3-3", key: "lsp7cz" }]
  ],
  aliases: ["file-code-2"]
};
__iconData7.node;
var FileCodeCorner = createLucideIcon(__iconData7);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/file-diff.mjs
var __iconData8 = {
  name: "file-diff",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
        key: "1oefj6"
      }
    ],
    ["path", { d: "M9 10h6", key: "9gxzsh" }],
    ["path", { d: "M12 13V7", key: "h0r20n" }],
    ["path", { d: "M9 17h6", key: "r8uit2" }]
  ]
};
__iconData8.node;
var FileDiff = createLucideIcon(__iconData8);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/folder-open.mjs
var __iconData9 = {
  name: "folder-open",
  size: 24,
  node: [
    [
      "path",
      {
        d: "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
        key: "usdka0"
      }
    ]
  ]
};
__iconData9.node;
var FolderOpen = createLucideIcon(__iconData9);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/folder.mjs
var __iconData10 = {
  name: "folder",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
        key: "1kt360"
      }
    ]
  ]
};
__iconData10.node;
var Folder = createLucideIcon(__iconData10);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/git-branch.mjs
var __iconData11 = {
  name: "git-branch",
  size: 24,
  node: [
    ["path", { d: "M15 6a9 9 0 0 0-9 9V3", key: "1cii5b" }],
    ["circle", { cx: "18", cy: "6", r: "3", key: "1h7g24" }],
    ["circle", { cx: "6", cy: "18", r: "3", key: "fqmcym" }]
  ]
};
__iconData11.node;
var GitBranch = createLucideIcon(__iconData11);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/info.mjs
var __iconData12 = {
  name: "info",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "M12 16v-4", key: "1dtifu" }],
    ["path", { d: "M12 8h.01", key: "e9boi3" }]
  ]
};
__iconData12.node;
var Info = createLucideIcon(__iconData12);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/pin.mjs
var __iconData13 = {
  name: "pin",
  size: 24,
  node: [
    ["path", { d: "M12 17v5", key: "bb1du9" }],
    [
      "path",
      {
        d: "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
        key: "1nkz8b"
      }
    ]
  ]
};
__iconData13.node;
var Pin = createLucideIcon(__iconData13);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData14 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData14.node;
var RefreshCw = createLucideIcon(__iconData14);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/rotate-ccw-clock.mjs
var __iconData15 = {
  name: "rotate-ccw-clock",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", key: "1357e3" }],
    ["path", { d: "M3 3v5h5", key: "1xhq8a" }],
    ["path", { d: "M12 7v5l4 2", key: "1fdv2h" }]
  ],
  aliases: ["history"]
};
__iconData15.node;
var RotateCcwClock = createLucideIcon(__iconData15);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/save.mjs
var __iconData16 = {
  name: "save",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
        key: "1c8476"
      }
    ],
    ["path", { d: "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7", key: "1ydtos" }],
    ["path", { d: "M7 3v4a1 1 0 0 0 1 1h7", key: "t51u73" }]
  ]
};
__iconData16.node;
var Save = createLucideIcon(__iconData16);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/search.mjs
var __iconData17 = {
  name: "search",
  size: 24,
  node: [
    ["path", { d: "m21 21-4.34-4.34", key: "14j7rj" }],
    ["circle", { cx: "11", cy: "11", r: "8", key: "4ej97u" }]
  ]
};
__iconData17.node;
var Search = createLucideIcon(__iconData17);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/sparkles.mjs
var __iconData18 = {
  name: "sparkles",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z",
        key: "1s2grr"
      }
    ],
    ["path", { d: "M20 2v4", key: "1rf3ol" }],
    ["path", { d: "M22 4h-4", key: "gwowj6" }],
    ["circle", { cx: "4", cy: "20", r: "2", key: "6kqj1y" }]
  ],
  aliases: ["stars"]
};
__iconData18.node;
var Sparkles = createLucideIcon(__iconData18);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/text-wrap.mjs
var __iconData19 = {
  name: "text-wrap",
  size: 24,
  node: [
    ["path", { d: "m16 16-3 3 3 3", key: "117b85" }],
    ["path", { d: "M3 12h14.5a1 1 0 0 1 0 7H13", key: "18xa6z" }],
    ["path", { d: "M3 19h6", key: "1ygdsz" }],
    ["path", { d: "M3 5h18", key: "1u36vt" }]
  ],
  aliases: ["wrap-text"]
};
__iconData19.node;
var TextWrap = createLucideIcon(__iconData19);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/triangle-exclamation-point.mjs
var __iconData20 = {
  name: "triangle-exclamation-point",
  size: 24,
  node: [
    [
      "path",
      {
        d: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",
        key: "wmoenq"
      }
    ],
    ["path", { d: "M12 9v4", key: "juzpu7" }],
    ["path", { d: "M12 17h.01", key: "p32p05" }]
  ],
  aliases: ["alert-triangle", "triangle-alert"]
};
__iconData20.node;
var TriangleExclamationPoint = createLucideIcon(__iconData20);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/x.mjs
var __iconData21 = {
  name: "x",
  size: 24,
  node: [
    ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
    ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
  ]
};
__iconData21.node;
var X = createLucideIcon(__iconData21);

// examples/plugins/code-explorer-ide/src/client/types.ts
var PLUGIN_ID = "community.code-explorer-ide";
var STYLE_ATTR = "data-atelier-plugin";
var PINNED_STORAGE_KEY = "pinned-files";
function scopeKey(projectId) {
  return projectId ? `project:${projectId}` : "global";
}
function inferLanguage(filePath) {
  const lower = String(filePath || "").toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts"))
    return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs") || lower.endsWith(".jsx")) {
    return "javascript";
  }
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".css") || lower.endsWith(".scss")) return "css";
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) return "markdown";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".rs")) return "rust";
  if (lower.endsWith(".go")) return "go";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
  if (lower.endsWith(".sh") || lower.endsWith(".bash") || lower.endsWith(".zsh")) return "shell";
  if (lower.endsWith(".html")) return "html";
  return "text";
}
function fileAccentClass(name) {
  const lower = String(name || "").toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts"))
    return "ce-file-icon--ts";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".jsx") || lower.endsWith(".cjs")) {
    return "ce-file-icon--js";
  }
  if (lower.endsWith(".json")) return "ce-file-icon--json";
  if (lower.endsWith(".css") || lower.endsWith(".scss")) return "ce-file-icon--css";
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) return "ce-file-icon--md";
  if (lower.endsWith(".py")) return "ce-file-icon--py";
  if (lower.endsWith(".rs")) return "ce-file-icon--rs";
  return "ce-file-icon--default";
}
function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
function gitStatusBadge(file) {
  const idx = String(file.indexStatus ?? "").trim();
  const wt = String(file.workingTreeStatus ?? "").trim();
  if (idx === "?" || wt === "?") return { code: "U", tone: "success" };
  if (idx === "D" || wt === "D") return { code: "D", tone: "destructive" };
  if (idx === "A" || wt === "A") return { code: "A", tone: "success" };
  if (idx === "R" || wt === "R") return { code: "R", tone: "info" };
  return { code: "M", tone: "warning" };
}
function copyText(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error("Clipboard unavailable"));
}
function basename(filePath) {
  const idx = filePath.lastIndexOf("/");
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

// examples/plugins/code-explorer-ide/src/client/BranchStatusBar.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function BranchStatusBar({ projectId, sdk, actions }) {
  const [branch, setBranch] = useState("HEAD");
  const [dirtyCount, setDirtyCount] = useState(0);
  const [toolCalls, setToolCalls] = useState(0);
  const [offline, setOffline] = useState(false);
  const [diagErrors, setDiagErrors] = useState(0);
  const [diagWarnings, setDiagWarnings] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const status = await sdk.worker.call("git.status", {});
        if (!alive) return;
        setBranch(status?.branch || "HEAD");
        setDirtyCount(Array.isArray(status?.files) ? status.files.length : 0);
        setOffline(false);
      } catch {
        if (alive) setOffline(true);
      }
    };
    void refresh();
    let unsubEvent = null;
    void sdk.worker.onEvent((evt) => {
      if (!alive) return;
      const payload = evt?.payload;
      if (evt?.event === "workspace.activity" && typeof payload?.recentToolCalls === "number") {
        setToolCalls(payload.recentToolCalls);
      }
      if (evt?.event === "run.completed") {
        if (typeof payload?.recentToolCalls === "number") {
          setToolCalls(payload.recentToolCalls);
        }
        void refresh();
      }
    }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, sdk]);
  useEffect(() => {
    const diagApi = sdk.workbench?.diagnostics;
    if (!diagApi || !projectId) {
      setDiagErrors(0);
      setDiagWarnings(0);
      return;
    }
    let alive = true;
    const countsByFile = /* @__PURE__ */ new Map();
    const syncSummary = () => {
      let errors = 0;
      let warnings = 0;
      for (const item of countsByFile.values()) {
        errors += item.errors;
        warnings += item.warnings;
      }
      setDiagErrors(errors);
      setDiagWarnings(warnings);
    };
    void diagApi.list({ projectId, limit: 200 }).then((res) => {
      if (!alive || !res.ok) return;
      countsByFile.clear();
      for (const d of res.data.diagnostics) {
        const entry = countsByFile.get(d.path) ?? { errors: 0, warnings: 0 };
        if (d.severity === "error") entry.errors += 1;
        else if (d.severity === "warning") entry.warnings += 1;
        countsByFile.set(d.path, entry);
      }
      syncSummary();
    });
    const off = diagApi.onDidChange(
      (event) => {
        if (!alive) return;
        countsByFile.set(event.path, {
          errors: event.errorCount,
          warnings: event.warningCount
        });
        syncSummary();
      },
      { projectId }
    );
    return () => {
      alive = false;
      off();
    };
  }, [projectId, sdk]);
  return /* @__PURE__ */ jsxs("div", { "data-plugin-id": PLUGIN_ID, className: "ce-status-bar", children: [
    /* @__PURE__ */ jsxs(
      "button",
      {
        type: "button",
        className: "ce-btn",
        onClick: () => actions.openDiffSurface(""),
        title: "Open Git Inspector",
        children: [
          /* @__PURE__ */ jsx(GitBranch, { size: 12, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx("span", { className: "ce-status-branch", children: offline ? "IDE offline" : branch }),
          !offline && /* @__PURE__ */ jsx("span", { className: dirtyCount > 0 ? "ce-dot ce-dot--warning" : "ce-dot ce-dot--success" }),
          !offline && dirtyCount > 0 && /* @__PURE__ */ jsx("span", { className: "ce-status-dirty", children: `${dirtyCount} changed` })
        ]
      }
    ),
    /* @__PURE__ */ jsxs(
      "span",
      {
        className: "ce-status-diag",
        title: `LSP Diagnostics: ${diagErrors} errors, ${diagWarnings} warnings`,
        children: [
          /* @__PURE__ */ jsxs("span", { className: `ce-diag-count ${diagErrors > 0 ? "ce-diag-count--error" : ""}`, children: [
            /* @__PURE__ */ jsx(CircleExclamationPoint, { size: 11, "aria-hidden": "true" }),
            diagErrors
          ] }),
          /* @__PURE__ */ jsxs("span", { className: `ce-diag-count ${diagWarnings > 0 ? "ce-diag-count--warning" : ""}`, children: [
            /* @__PURE__ */ jsx(TriangleExclamationPoint, { size: 11, "aria-hidden": "true" }),
            diagWarnings
          ] })
        ]
      }
    ),
    /* @__PURE__ */ jsxs(
      "button",
      {
        type: "button",
        className: "ce-btn",
        onClick: actions.openSearchSurface,
        title: "Search across workspace files",
        children: [
          /* @__PURE__ */ jsx(Search, { size: 12, "aria-hidden": "true" }),
          "Search"
        ]
      }
    ),
    toolCalls > 0 && /* @__PURE__ */ jsxs("span", { className: "ce-status-tools", title: "AI tool calls observed in this workspace session", children: [
      /* @__PURE__ */ jsx(Sparkles, { size: 11, "aria-hidden": "true" }),
      `${toolCalls} tools`
    ] })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/CodeViewerSurface.tsx
import { useCallback, useEffect as useEffect2, useMemo as useMemo3, useRef as useRef2, useState as useState3 } from "react";

// examples/plugins/code-explorer-ide/src/client/ProblemsDrawer.tsx
import { useMemo as useMemo2, useRef, useState as useState2 } from "react";
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var FILTER_ORDER = ["all", "error", "warning"];
function ProblemsDrawer({
  diagnostics,
  currentFilePath,
  onSelectDiagnostic,
  onClose
}) {
  const [filter, setFilter] = useState2("all");
  const tabRefs = useRef({
    all: null,
    error: null,
    warning: null
  });
  const counts = useMemo2(() => {
    let errors = 0;
    let warnings = 0;
    for (const item of diagnostics) {
      if (item.severity === "error") errors += 1;
      else if (item.severity === "warning") warnings += 1;
    }
    return { total: diagnostics.length, errors, warnings };
  }, [diagnostics]);
  const grouped = useMemo2(() => {
    const filtered = filter === "all" ? diagnostics : diagnostics.filter((item) => item.severity === filter);
    const map = /* @__PURE__ */ new Map();
    for (const item of filtered) {
      const list = map.get(item.path) ?? [];
      list.push(item);
      map.set(item.path, list);
    }
    return [...map.entries()].sort(([a], [b]) => {
      if (a === currentFilePath) return -1;
      if (b === currentFilePath) return 1;
      return a.localeCompare(b);
    });
  }, [currentFilePath, diagnostics, filter]);
  const handleTabKeyDown = (event) => {
    const currentIndex = FILTER_ORDER.indexOf(filter);
    if (currentIndex < 0) return;
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % FILTER_ORDER.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + FILTER_ORDER.length) % FILTER_ORDER.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = FILTER_ORDER.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      const nextFilter = FILTER_ORDER[nextIndex];
      if (nextFilter) {
        setFilter(nextFilter);
        tabRefs.current[nextFilter]?.focus();
      }
    }
  };
  const tabLabels = {
    all: `All (${counts.total})`,
    error: `Errors (${counts.errors})`,
    warning: `Warnings (${counts.warnings})`
  };
  return /* @__PURE__ */ jsxs2(
    "section",
    {
      className: "ce-problems-drawer",
      "aria-label": "Problems",
      onKeyDown: (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      },
      children: [
        /* @__PURE__ */ jsxs2("div", { className: "ce-problems-header", children: [
          /* @__PURE__ */ jsxs2("div", { className: "ce-toolbar-group", children: [
            /* @__PURE__ */ jsx2("span", { className: "ce-problems-title", children: "Problems" }),
            /* @__PURE__ */ jsx2(
              "div",
              {
                className: "ce-tabs",
                role: "tablist",
                "aria-label": "Filter problems by severity",
                onKeyDown: handleTabKeyDown,
                children: FILTER_ORDER.map((tab) => {
                  const active = filter === tab;
                  return /* @__PURE__ */ jsx2(
                    "button",
                    {
                      ref: (el) => {
                        tabRefs.current[tab] = el;
                      },
                      type: "button",
                      role: "tab",
                      id: `ce-problems-tab-${tab}`,
                      "aria-selected": active,
                      "aria-controls": "ce-problems-tabpanel",
                      tabIndex: active ? 0 : -1,
                      className: "ce-btn",
                      "data-active": active,
                      onClick: () => setFilter(tab),
                      children: tabLabels[tab]
                    },
                    tab
                  );
                })
              }
            )
          ] }),
          /* @__PURE__ */ jsx2(
            "button",
            {
              type: "button",
              className: "ce-icon-btn",
              onClick: onClose,
              title: "Close Problems panel (Esc)",
              "aria-label": "Close Problems panel",
              children: /* @__PURE__ */ jsx2(X, { size: 12, "aria-hidden": "true" })
            }
          )
        ] }),
        /* @__PURE__ */ jsx2(
          "div",
          {
            id: "ce-problems-tabpanel",
            role: "tabpanel",
            "aria-labelledby": `ce-problems-tab-${filter}`,
            className: "ce-problems-list",
            children: grouped.length === 0 ? /* @__PURE__ */ jsx2("div", { className: "ce-problems-empty", children: "No problems detected in this filter." }) : grouped.map(([path, items]) => /* @__PURE__ */ jsxs2("div", { className: "ce-problems-group", children: [
              /* @__PURE__ */ jsxs2("div", { className: "ce-problems-group-header", children: [
                /* @__PURE__ */ jsx2("span", { className: "ce-problems-path", children: path }),
                /* @__PURE__ */ jsx2("span", { className: "ce-pill ce-pill--muted", children: items.length })
              ] }),
              items.map((item, idx) => /* @__PURE__ */ jsxs2(
                "button",
                {
                  type: "button",
                  className: "ce-problems-item",
                  onClick: () => onSelectDiagnostic(item),
                  children: [
                    /* @__PURE__ */ jsx2(
                      "span",
                      {
                        className: `ce-problems-icon ce-problems-icon--${item.severity}`,
                        "aria-hidden": "true",
                        children: item.severity === "error" ? /* @__PURE__ */ jsx2(CircleExclamationPoint, { size: 13 }) : item.severity === "warning" ? /* @__PURE__ */ jsx2(TriangleExclamationPoint, { size: 13 }) : /* @__PURE__ */ jsx2(Info, { size: 13 })
                      }
                    ),
                    /* @__PURE__ */ jsx2("span", { className: "ce-problems-message", children: item.message }),
                    (item.source || item.code !== void 0) && /* @__PURE__ */ jsx2("span", { className: "ce-problems-code", children: [item.source, item.code !== void 0 ? String(item.code) : ""].filter(Boolean).join(" ") }),
                    /* @__PURE__ */ jsx2("span", { className: "ce-problems-loc", children: `${item.line}:${item.column}` })
                  ]
                },
                `${item.path}:${item.line}:${item.column}:${idx}`
              ))
            ] }, path))
          }
        )
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/CodeViewerSurface.tsx
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function CodeViewerSurface({
  resourceKey,
  params,
  refreshSeq,
  projectId,
  sdk,
  actions
}) {
  const CodeEditor = sdk.ui.components.CodeEditor;
  const CodeViewer = sdk.ui.components.CodeViewer;
  const filePath = String(params?.path || resourceKey || "");
  const initialHighlight = Number(params?.highlightLine) || 0;
  const initialColumn = Number(params?.highlightColumn) || 1;
  const [savedContent, setSavedContent] = useState3("");
  const [content, setContent] = useState3("");
  const [mtimeMs, setMtimeMs] = useState3(void 0);
  const [streaming, setStreaming] = useState3(false);
  const [statPending, setStatPending] = useState3(false);
  const [saving, setSaving] = useState3(false);
  const [conflict, setConflict] = useState3(null);
  const [fileSize, setFileSize] = useState3(0);
  const [wrapLines, setWrapLines] = useState3(false);
  const [copiedPath, setCopiedPath] = useState3(false);
  const [localRefresh, setLocalRefresh] = useState3(0);
  const [error, setError] = useState3("");
  const [cursor, setCursor] = useState3({
    line: initialHighlight > 0 ? initialHighlight : 1,
    column: initialColumn
  });
  const [revealTarget, setRevealTarget] = useState3(
    initialHighlight > 0 ? { line: initialHighlight, column: initialColumn, seq: 1 } : null
  );
  const [diagnostics, setDiagnostics] = useState3([]);
  const [problemsOpen, setProblemsOpen] = useState3(false);
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const copyTimerRef = useRef2(null);
  const loadGenRef = useRef2(0);
  const savingRef = useRef2(false);
  const savedInCurrentLoadRef = useRef2(false);
  const isPinned = pinned.includes(filePath);
  const isDirty = content !== savedContent;
  useEffect2(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  useEffect2(() => {
    if (initialHighlight > 0) {
      setRevealTarget((prev) => ({
        line: initialHighlight,
        column: initialColumn,
        seq: (prev?.seq ?? 0) + 1
      }));
    }
  }, [initialColumn, initialHighlight, filePath]);
  useEffect2(() => {
    loadGenRef.current += 1;
    const currentGen = loadGenRef.current;
    savedInCurrentLoadRef.current = false;
    savingRef.current = false;
    setSaving(false);
    if (!filePath) return;
    let alive = true;
    let subscription = null;
    const chunks = [];
    setSavedContent("");
    setContent("");
    setMtimeMs(void 0);
    setConflict(null);
    setError("");
    setStreaming(true);
    setStatPending(true);
    void sdk.worker.call("fs.stat", { path: filePath }).then((st) => {
      if (!alive || loadGenRef.current !== currentGen || savedInCurrentLoadRef.current) return;
      if (st?.size !== void 0) setFileSize(Number(st.size) || 0);
      if (typeof st?.mtimeMs === "number" && Number.isFinite(st.mtimeMs)) {
        setMtimeMs(st.mtimeMs);
      }
    }).catch(() => void 0).finally(() => {
      if (alive && loadGenRef.current === currentGen) setStatPending(false);
    });
    const load = async () => {
      try {
        const sub = await sdk.worker.openStream(
          "stream.readFileChunks",
          { path: filePath },
          {
            onChunk: (chunk) => {
              if (!alive) return;
              chunks.push(String(chunk));
              const joined = chunks.join("");
              setContent(joined);
              setSavedContent(joined);
            },
            onEnd: () => {
              if (alive) setStreaming(false);
            },
            onError: (err) => {
              if (alive) {
                setStreaming(false);
                setError(err?.message || "Stream error");
              }
            }
          }
        );
        if (!alive) {
          sub?.cancel();
          return;
        }
        subscription = sub;
      } catch {
        if (!alive) return;
        try {
          const fallback = await sdk.worker.call("fs.readFile", {
            path: filePath
          });
          if (alive) {
            const text = String(fallback?.content ?? "");
            setContent(text);
            setSavedContent(text);
            setStreaming(false);
          }
        } catch (err) {
          if (alive) {
            setStreaming(false);
            setError(err instanceof Error ? err.message : String(err));
          }
        }
      }
    };
    void load();
    return () => {
      alive = false;
      subscription?.cancel();
    };
  }, [filePath, refreshSeq, localRefresh, projectId, sdk]);
  useEffect2(() => {
    setDiagnostics([]);
    const diagApi = sdk.workbench?.diagnostics;
    if (!diagApi || !projectId) return;
    let alive = true;
    const refreshDiagnostics = async () => {
      const res = await diagApi.list({ projectId, limit: 200 });
      if (alive && res.ok) {
        setDiagnostics(res.data.diagnostics);
      }
    };
    void refreshDiagnostics();
    const off = diagApi.onDidChange(
      (event) => {
        if (!alive) return;
        setDiagnostics((prev) => {
          const others = prev.filter((item) => item.path !== event.path);
          return [...others, ...event.diagnostics];
        });
      },
      { projectId }
    );
    return () => {
      alive = false;
      off();
    };
  }, [projectId, sdk]);
  const fileDiagnostics = useMemo3(
    () => diagnostics.filter((item) => item.path === filePath),
    [diagnostics, filePath]
  );
  const diagCounts = useMemo3(() => {
    let errors = 0;
    let warnings = 0;
    for (const item of diagnostics) {
      if (item.severity === "error") errors += 1;
      else if (item.severity === "warning") warnings += 1;
    }
    return { errors, warnings };
  }, [diagnostics]);
  const lineCount = useMemo3(
    () => content ? content.replace(/\r\n/gu, "\n").split("\n").length : 0,
    [content]
  );
  const handleSave = useCallback(
    async (textToSave, forceOverwrite = false) => {
      const saveFn = sdk.workbench?.files?.saveContent;
      if (!saveFn || !filePath || streaming || statPending || savingRef.current) return;
      const saveGen = loadGenRef.current;
      savingRef.current = true;
      setSaving(true);
      setConflict(null);
      try {
        const res = await saveFn({
          projectId,
          path: filePath,
          content: textToSave,
          ...!forceOverwrite && mtimeMs !== void 0 ? { expectedMtimeMs: mtimeMs } : {}
        });
        if (loadGenRef.current !== saveGen) return;
        if (res.ok) {
          savedInCurrentLoadRef.current = true;
          setSavedContent(textToSave);
          setMtimeMs(res.data.mtimeMs);
          setFileSize(res.data.bytesWritten);
          setConflict(null);
          sdk.ui.toast({
            message: `Saved ${filePath}`,
            tone: "success",
            durationMs: 1800
          });
        } else if (res.reason === "conflict") {
          const currentMtime = typeof res.details?.currentMtimeMs === "number" ? res.details.currentMtimeMs : void 0;
          setConflict({
            message: res.message || "File was modified externally since it was loaded. Reload or overwrite?",
            currentMtimeMs: currentMtime
          });
        } else {
          sdk.ui.toast({
            message: res.message || `Failed to save ${filePath}`,
            tone: "error",
            durationMs: 2800
          });
        }
      } catch (err) {
        if (loadGenRef.current !== saveGen) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : `Failed to save ${filePath}`,
          tone: "error",
          durationMs: 2800
        });
      } finally {
        if (loadGenRef.current === saveGen) {
          savingRef.current = false;
          setSaving(false);
        }
      }
    },
    [filePath, mtimeMs, projectId, sdk, statPending, streaming]
  );
  const handleCopyMention = () => {
    void copyText(`@${filePath}`).then(() => {
      setCopiedPath(true);
      sdk.ui.toast({
        message: `Copied @${filePath}`,
        tone: "success",
        durationMs: 1600
      });
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1500);
    }).catch(() => void 0);
  };
  if (error) {
    return /* @__PURE__ */ jsx3("div", { "data-plugin-id": PLUGIN_ID, className: "ce-surface", children: /* @__PURE__ */ jsx3("div", { className: "ce-error", children: error }) });
  }
  return /* @__PURE__ */ jsxs3("div", { "data-plugin-id": PLUGIN_ID, className: "ce-surface ce-surface--editor", children: [
    /* @__PURE__ */ jsxs3("div", { className: "ce-toolbar", children: [
      /* @__PURE__ */ jsxs3("div", { className: "ce-toolbar-group", children: [
        isDirty && /* @__PURE__ */ jsxs3("span", { className: "ce-dirty-pill", title: "Unsaved changes (Cmd/Ctrl+S to save)", children: [
          /* @__PURE__ */ jsx3("span", { className: "ce-dirty-dot", "aria-hidden": "true" }),
          "Unsaved"
        ] }),
        /* @__PURE__ */ jsx3("span", { className: "ce-meta-mono", children: `${lineCount} lines${fileSize ? ` \xB7 ${formatBytes(fileSize)}` : ""} \xB7 Ln ${cursor.line}, Col ${cursor.column}${streaming ? " \xB7 loading\u2026" : ""}` })
      ] }),
      /* @__PURE__ */ jsxs3("div", { className: "ce-toolbar-group", children: [
        /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: `ce-btn ${isDirty ? "ce-btn-primary" : "ce-btn-outline"}`,
            disabled: !isDirty || streaming || statPending || saving || !sdk.workbench?.files?.saveContent,
            onClick: () => void handleSave(content),
            title: "Save file (Cmd/Ctrl+S)",
            children: [
              /* @__PURE__ */ jsx3(Save, { size: 12, "aria-hidden": "true" }),
              saving ? "Saving\u2026" : "Save"
            ]
          }
        ),
        /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline ce-diag-trigger",
            "data-active": problemsOpen,
            onClick: () => setProblemsOpen((v) => !v),
            title: "Toggle Problems panel",
            children: [
              /* @__PURE__ */ jsxs3(
                "span",
                {
                  className: `ce-diag-count ${diagCounts.errors > 0 ? "ce-diag-count--error" : ""}`,
                  children: [
                    /* @__PURE__ */ jsx3(CircleExclamationPoint, { size: 12, "aria-hidden": "true" }),
                    diagCounts.errors
                  ]
                }
              ),
              /* @__PURE__ */ jsxs3(
                "span",
                {
                  className: `ce-diag-count ${diagCounts.warnings > 0 ? "ce-diag-count--warning" : ""}`,
                  children: [
                    /* @__PURE__ */ jsx3(TriangleExclamationPoint, { size: 12, "aria-hidden": "true" }),
                    diagCounts.warnings
                  ]
                }
              )
            ]
          }
        ),
        /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            "data-active": wrapLines,
            onClick: () => setWrapLines((v) => !v),
            title: "Toggle word wrap",
            children: [
              /* @__PURE__ */ jsx3(TextWrap, { size: 12, "aria-hidden": "true" }),
              "Wrap"
            ]
          }
        ),
        /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            "data-active": isPinned,
            onClick: () => togglePin(filePath),
            title: isPinned ? "Unpin file" : "Pin file",
            children: [
              /* @__PURE__ */ jsx3(Pin, { size: 12, "aria-hidden": "true" }),
              isPinned ? "Pinned" : "Pin"
            ]
          }
        ),
        /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: handleCopyMention,
            title: "Copy @path for chat prompt",
            children: [
              copiedPath ? /* @__PURE__ */ jsx3(Check, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx3(Copy, { size: 12, "aria-hidden": "true" }),
              "@path"
            ]
          }
        ),
        sdk.workbench?.files?.openPreview && /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            disabled: !filePath,
            onClick: () => {
              void sdk.workbench.files.openPreview({
                path: filePath,
                line: cursor.line
              }).catch(() => void 0);
            },
            title: "Open in Workbench File Preview",
            children: [
              /* @__PURE__ */ jsx3(ExternalLink, { size: 12, "aria-hidden": "true" }),
              "Preview"
            ]
          }
        ),
        /* @__PURE__ */ jsxs3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: () => actions.openDiffSurface(filePath),
            title: "Inspect Git diff for this file",
            children: [
              /* @__PURE__ */ jsx3(FileDiff, { size: 12, "aria-hidden": "true" }),
              "Diff"
            ]
          }
        ),
        /* @__PURE__ */ jsx3(
          "button",
          {
            type: "button",
            className: "ce-icon-btn",
            onClick: () => setLocalRefresh((n) => n + 1),
            title: "Reload file from disk",
            "aria-label": "Reload file from disk",
            children: /* @__PURE__ */ jsx3(RefreshCw, { size: 12, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    conflict && /* @__PURE__ */ jsxs3("div", { className: "ce-conflict-banner", role: "alert", children: [
      /* @__PURE__ */ jsxs3("div", { className: "ce-conflict-copy", children: [
        /* @__PURE__ */ jsx3(TriangleExclamationPoint, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx3("span", { children: conflict.message })
      ] }),
      /* @__PURE__ */ jsxs3("div", { className: "ce-toolbar-group", children: [
        /* @__PURE__ */ jsx3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: () => {
              setConflict(null);
              setLocalRefresh((n) => n + 1);
            },
            children: "Reload from disk"
          }
        ),
        /* @__PURE__ */ jsx3(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-danger",
            disabled: saving,
            onClick: () => void handleSave(content, true),
            children: "Overwrite anyway"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsx3("div", { className: "ce-editor-shell", children: CodeEditor ? /* @__PURE__ */ jsx3(
      CodeEditor,
      {
        value: content,
        filePath,
        language: inferLanguage(filePath),
        projectId,
        readOnly: streaming || statPending,
        wrapLines,
        minimap: false,
        height: "100%",
        revealLine: revealTarget?.line,
        revealColumn: revealTarget?.column,
        revealSeq: revealTarget?.seq,
        diagnostics: fileDiagnostics,
        onChange: (next) => setContent(next),
        onSave: (next) => handleSave(next),
        onCursorChange: (pos) => setCursor(pos),
        onOpenLocation: (loc) => {
          if (loc.path === filePath) {
            setRevealTarget((prev) => ({
              line: loc.line,
              column: loc.column,
              seq: (prev?.seq ?? 0) + 1
            }));
          } else {
            actions.openFileSurface(loc.path, loc.line, loc.column);
          }
        }
      }
    ) : /* @__PURE__ */ jsx3(
      CodeViewer,
      {
        code: content,
        language: inferLanguage(filePath),
        filePath,
        wrapLines,
        highlightLines: initialHighlight > 0 ? [initialHighlight] : [],
        maxHeightClassName: "max-h-[60vh]"
      }
    ) }),
    problemsOpen && /* @__PURE__ */ jsx3(
      ProblemsDrawer,
      {
        diagnostics,
        currentFilePath: filePath,
        onClose: () => setProblemsOpen(false),
        onSelectDiagnostic: (item) => {
          if (item.path === filePath) {
            setRevealTarget((prev) => ({
              line: item.line,
              column: item.column,
              seq: (prev?.seq ?? 0) + 1
            }));
          } else {
            actions.openFileSurface(item.path, item.line, item.column);
          }
        }
      }
    )
  ] });
}

// examples/plugins/code-explorer-ide/src/client/FileTreeSidebar.tsx
import { useCallback as useCallback2, useEffect as useEffect3, useMemo as useMemo4, useState as useState4 } from "react";
import { jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
function FileTreeSidebar({ projectId, sdk, actions }) {
  const [tab, setTab] = useState4("files");
  const [filter, setFilter] = useState4("");
  const [dirCache, setDirCache] = useState4({});
  const [expanded, setExpanded] = useState4(() => /* @__PURE__ */ new Set([""]));
  const [loadingDirs, setLoadingDirs] = useState4(() => /* @__PURE__ */ new Set());
  const [gitFiles, setGitFiles] = useState4([]);
  const [error, setError] = useState4("");
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const gitMap = useMemo4(() => {
    const map = /* @__PURE__ */ new Map();
    for (const f of gitFiles) {
      if (f?.path) map.set(f.path, f);
    }
    return map;
  }, [gitFiles]);
  const dirtyDirs = useMemo4(() => {
    const set = /* @__PURE__ */ new Set();
    for (const f of gitFiles) {
      const parts = String(f?.path || "").split("/");
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join("/"));
      }
    }
    return set;
  }, [gitFiles]);
  const fetchDir = useCallback2(
    async (dirPath) => {
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      try {
        const res = await sdk.worker.call("fs.listDir", { dir: dirPath });
        const entries = Array.isArray(res?.entries) ? res.entries : [];
        setDirCache((prev) => ({ ...prev, [dirPath]: entries }));
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
      }
    },
    [sdk]
  );
  const refreshGit = useCallback2(async () => {
    try {
      const status = await sdk.worker.call("git.status", {});
      setGitFiles(Array.isArray(status?.files) ? status.files : []);
    } catch {
      setGitFiles([]);
    }
  }, [sdk]);
  const refreshAll = useCallback2(() => {
    setDirCache({});
    setExpanded(/* @__PURE__ */ new Set([""]));
    void fetchDir("");
    void refreshGit();
  }, [fetchDir, refreshGit]);
  useEffect3(() => {
    refreshAll();
    let unsubEvent = null;
    let alive = true;
    void sdk.worker.onEvent((evt) => {
      if (evt?.event === "run.completed") void refreshGit();
    }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, refreshAll, refreshGit, sdk]);
  const toggleFolder = (dirPath) => {
    const isOpen = expanded.has(dirPath);
    const next = new Set(expanded);
    if (isOpen) {
      next.delete(dirPath);
    } else {
      next.add(dirPath);
      if (!dirCache[dirPath]) void fetchDir(dirPath);
    }
    setExpanded(next);
  };
  const needle = filter.trim().toLowerCase();
  const renderTreeNodes = (dirPath, depth) => {
    const entries = dirCache[dirPath];
    if (!entries) {
      if (loadingDirs.has(dirPath)) {
        return /* @__PURE__ */ jsx4(
          "div",
          {
            className: "ce-loading-row",
            style: { paddingLeft: `${depth * 12 + 12}px` },
            children: "Loading..."
          },
          `loading:${dirPath}`
        );
      }
      return null;
    }
    const nodes = [];
    for (const entry of entries) {
      const entryPath = dirPath ? `${dirPath}/${entry.name}` : entry.name;
      const isDir = Boolean(entry.isDirectory || entry.kind === "directory");
      const matchesFilter = !needle || entry.name.toLowerCase().includes(needle) || entryPath.toLowerCase().includes(needle);
      const isOpen = expanded.has(entryPath);
      if (isDir) {
        const childNodes = isOpen ? renderTreeNodes(entryPath, depth + 1) : null;
        if (needle && !matchesFilter && (!childNodes || Array.isArray(childNodes) && childNodes.length === 0)) {
          continue;
        }
        const hasDirtyChild = dirtyDirs.has(entryPath);
        nodes.push(
          /* @__PURE__ */ jsxs4(
            "button",
            {
              type: "button",
              className: "ce-row",
              style: { paddingLeft: `${depth * 12 + 4}px` },
              onClick: () => toggleFolder(entryPath),
              title: entryPath,
              children: [
                isOpen ? /* @__PURE__ */ jsx4(ChevronDown, { size: 12, className: "ce-icon-muted", "aria-hidden": "true" }) : /* @__PURE__ */ jsx4(ChevronRight, { size: 12, className: "ce-icon-muted", "aria-hidden": "true" }),
                isOpen ? /* @__PURE__ */ jsx4(FolderOpen, { size: 13, className: "ce-folder-icon", "aria-hidden": "true" }) : /* @__PURE__ */ jsx4(Folder, { size: 13, className: "ce-folder-icon", "aria-hidden": "true" }),
                /* @__PURE__ */ jsx4("span", { className: "ce-row-label", children: entry.name }),
                hasDirtyChild && /* @__PURE__ */ jsx4("span", { className: "ce-dot ce-dot--warning", title: "Contains modified files" })
              ]
            },
            entryPath
          )
        );
        if (childNodes) nodes.push(childNodes);
      } else {
        if (!matchesFilter) continue;
        const gitInfo = gitMap.get(entryPath);
        const badge = gitInfo ? gitStatusBadge(gitInfo) : null;
        const isPinned = pinned.includes(entryPath);
        nodes.push(
          /* @__PURE__ */ jsxs4(
            "div",
            {
              className: "ce-row",
              style: { paddingLeft: `${depth * 12 + 18}px` },
              role: "button",
              tabIndex: 0,
              onClick: () => actions.openFileSurface(entryPath),
              onKeyDown: (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  actions.openFileSurface(entryPath);
                }
              },
              title: entryPath,
              children: [
                /* @__PURE__ */ jsx4(
                  FileCodeCorner,
                  {
                    size: 13,
                    className: `ce-file-icon ${fileAccentClass(entry.name)}`,
                    "aria-hidden": "true"
                  }
                ),
                /* @__PURE__ */ jsx4("span", { className: "ce-row-label", children: entry.name }),
                /* @__PURE__ */ jsx4("span", { className: "ce-row-actions", children: /* @__PURE__ */ jsx4(
                  "button",
                  {
                    type: "button",
                    className: "ce-icon-btn",
                    "data-pinned": isPinned || void 0,
                    title: isPinned ? "Unpin file" : "Pin file",
                    onClick: (e) => {
                      e.stopPropagation();
                      togglePin(entryPath);
                    },
                    children: /* @__PURE__ */ jsx4(Pin, { size: 11, "aria-hidden": "true" })
                  }
                ) }),
                badge && /* @__PURE__ */ jsx4("span", { className: `ce-pill ce-pill--${badge.tone}`, children: badge.code })
              ]
            },
            entryPath
          )
        );
      }
    }
    return nodes;
  };
  const filteredGitFiles = useMemo4(
    () => needle ? gitFiles.filter((f) => String(f.path || "").toLowerCase().includes(needle)) : gitFiles,
    [gitFiles, needle]
  );
  const filteredPinned = useMemo4(
    () => needle ? pinned.filter((p) => p.toLowerCase().includes(needle)) : pinned,
    [pinned, needle]
  );
  return /* @__PURE__ */ jsxs4("div", { "data-plugin-id": PLUGIN_ID, className: "ce-sidebar", children: [
    /* @__PURE__ */ jsxs4("div", { className: "ce-sidebar-sticky", children: [
      /* @__PURE__ */ jsxs4("div", { className: "ce-sidebar-bar", children: [
        /* @__PURE__ */ jsxs4("div", { className: "ce-tabs", children: [
          /* @__PURE__ */ jsx4(
            "button",
            {
              type: "button",
              className: "ce-btn",
              "data-active": tab === "files",
              onClick: () => setTab("files"),
              children: "Files"
            }
          ),
          /* @__PURE__ */ jsxs4(
            "button",
            {
              type: "button",
              className: "ce-btn",
              "data-active": tab === "changes",
              onClick: () => setTab("changes"),
              children: [
                "Changes",
                gitFiles.length > 0 && /* @__PURE__ */ jsx4("span", { className: "ce-pill ce-pill--warning", children: gitFiles.length })
              ]
            }
          ),
          /* @__PURE__ */ jsxs4(
            "button",
            {
              type: "button",
              className: "ce-btn",
              "data-active": tab === "pinned",
              onClick: () => setTab("pinned"),
              children: [
                "Pinned",
                pinned.length > 0 && /* @__PURE__ */ jsx4("span", { className: "ce-pill ce-pill--muted", children: pinned.length })
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsxs4("div", { className: "ce-sidebar-actions", children: [
          /* @__PURE__ */ jsx4(
            "button",
            {
              type: "button",
              className: "ce-icon-btn",
              title: "Search in workspace",
              onClick: actions.openSearchSurface,
              children: /* @__PURE__ */ jsx4(Search, { size: 12, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx4(
            "button",
            {
              type: "button",
              className: "ce-icon-btn",
              title: "Refresh",
              onClick: refreshAll,
              children: /* @__PURE__ */ jsx4(RefreshCw, { size: 12, "aria-hidden": "true" })
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs4("div", { className: "ce-filter-wrap", children: [
        /* @__PURE__ */ jsx4(
          "input",
          {
            type: "text",
            className: filter ? "ce-input ce-input--clearable" : "ce-input",
            value: filter,
            onChange: (e) => setFilter(e.target.value),
            placeholder: tab === "files" ? "Filter loaded files..." : "Filter list..."
          }
        ),
        filter && /* @__PURE__ */ jsx4(
          "button",
          {
            type: "button",
            className: "ce-icon-btn ce-icon-btn--sm ce-filter-clear",
            onClick: () => setFilter(""),
            title: "Clear filter",
            children: /* @__PURE__ */ jsx4(X, { size: 11, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    error && /* @__PURE__ */ jsx4("div", { className: "ce-error", children: error }),
    tab === "files" && /* @__PURE__ */ jsx4("div", { className: "ce-list", children: renderTreeNodes("", 0) }),
    tab === "changes" && /* @__PURE__ */ jsx4("div", { className: "ce-list", children: filteredGitFiles.length === 0 ? /* @__PURE__ */ jsx4("div", { className: "ce-empty", children: "Working tree clean." }) : filteredGitFiles.map((file) => {
      const badge = gitStatusBadge(file);
      const base = basename(file.path);
      return /* @__PURE__ */ jsxs4(
        "div",
        {
          className: "ce-row",
          role: "button",
          tabIndex: 0,
          onClick: () => actions.openDiffSurface(file.path),
          onKeyDown: (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              actions.openDiffSurface(file.path);
            }
          },
          title: file.path,
          children: [
            /* @__PURE__ */ jsx4("span", { className: `ce-pill ce-pill--${badge.tone}`, children: badge.code }),
            /* @__PURE__ */ jsx4("span", { className: "ce-row-label", children: base }),
            /* @__PURE__ */ jsx4("span", { className: "ce-row-actions", children: /* @__PURE__ */ jsx4(
              "button",
              {
                type: "button",
                className: "ce-icon-btn",
                title: "Open file",
                onClick: (e) => {
                  e.stopPropagation();
                  actions.openFileSurface(file.path);
                },
                children: /* @__PURE__ */ jsx4(FileCodeCorner, { size: 11, "aria-hidden": "true" })
              }
            ) })
          ]
        },
        file.path
      );
    }) }),
    tab === "pinned" && /* @__PURE__ */ jsx4("div", { className: "ce-list", children: filteredPinned.length === 0 ? /* @__PURE__ */ jsx4("div", { className: "ce-empty", children: "No pinned files yet. Hover any file to pin it." }) : filteredPinned.map((filePath) => {
      const base = basename(filePath);
      return /* @__PURE__ */ jsxs4(
        "div",
        {
          className: "ce-row",
          role: "button",
          tabIndex: 0,
          onClick: () => actions.openFileSurface(filePath),
          onKeyDown: (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              actions.openFileSurface(filePath);
            }
          },
          title: filePath,
          children: [
            /* @__PURE__ */ jsx4(
              FileCodeCorner,
              {
                size: 13,
                className: `ce-file-icon ${fileAccentClass(base)}`,
                "aria-hidden": "true"
              }
            ),
            /* @__PURE__ */ jsx4("span", { className: "ce-row-label", children: base }),
            /* @__PURE__ */ jsx4(
              "button",
              {
                type: "button",
                className: "ce-icon-btn",
                title: "Unpin",
                onClick: (e) => {
                  e.stopPropagation();
                  togglePin(filePath);
                },
                children: /* @__PURE__ */ jsx4(X, { size: 11, "aria-hidden": "true" })
              }
            )
          ]
        },
        filePath
      );
    }) })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/GitInspectorSurface.tsx
import { useEffect as useEffect4, useState as useState5 } from "react";
import { jsx as jsx5, jsxs as jsxs5 } from "react/jsx-runtime";
function GitInspectorSurface({
  params,
  refreshSeq,
  projectId,
  sdk,
  actions
}) {
  const DiffBlock = sdk.ui.components.DiffBlock;
  const initialPath = typeof params?.path === "string" ? params.path : "";
  const [mode, setMode] = useState5("changes");
  const [files, setFiles] = useState5([]);
  const [branch, setBranch] = useState5("HEAD");
  const [selectedPath, setSelectedPath] = useState5(initialPath);
  const [diffText, setDiffText] = useState5("");
  const [commits, setCommits] = useState5([]);
  const [localRefresh, setLocalRefresh] = useState5(0);
  const [error, setError] = useState5("");
  useEffect4(() => {
    if (typeof params?.path === "string" && params.path) {
      setSelectedPath(params.path);
      setMode("changes");
    }
  }, [params?.path]);
  useEffect4(() => {
    let alive = true;
    setError("");
    void sdk.worker.call("git.status", {}).then((st) => {
      if (!alive) return;
      setBranch(st?.branch || "HEAD");
      setFiles(Array.isArray(st?.files) ? st.files : []);
    }).catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      alive = false;
    };
  }, [refreshSeq, localRefresh, projectId, sdk]);
  useEffect4(() => {
    if (mode !== "changes") return;
    let alive = true;
    void sdk.worker.call("git.diff", selectedPath ? { path: selectedPath } : {}).then((res) => {
      if (alive) setDiffText(String(res?.diff ?? ""));
    }).catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      alive = false;
    };
  }, [mode, selectedPath, refreshSeq, localRefresh, projectId, sdk]);
  useEffect4(() => {
    if (mode !== "history") return;
    let alive = true;
    void sdk.worker.call("git.log", { limit: 25 }).then((res) => {
      if (alive) setCommits(Array.isArray(res?.commits) ? res.commits : []);
    }).catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      alive = false;
    };
  }, [mode, refreshSeq, localRefresh, projectId, sdk]);
  return /* @__PURE__ */ jsxs5("div", { "data-plugin-id": PLUGIN_ID, className: "ce-surface", children: [
    /* @__PURE__ */ jsxs5("div", { className: "ce-toolbar", children: [
      /* @__PURE__ */ jsxs5("div", { className: "ce-toolbar-group", children: [
        /* @__PURE__ */ jsxs5("div", { className: "ce-tabs", children: [
          /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              className: "ce-btn",
              "data-active": mode === "changes",
              onClick: () => setMode("changes"),
              children: [
                /* @__PURE__ */ jsx5(FileDiff, { size: 12, "aria-hidden": "true" }),
                `Changes (${files.length})`
              ]
            }
          ),
          /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              className: "ce-btn",
              "data-active": mode === "history",
              onClick: () => setMode("history"),
              children: [
                /* @__PURE__ */ jsx5(RotateCcwClock, { size: 12, "aria-hidden": "true" }),
                "History"
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsxs5("span", { className: "ce-branch-tag", children: [
          /* @__PURE__ */ jsx5(GitBranch, { size: 12, "aria-hidden": "true" }),
          branch
        ] })
      ] }),
      /* @__PURE__ */ jsxs5("div", { className: "ce-toolbar-group", children: [
        sdk.workbench?.git?.isAvailable?.() && /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: () => {
              const req = mode === "history" ? sdk.workbench.git.openPanel?.({ tab: "history" }) : sdk.workbench.git.openDiff?.(selectedPath ? { path: selectedPath } : {});
              void req?.then((res) => {
                if (!res.ok) {
                  sdk.ui.toast({
                    message: res.message || "Unable to open host Git panel.",
                    tone: "warning",
                    durationMs: 2200
                  });
                }
              }).catch((err) => {
                sdk.ui.toast({
                  message: err instanceof Error ? err.message : "Unable to open host Git panel.",
                  tone: "warning",
                  durationMs: 2200
                });
              });
            },
            title: "Open in Workbench Git Panel",
            children: [
              /* @__PURE__ */ jsx5(ExternalLink, { size: 12, "aria-hidden": "true" }),
              "Host Git"
            ]
          }
        ),
        mode === "changes" && selectedPath && /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: () => actions.openFileSurface(selectedPath),
            children: [
              /* @__PURE__ */ jsx5(FileCodeCorner, { size: 12, "aria-hidden": "true" }),
              "Open File"
            ]
          }
        ),
        /* @__PURE__ */ jsx5(
          "button",
          {
            type: "button",
            className: "ce-icon-btn",
            onClick: () => setLocalRefresh((n) => n + 1),
            title: "Refresh",
            children: /* @__PURE__ */ jsx5(RefreshCw, { size: 12, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    error && /* @__PURE__ */ jsx5("div", { className: "ce-error", children: error }),
    mode === "changes" ? /* @__PURE__ */ jsxs5("div", { className: "ce-diff-split", children: [
      /* @__PURE__ */ jsxs5("div", { className: "ce-diff-files", children: [
        /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "ce-row",
            "data-active": selectedPath === "",
            onClick: () => setSelectedPath(""),
            children: [
              /* @__PURE__ */ jsx5(FileDiff, { size: 12, className: "ce-icon-muted", "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { className: "ce-row-label", children: "All Changes" }),
              /* @__PURE__ */ jsx5("span", { className: "ce-pill ce-pill--muted", children: files.length })
            ]
          }
        ),
        files.map((f) => {
          const badge = gitStatusBadge(f);
          return /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              className: "ce-row",
              "data-active": selectedPath === f.path,
              onClick: () => setSelectedPath(f.path),
              title: f.path,
              children: [
                /* @__PURE__ */ jsx5("span", { className: `ce-pill ce-pill--${badge.tone}`, children: badge.code }),
                /* @__PURE__ */ jsx5("span", { className: "ce-row-label ce-row-label--compact", children: f.path })
              ]
            },
            f.path
          );
        })
      ] }),
      /* @__PURE__ */ jsx5("div", { className: "ce-diff-pane", children: /* @__PURE__ */ jsx5(
        DiffBlock,
        {
          diff: diffText,
          filePath: selectedPath || "All Unstaged Changes",
          defaultMode: "unified"
        }
      ) })
    ] }) : /* @__PURE__ */ jsx5("div", { className: "ce-commit-list", children: commits.length === 0 ? /* @__PURE__ */ jsx5("div", { className: "ce-empty", children: "No commits found." }) : commits.map((c, idx) => /* @__PURE__ */ jsxs5("div", { className: "ce-commit-row", children: [
      /* @__PURE__ */ jsx5("span", { className: "ce-commit-sha", children: String(c.oid || "").slice(0, 7) }),
      /* @__PURE__ */ jsx5("span", { className: "ce-commit-msg", children: c.summary || "(no message)" }),
      /* @__PURE__ */ jsx5("span", { className: "ce-commit-meta", children: c.author || "" }),
      /* @__PURE__ */ jsx5("span", { className: "ce-commit-date", children: c.authoredAt ? String(c.authoredAt).slice(0, 10) : "" })
    ] }, c.oid || String(idx))) })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/WorkspaceSearchSurface.tsx
import { useMemo as useMemo5, useState as useState6 } from "react";
import { jsx as jsx6, jsxs as jsxs6 } from "react/jsx-runtime";
function WorkspaceSearchSurface({ sdk, actions }) {
  const [query, setQuery] = useState6("");
  const [caseSensitive, setCaseSensitive] = useState6(false);
  const [useRegex, setUseRegex] = useState6(false);
  const [loading, setLoading] = useState6(false);
  const [result, setResult] = useState6(null);
  const [error, setError] = useState6("");
  const runSearch = async (e) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError("");
    try {
      const res = await sdk.worker.call("search.grep", {
        query: q,
        caseSensitive,
        regex: useRegex,
        maxMatches: 100
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };
  const grouped = useMemo5(() => {
    const map = /* @__PURE__ */ new Map();
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    for (const m of matches) {
      const list = map.get(m.path) ?? [];
      list.push(m);
      map.set(m.path, list);
    }
    return [...map.entries()];
  }, [result]);
  return /* @__PURE__ */ jsxs6("div", { "data-plugin-id": PLUGIN_ID, className: "ce-surface", children: [
    /* @__PURE__ */ jsxs6("form", { className: "ce-search-form", onSubmit: (e) => void runSearch(e), children: [
      /* @__PURE__ */ jsx6(
        "input",
        {
          type: "text",
          className: "ce-input ce-input--search",
          value: query,
          onChange: (e) => setQuery(e.target.value),
          placeholder: "Search across workspace files (press Enter)...",
          autoFocus: true
        }
      ),
      /* @__PURE__ */ jsx6(
        "button",
        {
          type: "button",
          className: "ce-btn ce-btn-outline",
          "data-active": caseSensitive,
          onClick: () => setCaseSensitive((v) => !v),
          title: "Match case",
          children: "Aa"
        }
      ),
      /* @__PURE__ */ jsx6(
        "button",
        {
          type: "button",
          className: "ce-btn ce-btn-outline",
          "data-active": useRegex,
          onClick: () => setUseRegex((v) => !v),
          title: "Use regular expression",
          children: ".*"
        }
      ),
      /* @__PURE__ */ jsxs6(
        "button",
        {
          type: "submit",
          className: "ce-btn ce-btn-primary",
          disabled: loading,
          children: [
            /* @__PURE__ */ jsx6(Search, { size: 12, "aria-hidden": "true" }),
            loading ? "Searching..." : "Search"
          ]
        }
      )
    ] }),
    error && /* @__PURE__ */ jsx6("div", { className: "ce-error", children: error }),
    result ? /* @__PURE__ */ jsx6("div", { className: "ce-search-summary", children: `${result.matches?.length || 0} match(es) in ${grouped.length} file(s) \xB7 scanned ${result.scannedFiles || 0} file(s)${result.truncated ? " (capped)" : ""}` }) : /* @__PURE__ */ jsx6("div", { className: "ce-search-summary", children: "Tip: Click any result row to jump directly to that file with the matching line highlighted." }),
    /* @__PURE__ */ jsx6("div", { className: "ce-search-results", children: grouped.map(([filePath, list]) => /* @__PURE__ */ jsxs6("div", { className: "ce-search-group", children: [
      /* @__PURE__ */ jsxs6("div", { className: "ce-search-group-hdr", children: [
        /* @__PURE__ */ jsx6("span", { children: filePath }),
        /* @__PURE__ */ jsx6("span", { className: "ce-pill ce-pill--muted", children: list.length })
      ] }),
      list.map((m) => /* @__PURE__ */ jsxs6(
        "button",
        {
          type: "button",
          className: "ce-row ce-search-match",
          onClick: () => actions.openFileSurface(m.path, m.line),
          children: [
            /* @__PURE__ */ jsx6("span", { className: "ce-search-line", children: `:${m.line}` }),
            /* @__PURE__ */ jsx6("span", { className: "ce-row-label", children: m.preview })
          ]
        },
        `${m.path}:${m.line}:${m.column}`
      ))
    ] }, filePath)) })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/index.tsx
import { jsx as jsx7 } from "react/jsx-runtime";
function injectStyles() {
  if (typeof document === "undefined") return () => {
  };
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector(selector);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = styles_default;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector(selector);
    existing?.remove();
  };
}
var cleanupStyles = null;
var cleanupDisposables = [];
function activate(sdk) {
  cleanupStyles = injectStyles();
  cleanupDisposables = [];
  const pinnedListeners = /* @__PURE__ */ new Set();
  const pinnedByProject = /* @__PURE__ */ new Map();
  async function loadPinned(projectId) {
    const scope = scopeKey(projectId);
    try {
      const item = await sdk.storage.get(PINNED_STORAGE_KEY, scope);
      const list = Array.isArray(item?.value) ? item.value.filter((x) => typeof x === "string") : [];
      pinnedByProject.set(scope, list);
      for (const fn of pinnedListeners) fn(scope, list);
      return list;
    } catch {
      return pinnedByProject.get(scope) ?? [];
    }
  }
  async function togglePinned(projectId, filePath) {
    const scope = scopeKey(projectId);
    const current = pinnedByProject.get(scope) ?? [];
    const exists = current.includes(filePath);
    const next = exists ? current.filter((p) => p !== filePath) : [filePath, ...current].slice(0, 30);
    pinnedByProject.set(scope, next);
    for (const fn of pinnedListeners) fn(scope, next);
    try {
      await sdk.storage.put(PINNED_STORAGE_KEY, next, scope);
      sdk.ui.toast({
        message: exists ? `Unpinned ${filePath}` : `Pinned ${filePath}`,
        tone: "info",
        durationMs: 1800
      });
    } catch {
    }
  }
  function usePinnedFiles(projectId) {
    const scope = scopeKey(projectId);
    const [pinned, setPinned] = useState7(() => pinnedByProject.get(scope) ?? []);
    useEffect5(() => {
      let alive = true;
      setPinned(pinnedByProject.get(scope) ?? []);
      const onChange = (changedScope, nextList) => {
        if (alive && changedScope === scope) setPinned(nextList);
      };
      pinnedListeners.add(onChange);
      void loadPinned(projectId);
      return () => {
        alive = false;
        pinnedListeners.delete(onChange);
      };
    }, [projectId, scope]);
    const toggle = useCallback3(
      (filePath) => {
        void togglePinned(projectId, filePath);
      },
      [projectId]
    );
    return [pinned, toggle];
  }
  const actions = {
    openFileSurface(filePath, highlightLine, highlightColumn) {
      sdk.ui.openSurface({
        surfaceId: "code-viewer",
        resourceKey: filePath,
        title: basename(filePath),
        params: {
          path: filePath,
          ...highlightLine ? { highlightLine } : {},
          ...highlightColumn ? { highlightColumn } : {}
        }
      });
    },
    openDiffSurface(filePath) {
      sdk.ui.openSurface({
        surfaceId: "diff-viewer",
        resourceKey: "git-inspector",
        title: "Git Inspector",
        params: filePath ? { path: filePath } : {}
      });
    },
    openSearchSurface() {
      sdk.ui.openSurface({
        surfaceId: "workspace-search",
        resourceKey: "workspace-search",
        title: "Code Search"
      });
    },
    usePinnedFiles
  };
  const renderFileTree = (props) => /* @__PURE__ */ jsx7(FileTreeSidebar, { ...props, sdk, actions });
  const renderBranchStatus = (props) => /* @__PURE__ */ jsx7(BranchStatusBar, { ...props, sdk, actions });
  const renderCodeViewer = (props) => /* @__PURE__ */ jsx7(CodeViewerSurface, { ...props, sdk, actions });
  const renderDiffViewer = (props) => /* @__PURE__ */ jsx7(GitInspectorSurface, { ...props, sdk, actions });
  const renderWorkspaceSearch = (props) => /* @__PURE__ */ jsx7(WorkspaceSearchSurface, { ...props, sdk, actions });
  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: "file-tree",
      slot: "sidebar-section",
      title: "Code Explorer",
      order: 20,
      render: renderFileTree
    }),
    sdk.ui.registerSlot({
      id: "branch-status",
      slot: "status-bar",
      order: 30,
      render: renderBranchStatus
    }),
    sdk.ui.registerSurface({
      id: "code-viewer",
      title: "Code Preview",
      render: renderCodeViewer
    }),
    sdk.ui.registerSurface({
      id: "diff-viewer",
      title: "Git Inspector",
      render: renderDiffViewer
    }),
    sdk.ui.registerSurface({
      id: "workspace-search",
      title: "Code Search",
      singleton: true,
      render: renderWorkspaceSearch
    }),
    sdk.ui.registerCommand({
      id: "open-diff",
      title: "Code Explorer: Open Git Inspector",
      run: () => actions.openDiffSurface("")
    }),
    sdk.ui.registerCommand({
      id: "open-search",
      title: "Code Explorer: Search in Workspace",
      run: () => actions.openSearchSurface()
    })
  );
}
function deactivate() {
  for (const dispose of cleanupDisposables) {
    try {
      dispose();
    } catch {
    }
  }
  cleanupDisposables = [];
  cleanupStyles?.();
  cleanupStyles = null;
}
export {
  activate,
  deactivate
};
