// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/code-explorer-ide/src/client/index.tsx
import { useCallback as useCallback13, useEffect as useEffect16, useMemo as useMemo18, useState as useState17 } from "react";

// examples/plugins/code-explorer-ide/src/client/styles.css
var styles_default = "[data-plugin-id='community.code-explorer-ide'] {\n  --ce-radius: var(--radius-sm, 6px);\n  --ce-bg: var(--ui-background);\n  --ce-fg: var(--ui-foreground);\n  --ce-card: var(--ui-card, var(--ui-background));\n  --ce-sidebar: var(--ui-sidebar, var(--ui-background));\n  --ce-muted: var(--ui-muted);\n  --ce-muted-fg: var(--ui-muted-foreground);\n  --ce-hover: var(--ui-accent);\n  --ce-active: var(--ui-selected);\n  --ce-primary: var(--ui-primary);\n  --ce-primary-fg: var(--ui-primary-foreground);\n  --ce-border: var(--ui-border);\n  --ce-success: var(--ui-success);\n  --ce-warning: var(--ui-warning);\n  --ce-destructive: var(--ui-destructive);\n  --ce-info: var(--ui-info);\n  --ce-font-body: var(--font-body, system-ui, -apple-system, sans-serif);\n  --ce-font-mono: var(\n    --font-mono,\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Monaco,\n    Consolas,\n    monospace\n  );\n\n  color: var(--ce-fg);\n  font-family: var(--ce-font-body);\n}\n\n/* \u2500\u2500 Shared Controls \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: inherit;\n  border-radius: var(--ce-radius);\n  padding: 2px 7px;\n  height: 24px;\n  font-size: 11px;\n  font-weight: 450;\n  line-height: 1.3;\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn:hover:not(:disabled) {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn:disabled {\n  opacity: 0.55;\n  cursor: default;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn[data-active='true'] {\n  background: var(--ce-active);\n  border-color: color-mix(in srgb, var(--ce-primary) 28%, transparent);\n  color: var(--ce-fg);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-outline {\n  border-color: var(--ce-border);\n  background: var(--ce-card);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-primary {\n  background: var(--ce-primary);\n  color: var(--ce-primary-fg);\n  border-color: var(--ce-primary);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-primary:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--ce-primary) 88%, var(--ce-bg));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 22px;\n  height: 22px;\n  border: none;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  border-radius: 5px;\n  cursor: pointer;\n  padding: 0;\n  flex-shrink: 0;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn--sm {\n  width: 18px;\n  height: 18px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn[data-pinned='true'] {\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input {\n  width: 100%;\n  min-width: 0;\n  height: 26px;\n  padding: 0 8px;\n  border-radius: var(--ce-radius);\n  border: 1px solid var(--ce-border);\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  font-size: 11px;\n  font-family: var(--ce-font-body);\n  outline: none;\n  transition:\n    border-color 120ms ease,\n    box-shadow 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input::placeholder {\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input:focus {\n  border-color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--clearable {\n  padding-right: 22px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--find {\n  width: 148px;\n  height: 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--search {\n  flex: 1;\n  height: 28px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 2px;\n  border-radius: calc(var(--ce-radius) + 1px);\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs .ce-btn {\n  height: 20px;\n  padding: 0 7px;\n  border-radius: calc(var(--ce-radius) - 2px);\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs .ce-btn[data-active='true'] {\n  background: var(--ce-card);\n  border-color: var(--ce-border);\n  color: var(--ce-fg);\n  font-weight: 550;\n  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));\n}\n\n/* \u2500\u2500 Rows & Tree \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-row {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  width: 100%;\n  min-width: 0;\n  padding: 3px 6px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: inherit;\n  font-size: 12px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row[data-active='true'] {\n  background: var(--ce-active);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-label {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-label--compact {\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-actions {\n  opacity: 0;\n  transition: opacity 100ms ease;\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row:hover .ce-row-actions,\n[data-plugin-id='community.code-explorer-ide'] .ce-row:focus-within .ce-row-actions {\n  opacity: 1;\n}\n\n/* \u2500\u2500 Pills, Badges & Dots \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-pill {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  border-radius: 999px;\n  padding: 0 5px;\n  min-width: 16px;\n  height: 16px;\n  font-size: 10px;\n  font-family: var(--ce-font-mono);\n  font-weight: 600;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--muted {\n  background: var(--ce-hover);\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--active {\n  background: var(--ce-active);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--success {\n  color: var(--ce-success);\n  background: color-mix(in srgb, var(--ce-success) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--warning {\n  color: var(--ce-warning);\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--destructive {\n  color: var(--ce-destructive);\n  background: color-mix(in srgb, var(--ce-destructive) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--info {\n  color: var(--ce-info);\n  background: color-mix(in srgb, var(--ce-info) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dot--warning {\n  background: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dot--success {\n  background: var(--ce-success);\n}\n\n/* \u2500\u2500 File & Folder Icon Accents \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-muted {\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-folder-icon {\n  color: var(--ce-info);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon {\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--ts {\n  color: var(--ce-info);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--js,\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--json {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--css {\n  color: color-mix(in srgb, var(--ce-info) 65%, var(--ce-destructive));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--py {\n  color: var(--ce-success);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--rs {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--md,\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--default {\n  color: var(--ce-muted-fg);\n}\n\n/* \u2500\u2500 Sidebar Explorer \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-sidebar {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-sticky {\n  position: sticky;\n  top: 0;\n  z-index: 2;\n  background: var(--ce-sidebar);\n  padding: 2px 0 6px;\n  border-bottom: 1px solid var(--ce-border);\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-bar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-sidebar-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-filter-wrap {\n  position: relative;\n  display: flex;\n  align-items: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-filter-clear {\n  position: absolute;\n  right: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-list {\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n  padding-top: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-loading-row {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding-block: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-empty {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding: 8px 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-error {\n  font-size: 11px;\n  color: var(--ce-destructive);\n  padding: 2px 4px;\n}\n\n/* \u2500\u2500 Surfaces (CodeViewer, Search) \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-surface {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  overflow: hidden;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 2px 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-group {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-mono {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n}\n\n/* \u2500\u2500 Workspace Search \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-search-form {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-controls {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search {\n  padding: 6px 8px;\n  min-width: 0;\n  width: 100%;\n  box-sizing: border-box;\n  overflow-x: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search .ce-search-form {\n  flex-direction: column;\n  align-items: stretch;\n  min-width: 0;\n  width: 100%;\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search .ce-input--search {\n  flex: 1 1 0;\n  width: 0;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-surface--sidebar-search .ce-search-controls {\n  justify-content: space-between;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-summary {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-results {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  flex: 1 1 0;\n  min-width: 0;\n  min-height: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  overscroll-behavior: contain;\n  scrollbar-gutter: stable;\n  scrollbar-width: thin;\n  scrollbar-color: color-mix(in srgb, var(--ce-muted-fg) 42%, transparent) transparent;\n  padding-right: 2px;\n  padding-bottom: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-results::-webkit-scrollbar {\n  width: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-results::-webkit-scrollbar-track {\n  background: transparent;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-results::-webkit-scrollbar-thumb {\n  background: color-mix(in srgb, var(--ce-muted-fg) 38%, transparent);\n  border-radius: 999px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-results::-webkit-scrollbar-thumb:hover {\n  background: color-mix(in srgb, var(--ce-muted-fg) 62%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-group-path {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-group {\n  flex-shrink: 0;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  overflow: hidden;\n  background: var(--ce-card);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-group-hdr {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 4px 8px;\n  background: var(--ce-muted);\n  font-size: 11px;\n  font-family: var(--ce-font-mono);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match {\n  border-radius: 0;\n  padding: 3px 8px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-line {\n  color: var(--ce-muted-fg);\n  min-width: 34px;\n  text-align: right;\n  flex-shrink: 0;\n}\n\n/* \u2500\u2500 Status Bar \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-status-bar {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-branch {\n  font-family: var(--ce-font-mono);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-dirty {\n  color: var(--ce-warning);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-tools {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding-left: 2px;\n}\n\n/* \u2500\u2500 Monaco Editable Surface, Conflict Banner & Problems Drawer \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-surface--editor {\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-shell {\n  position: relative;\n  flex: 1 1 0;\n  min-height: 0;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  overflow: hidden;\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-mono,\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count,\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-loc,\n[data-plugin-id='community.code-explorer-ide'] .ce-pill {\n  font-variant-numeric: tabular-nums;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-item:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-danger {\n  background: var(--ce-destructive);\n  color: var(--ui-destructive-foreground, #ffffff);\n  border-color: var(--ce-destructive);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-danger:hover:not(:disabled) {\n  opacity: 0.9;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dirty-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 1px 7px;\n  height: 20px;\n  border-radius: 999px;\n  font-size: 11px;\n  font-weight: 550;\n  white-space: nowrap;\n  flex-shrink: 0;\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n  color: var(--ce-warning);\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 35%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dirty-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-trigger,\n[data-plugin-id='community.code-explorer-ide'] .ce-status-diag {\n  display: inline-flex;\n  align-items: center;\n  gap: 7px;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-status-diag {\n  padding: 0 6px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count--error {\n  color: var(--ce-destructive);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-count--warning {\n  color: var(--ce-warning);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-conflict-banner {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  flex-wrap: wrap;\n  padding: 7px 10px;\n  margin-bottom: 8px;\n  border-radius: var(--ce-radius);\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));\n  background: color-mix(in srgb, var(--ce-warning) 12%, var(--ce-card));\n  color: var(--ce-fg);\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-conflict-copy {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-conflict-copy svg {\n  color: var(--ce-warning);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-bottom-slot {\n  display: flex;\n  flex-direction: column;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-drawer {\n  display: flex;\n  flex-direction: column;\n  margin-top: 2px;\n  max-height: 210px;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  background: var(--ce-card);\n  overflow: hidden;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-drawer--embedded {\n  margin-top: 0;\n  max-height: none;\n  flex: 1 1 auto;\n  min-height: 0;\n  height: 100%;\n  width: 100%;\n  border: none;\n  border-radius: 0;\n  background: transparent;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 5px 8px;\n  border-bottom: 1px solid var(--ce-border);\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-title {\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--ce-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-list {\n  overflow-y: auto;\n  padding: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-empty {\n  padding: 16px 12px;\n  text-align: center;\n  font-size: 12px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-group + .ce-problems-group {\n  margin-top: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-group-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 3px 6px;\n  font-size: 11px;\n  font-weight: 550;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-path {\n  font-family: var(--ce-font-mono);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-item {\n  display: grid;\n  grid-template-columns: 16px minmax(0, 1fr) auto auto;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 4px 8px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  line-height: 1.4;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--error {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--warning {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--info,\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-icon--hint {\n  color: var(--ce-info);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-message {\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-code {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-loc {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-btn,\n  [data-plugin-id='community.code-explorer-ide'] .ce-icon-btn,\n  [data-plugin-id='community.code-explorer-ide'] .ce-row,\n  [data-plugin-id='community.code-explorer-ide'] .ce-row-actions {\n    transition: none;\n  }\n}\n\n/* \u2500\u2500 Phase 2B-3: Multi-tab Editor Bar, Dirty Close Confirm, References & Tree Diagnostics \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-file-icon--go {\n  color: #0284c7;\n}\n\n:is(.dark, [data-theme='dark'], [data-theme='midnight'])\n  [data-plugin-id='community.code-explorer-ide']\n  .ce-file-icon--go {\n  color: #38bdf8;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs-bar {\n  display: flex;\n  align-items: stretch;\n  gap: 4px;\n  min-width: 0;\n  border-bottom: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-nav-history-group {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 0 4px 0 6px;\n  flex-shrink: 0;\n  border-right: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-nav-history-btn {\n  width: 22px;\n  height: 22px;\n  padding: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs {\n  display: flex;\n  align-items: stretch;\n  gap: 2px;\n  flex: 1;\n  min-width: 0;\n  overflow-x: auto;\n  overflow-y: hidden;\n  padding: 2px 2px 0;\n  scrollbar-width: none;\n  -ms-overflow-style: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap {\n  display: inline-flex;\n  align-items: center;\n  flex-shrink: 0;\n  border: 1px solid transparent;\n  border-bottom: none;\n  border-radius: 6px 6px 0 0;\n  background: transparent;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap[data-active='true'] {\n  background: var(--ce-card);\n  border-color: var(--ce-border);\n  box-shadow: inset 0 2px 0 var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  padding: 5px 6px 5px 9px;\n  border: none;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  font-size: 12px;\n  line-height: 1.3;\n  white-space: nowrap;\n  flex-shrink: 0;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-editor-tab-wrap[data-active='true']\n  .ce-editor-tab {\n  color: var(--ce-fg);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-label {\n  max-width: 160px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tab-dirty-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  background: var(--ce-warning);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tab-diag {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  min-width: 16px;\n  height: 16px;\n  padding: 0 4px;\n  border-radius: 999px;\n  font-size: 10px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  line-height: 1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tab-diag--error,\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badge--error {\n  background: color-mix(in srgb, var(--ce-destructive) 14%, transparent);\n  color: #b91c1c;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tab-diag--warning,\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badge--warning {\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n  color: #92400e;\n}\n\n:is(.dark, [data-theme='dark'], [data-theme='midnight'])\n  [data-plugin-id='community.code-explorer-ide']\n  .ce-tab-diag--error,\n:is(.dark, [data-theme='dark'], [data-theme='midnight'])\n  [data-plugin-id='community.code-explorer-ide']\n  .ce-tree-diag-badge--error {\n  color: #fca5a5;\n}\n\n:is(.dark, [data-theme='dark'], [data-theme='midnight'])\n  [data-plugin-id='community.code-explorer-ide']\n  .ce-tab-diag--warning,\n:is(.dark, [data-theme='dark'], [data-theme='midnight'])\n  [data-plugin-id='community.code-explorer-ide']\n  .ce-tree-diag-badge--warning {\n  color: #fcd34d;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 18px;\n  height: 18px;\n  margin-right: 4px;\n  border: none;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close:hover {\n  background: var(--ce-muted);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-close-confirm-bar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n  padding: 6px 10px;\n  margin-bottom: 8px;\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));\n  border-radius: var(--ce-radius);\n  background: color-mix(in srgb, var(--ce-warning) 10%, var(--ce-card));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-empty-editor {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  flex: 1;\n  min-height: 220px;\n  font-size: 13px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-origin {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  max-width: 280px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ref-item {\n  display: grid;\n  grid-template-columns: 16px minmax(0, 1fr) auto;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 4px 8px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  line-height: 1.4;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ref-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ref-icon {\n  color: var(--ce-primary);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badges {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-diag-badge {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  min-width: 16px;\n  height: 15px;\n  padding: 0 4px;\n  border-radius: 999px;\n  font-size: 10px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  line-height: 1;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap {\n    transition: none;\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-path {\n  font-family: var(--ce-font-mono);\n  font-size: 12px;\n  font-weight: 550;\n  color: var(--ce-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-error-box {\n  padding: 12px;\n  border: 1px solid color-mix(in srgb, var(--ce-destructive) 40%, var(--ce-border));\n  border-radius: var(--ce-radius);\n  background: color-mix(in srgb, var(--ce-destructive) 10%, var(--ce-card));\n  color: var(--ce-destructive);\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 8px 12px;\n  padding: 4px 2px 0;\n  margin-top: 2px;\n  border-top: 1px solid var(--ce-border);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  color: var(--ce-muted-fg);\n}\n\n/* \u2500\u2500 UI Final Review Polish: Toolbar Hierarchy, Tab Disambiguation, Reference Previews & A11y \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-save-clean {\n  color: var(--ce-muted-fg);\n  border-color: var(--ce-border);\n  background: transparent;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-icon-btn[data-copied='true'] {\n  color: var(--ce-success);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar--editor {\n  flex-wrap: nowrap;\n  gap: 10px;\n  padding: 2px 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-path-group {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-path-dir {\n  color: var(--ce-muted-fg);\n  font-weight: 400;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-path-file {\n  color: var(--ce-fg);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-meta {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar-divider {\n  width: 1px;\n  height: 14px;\n  margin: 0 3px;\n  background: var(--ce-border);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-dir {\n  font-size: 10.5px;\n  color: var(--ce-muted-fg);\n  opacity: 0.85;\n  max-width: 88px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close {\n  opacity: 0;\n  transition:\n    opacity 100ms ease,\n    background-color 100ms ease,\n    color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-editor-tab-wrap[data-active='true']\n  .ce-editor-tab-close,\n[data-plugin-id='community.code-explorer-ide']\n  .ce-editor-tab-wrap[data-dirty='true']\n  .ce-editor-tab-close,\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap:hover .ce-editor-tab-close,\n[data-plugin-id='community.code-explorer-ide']\n  .ce-editor-tab-wrap:focus-within\n  .ce-editor-tab-close {\n  opacity: 1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabs-overflow {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n  padding: 0 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-popover-menu {\n  position: absolute;\n  top: calc(100% + 4px);\n  right: 0;\n  z-index: 30;\n  min-width: 176px;\n  padding: 4px;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  background: var(--ce-card);\n  box-shadow: 0 6px 18px var(--ui-shadow, rgb(0 0 0 / 0.12));\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-popover-header {\n  padding: 3px 8px 4px;\n  font-size: 10.5px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  color: var(--ce-muted-fg);\n  border-bottom: 1px solid var(--ce-border);\n  margin-bottom: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-popover-item {\n  display: flex;\n  align-items: center;\n  width: 100%;\n  padding: 5px 8px;\n  border: none;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 11.5px;\n  text-align: left;\n  cursor: pointer;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-popover-item:hover:not(:disabled) {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-popover-item:disabled {\n  opacity: 0.45;\n  cursor: default;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-path-name {\n  color: var(--ce-fg);\n  font-weight: 600;\n  margin-right: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-problems-path-dir {\n  color: var(--ce-muted-fg);\n  font-weight: 400;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ref-snippet {\n  font-family: var(--ce-font-mono);\n  font-size: 11.5px;\n  color: var(--ce-fg);\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ref-fallback {\n  font-size: 11.5px;\n  color: var(--ce-muted-fg);\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-group {\n  display: inline-flex;\n  align-items: center;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 20px;\n  padding: 0 6px;\n  border: 1px solid transparent;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 100ms ease,\n    color 100ms ease,\n    border-color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger[data-active='true'] {\n  background: var(--ce-active);\n  border-color: color-mix(in srgb, var(--ce-primary) 28%, transparent);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-sync {\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-sync--dirty {\n  color: var(--ce-warning);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item {\n  display: flex;\n  align-items: center;\n  gap: 2px;\n  width: 100%;\n  min-width: 0;\n  border-radius: 5px;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item[data-active='true'] {\n  background: var(--ce-active);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-main {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  flex: 1;\n  min-width: 0;\n  padding: 3px 6px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: inherit;\n  font-size: 12px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item[data-active='true'] .ce-row-main {\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item .ce-row-actions {\n  padding-right: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item:hover .ce-row-actions,\n[data-plugin-id='community.code-explorer-ide'] .ce-row-item:focus-within .ce-row-actions {\n  opacity: 1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-empty {\n  display: flex;\n  flex-direction: column;\n  align-items: flex-start;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-empty-reset {\n  border-color: var(--ce-border);\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  height: 22px;\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ref-item:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-row-main:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger:focus-visible,\n[data-plugin-id='community.code-explorer-ide'] .ce-popover-item:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: 1px;\n}\n\n@media (max-width: 900px) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-toolbar--editor {\n    flex-wrap: wrap;\n  }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-close,\n  [data-plugin-id='community.code-explorer-ide'] .ce-meta-trigger,\n  [data-plugin-id='community.code-explorer-ide'] .ce-row-item {\n    transition: none;\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs::-webkit-scrollbar {\n  display: none;\n  width: 0;\n  height: 0;\n}\n\n/* \u2500\u2500 Batch P0-1: File Tree CRUD, Keyboard Nav, Context Menu, Dialog & Connected Editor Header \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-tab-count {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  min-width: 15px;\n  height: 15px;\n  padding: 0 4px;\n  border-radius: 999px;\n  background: var(--ce-hover);\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-filter-icon {\n  position: absolute;\n  left: 8px;\n  color: var(--ce-muted-fg);\n  pointer-events: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--with-icon {\n  padding-left: 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-section-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 3px 2px 0;\n  min-height: 22px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-section-title {\n  font-size: 10.5px;\n  font-weight: 650;\n  letter-spacing: 0.06em;\n  color: var(--ce-muted-fg);\n  user-select: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-section-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-section-actions .ce-icon-btn:disabled {\n  opacity: 0.35;\n  cursor: default;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  gap: 0;\n  padding-bottom: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-branch {\n  display: flex;\n  flex-direction: column;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row {\n  position: relative;\n  display: flex;\n  align-items: center;\n  gap: 2px;\n  width: 100%;\n  min-width: 0;\n  min-height: 26px;\n  border-radius: 5px;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-active='true'] {\n  background: var(--ce-active);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-active='true']::before {\n  content: '';\n  position: absolute;\n  left: 0;\n  top: 4px;\n  bottom: 4px;\n  width: 2.5px;\n  border-radius: 0 2px 2px 0;\n  background: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row-main {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex: 1;\n  min-width: 0;\n  min-height: 26px;\n  padding: 3px 6px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: inherit;\n  font-size: 12.5px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-active='true'] .ce-tree-row-main {\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row-main:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: -2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row .ce-row-actions {\n  padding-right: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row:hover .ce-row-actions,\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row:focus-within .ce-row-actions {\n  opacity: 1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-indent-guide {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n  width: 1px;\n  background: color-mix(in srgb, var(--ce-border) 75%, transparent);\n  pointer-events: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-meta {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-num {\n  font-family: var(--ce-font-mono);\n  font-size: 10.5px;\n  font-weight: 650;\n  font-variant-numeric: tabular-nums;\n  line-height: 1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-num--error {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-diag-num--warning {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-git-letter {\n  font-family: var(--ce-font-mono);\n  font-size: 10.5px;\n  font-weight: 650;\n  font-variant-numeric: tabular-nums;\n  width: 12px;\n  text-align: center;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--warning {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--success {\n  color: var(--ce-success);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--destructive {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-git-letter--info {\n  color: var(--ce-info);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pinned-dir {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  max-width: 110px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-inline-edit-wrap {\n  position: relative;\n  display: flex;\n  align-items: flex-start;\n  gap: 6px;\n  padding-top: 3px;\n  padding-bottom: 3px;\n  padding-right: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-inline-edit-wrap > svg {\n  margin-top: 5px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-inline-input-col {\n  flex: 1;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-inline-input {\n  width: 100%;\n  min-width: 0;\n  height: 24px;\n  padding: 0 6px;\n  border-radius: 4px;\n  border: 1px solid var(--ce-primary);\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  font-size: 12px;\n  font-family: var(--ce-font-mono);\n  outline: none;\n  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ce-primary) 18%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-inline-input[aria-invalid='true'] {\n  border-color: var(--ce-destructive);\n  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ce-destructive) 18%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-inline-error {\n  font-size: 10.5px;\n  line-height: 1.3;\n  color: var(--ce-destructive);\n}\n\n/* \u2500\u2500 Portal Context Menu & Controlled Confirmation Dialog \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-portal-layer {\n  position: fixed;\n  inset: 0;\n  z-index: 90;\n  pointer-events: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-menu {\n  position: fixed;\n  pointer-events: auto;\n  min-width: 224px;\n  max-height: calc(100vh - 16px);\n  overflow-y: auto;\n  padding: 4px;\n  border: 1px solid var(--ce-border);\n  border-radius: 8px;\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  box-shadow: 0 10px 28px var(--ui-shadow, rgb(0 0 0 / 0.16));\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 6px 8px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  text-align: left;\n  cursor: pointer;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: -2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item:disabled {\n  opacity: 0.45;\n  cursor: not-allowed;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item:disabled:hover {\n  background: transparent;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row--cut {\n  opacity: 0.55;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item--danger {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-item--danger:hover {\n  background: color-mix(in srgb, var(--ce-destructive) 12%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-kbd {\n  margin-left: auto;\n  font-family: var(--ce-font-mono);\n  font-size: 10.5px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-context-sep {\n  height: 1px;\n  margin: 3px 4px;\n  background: var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-dialog-backdrop {\n  pointer-events: auto;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 16px;\n  background: rgb(0 0 0 / 0.42);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog {\n  width: min(420px, 100%);\n  border-radius: 10px;\n  border: 1px solid var(--ce-border);\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  box-shadow: 0 18px 42px var(--ui-shadow, rgb(0 0 0 / 0.24));\n  padding: 16px;\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-header {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-warn-icon {\n  color: var(--ce-warning);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-title {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 1.3;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-body {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  font-size: 12.5px;\n  line-height: 1.5;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-text {\n  margin: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-path {\n  font-family: var(--ce-font-mono);\n  font-size: 11.5px;\n  color: var(--ce-fg);\n  background: var(--ce-muted);\n  padding: 1px 5px;\n  border-radius: 4px;\n  word-break: break-all;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-dirty-box {\n  padding: 8px 10px;\n  border-radius: 6px;\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 42%, var(--ce-border));\n  background: color-mix(in srgb, var(--ce-warning) 10%, var(--ce-card));\n  color: var(--ce-fg);\n  font-size: 11.5px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-dirty-list {\n  margin: 5px 0 0;\n  padding-left: 16px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-footer {\n  display: flex;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 8px;\n  padding-top: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-dialog-footer .ce-btn {\n  height: 28px;\n  padding: 0 11px;\n  font-size: 12px;\n}\n\n/* \u2500\u2500 Connected Editor Tab Bar & Slim Breadcrumb Strip (v3) \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-surface--editor {\n  gap: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs-bar {\n  background: var(--ce-muted);\n  border-bottom: 1px solid var(--ce-border);\n  padding-right: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tabs {\n  padding: 3px 4px 0;\n  overflow-y: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-editor-tab-wrap[data-active='true'] {\n  background: var(--ce-bg);\n  border-color: var(--ce-border);\n  margin-bottom: -1px;\n  padding-bottom: 1px;\n  box-shadow: inset 0 2px 0 var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-toolbar--editor {\n  min-height: 29px;\n  padding: 2px 8px;\n  background: var(--ce-bg);\n  border-bottom: 1px solid var(--ce-border);\n  gap: 8px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumbs {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  min-width: 0;\n  overflow: hidden;\n  font-size: 11.5px;\n  line-height: 1.3;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumb-seg {\n  color: var(--ce-muted-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumb-sep {\n  color: var(--ce-muted-fg);\n  opacity: 0.65;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-breadcrumb-current {\n  color: var(--ce-fg);\n  font-weight: 600;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-save-dirty {\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n  border-color: color-mix(in srgb, var(--ce-warning) 42%, transparent);\n  color: var(--ce-warning);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-save-dirty:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--ce-warning) 24%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-surface--editor .ce-editor-shell {\n  border-top: none;\n  border-radius: 0 0 var(--ce-radius) var(--ce-radius);\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-tree-row,\n  [data-plugin-id='community.code-explorer-ide'] .ce-context-item,\n  [data-plugin-id='community.code-explorer-ide'] .ce-inline-input {\n    transition: none;\n  }\n}\n\n/* \u2500\u2500 Batch P0-2: Workspace Search & Safe Replace \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-search-form {\n  display: flex;\n  flex-direction: column;\n  align-items: stretch;\n  gap: 6px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-row {\n  display: flex;\n  align-items: flex-start;\n  gap: 4px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--multiline {\n  min-height: 28px;\n  height: auto;\n  max-height: 112px;\n  padding: 5px 8px;\n  line-height: 1.4;\n  resize: none;\n  overflow-y: auto;\n  font-family: inherit;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-multiline-badge {\n  display: inline-flex;\n  align-items: center;\n  margin-left: 5px;\n  padding: 0 4px;\n  border-radius: 3px;\n  font-size: 10px;\n  font-family: var(--ce-font-mono);\n  line-height: 1.4;\n  color: var(--ce-muted-fg);\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n  vertical-align: middle;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-row--replace {\n  padding-left: 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-toggle-replace {\n  width: 20px;\n  height: 24px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--replace {\n  flex: 1 1 0;\n  width: 0;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-input--filter {\n  flex: 1 1 auto;\n  width: 100%;\n  min-width: 0;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-replace-all-btn {\n  flex-shrink: 0;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-controls {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 4px;\n  padding-left: 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-flags {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-flag-btn {\n  min-width: 24px;\n  padding: 0 5px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-word-glyph {\n  text-decoration: underline;\n  text-underline-offset: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-filters {\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n  padding: 6px 0 2px 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-filter-field {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-filter-label {\n  font-size: 10px;\n  font-weight: 500;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm {\n  display: flex;\n  flex-direction: column;\n  flex-shrink: 0;\n  gap: 6px;\n  padding: 8px 10px;\n  border: 1px solid color-mix(in srgb, var(--ce-warning) 45%, var(--ce-border));\n  border-radius: var(--ce-radius);\n  background: color-mix(in srgb, var(--ce-warning) 9%, var(--ce-card));\n  font-size: 11.5px;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-hdr {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-note {\n  margin: 0;\n  font-size: 11px;\n  line-height: 1.45;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-dirty {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-replace-confirm-actions {\n  display: flex;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-replace-status {\n  flex-shrink: 0;\n  padding: 5px 8px;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  background: var(--ce-muted);\n  color: var(--ce-fg);\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-group-right {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-pill--dirty {\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n  color: var(--ce-warning);\n  font-size: 10px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match-row {\n  display: flex;\n  align-items: center;\n  gap: 2px;\n  min-width: 0;\n  border-top: 1px solid color-mix(in srgb, var(--ce-border) 50%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match-row .ce-search-match {\n  flex: 1 1 auto;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match-replace-btn {\n  margin-right: 4px;\n  flex-shrink: 0;\n  opacity: 0.72;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-search-match-row:hover\n  .ce-search-match-replace-btn,\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match-replace-btn:focus-visible {\n  opacity: 1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-hit {\n  background: color-mix(in srgb, var(--ce-primary) 22%, transparent);\n  color: inherit;\n  border-radius: 2px;\n  padding: 0 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-hit--del {\n  background: color-mix(in srgb, var(--ce-destructive) 18%, transparent);\n  text-decoration: line-through;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-search-hit--ins {\n  background: color-mix(in srgb, var(--ce-success) 20%, transparent);\n  color: var(--ce-success);\n  text-decoration: none;\n  margin-left: 2px;\n}\n\n/* \u2500\u2500 P0-3 Quick Open Palette (ide-header-actions trigger & Portal modal) \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'].ce-qo-anchor {\n  display: inline-flex;\n  align-items: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  height: 26px;\n  padding: 0 9px;\n  border: 1px solid var(--ce-border);\n  border-radius: 6px;\n  background: var(--ce-card);\n  color: var(--ce-muted-fg);\n  font-size: 11.5px;\n  line-height: 1;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease,\n    border-color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger-label {\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-kbd {\n  display: inline-flex;\n  align-items: center;\n  padding: 1px 4px;\n  border: 1px solid var(--ce-border);\n  border-radius: 4px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  line-height: 1.2;\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-qo-backdrop {\n  position: fixed;\n  inset: 0;\n  z-index: 1200;\n  display: flex;\n  align-items: flex-start;\n  justify-content: center;\n  padding: 64px 16px 24px;\n  background: color-mix(in srgb, var(--ce-fg) 22%, transparent);\n  backdrop-filter: blur(2px);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-dialog {\n  width: min(620px, 100%);\n  max-height: min(520px, calc(100vh - 96px));\n  display: flex;\n  flex-direction: column;\n  border: 1px solid var(--ce-border);\n  border-radius: 10px;\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  box-shadow: 0 18px 48px color-mix(in srgb, var(--ce-fg) 20%, transparent);\n  overflow: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-input-wrap {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 10px 12px;\n  border-bottom: 1px solid var(--ce-border);\n  background: var(--ce-bg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-input-icon {\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-input {\n  flex: 1 1 auto;\n  min-width: 0;\n  border: none;\n  outline: none;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 13px;\n  line-height: 1.4;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-input::placeholder {\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-list {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  padding: 6px;\n  scrollbar-width: thin;\n  scrollbar-color: color-mix(in srgb, var(--ce-muted-fg) 42%, transparent) transparent;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-list::-webkit-scrollbar {\n  width: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-list::-webkit-scrollbar-thumb {\n  background: color-mix(in srgb, var(--ce-muted-fg) 40%, transparent);\n  border-radius: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 6px 8px;\n  border: none;\n  border-radius: 6px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12.5px;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item[data-selected='true'] {\n  background: var(--ce-active);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-icon {\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-main {\n  display: flex;\n  align-items: baseline;\n  gap: 8px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-name {\n  font-weight: 550;\n  color: var(--ce-fg);\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-dir {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-hit {\n  background: color-mix(in srgb, var(--ce-primary) 22%, transparent);\n  color: var(--ce-primary);\n  border-radius: 2px;\n  padding: 0 1px;\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-item-badges {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-pin-icon {\n  color: var(--ce-primary);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-git-badge {\n  font-family: var(--ce-font-mono);\n  font-size: 10.5px;\n  font-weight: 600;\n  color: var(--ce-warning);\n  padding: 0 4px;\n  border-radius: 4px;\n  background: color-mix(in srgb, var(--ce-warning) 14%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-empty,\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-status {\n  padding: 20px 14px;\n  text-align: center;\n  font-size: 12px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-status--error {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-footer {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 7px 12px;\n  border-top: 1px solid var(--ce-border);\n  background: var(--ce-bg);\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-footer-hints {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  white-space: nowrap;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-qo-trigger {\n    transition: none;\n  }\n}\n\n/* \u2500\u2500 P1: Collapsible Outline Panel, AI-Modified Badges & Quote-to-Chat Button \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-quote {\n  color: var(--ce-primary);\n  border-color: color-mix(in srgb, var(--ce-primary) 35%, var(--ce-border));\n  background: color-mix(in srgb, var(--ce-primary) 8%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-btn-quote:hover {\n  background: color-mix(in srgb, var(--ce-primary) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ai-badge {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  height: 15px;\n  padding: 0 4px;\n  border-radius: 4px;\n  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);\n  color: var(--ce-primary);\n  font-family: var(--ce-font-mono);\n  font-size: 9.5px;\n  font-weight: 700;\n  letter-spacing: 0.02em;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ai-group {\n  margin-bottom: 8px;\n  padding-bottom: 6px;\n  border-bottom: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-section-header--compact {\n  padding: 2px 6px 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-section {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  border-top: 1px solid var(--ce-border);\n  background: var(--ce-bg);\n  flex-shrink: 0;\n  max-height: 75%;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer {\n  position: absolute;\n  top: -3px;\n  left: 0;\n  right: 0;\n  height: 7px;\n  cursor: row-resize;\n  z-index: 4;\n  touch-action: none;\n  outline: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer::after {\n  content: '';\n  position: absolute;\n  left: 0;\n  right: 0;\n  top: 2px;\n  height: 2px;\n  background: transparent;\n  transition: background 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer:hover::after,\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer:focus-visible::after,\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-resizer[data-resizing='true']::after {\n  background: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 4px;\n  width: 100%;\n  height: 28px;\n  padding: 0 6px 0 4px;\n  background: transparent;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-row:hover {\n  background: color-mix(in srgb, var(--ce-hover) 55%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-toggle {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  flex: 1 1 auto;\n  min-width: 0;\n  height: 100%;\n  padding: 0 4px;\n  border: none;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 11px;\n  font-weight: 600;\n  letter-spacing: 0.03em;\n  cursor: pointer;\n  text-align: left;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-header-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-count {\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  padding: 1px 6px;\n  margin-right: 2px;\n  border-radius: 999px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  line-height: 1.4;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-action-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 20px;\n  height: 20px;\n  padding: 0;\n  border: 1px solid transparent;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease,\n    border-color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-action-btn:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-action-btn[data-active='true'] {\n  background: color-mix(in srgb, var(--ce-primary) 14%, transparent);\n  border-color: color-mix(in srgb, var(--ce-primary) 26%, transparent);\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-body {\n  display: flex;\n  flex-direction: column;\n  min-height: 80px;\n  overflow: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-wrap {\n  padding: 4px 8px 6px;\n  border-bottom: 1px solid var(--ce-border);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-shell {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  height: 25px;\n  padding: 0 6px;\n  border: 1px solid var(--ce-border);\n  border-radius: 6px;\n  background: var(--ce-card);\n  transition: border-color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-shell:focus-within {\n  border-color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-icon {\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n  opacity: 0.78;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter {\n  flex: 1 1 auto;\n  min-width: 0;\n  height: 100%;\n  padding: 0;\n  border: none;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 11px;\n  outline: none;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter::placeholder {\n  color: color-mix(in srgb, var(--ce-muted-fg) 80%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-clear {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 16px;\n  height: 16px;\n  padding: 0;\n  border: none;\n  border-radius: 3px;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  cursor: pointer;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-filter-clear:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-structure-switch {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n  width: 24px;\n  height: 14px;\n  padding: 1px;\n  border: 1px solid var(--ce-border);\n  border-radius: 999px;\n  background: var(--ce-muted);\n  cursor: pointer;\n  flex-shrink: 0;\n  transition:\n    background-color 140ms ease,\n    border-color 140ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-structure-switch[data-checked='true'] {\n  background: color-mix(in srgb, var(--ce-primary) 26%, var(--ce-muted));\n  border-color: color-mix(in srgb, var(--ce-primary) 55%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-structure-thumb {\n  width: 10px;\n  height: 10px;\n  border-radius: 999px;\n  background: var(--ce-muted-fg);\n  transform: translateX(0);\n  transition:\n    transform 140ms ease,\n    background-color 140ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-structure-switch[data-checked='true']\n  .ce-outline-structure-thumb {\n  transform: translateX(10px);\n  background: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-list {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  padding: 4px 4px 6px;\n  scrollbar-width: thin;\n  scrollbar-color: color-mix(in srgb, var(--ce-muted-fg) 42%, transparent) transparent;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-list::-webkit-scrollbar {\n  width: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-list::-webkit-scrollbar-thumb {\n  background: color-mix(in srgb, var(--ce-muted-fg) 40%, transparent);\n  border-radius: 3px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-item {\n  position: relative;\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  width: 100%;\n  height: 24px;\n  padding-right: 8px;\n  border: none;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 11.5px;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-depth='0'][data-structural='true'] {\n  height: 26px;\n  background: color-mix(in srgb, var(--ce-muted) 52%, transparent);\n  margin-bottom: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-depth='1'][data-structural='true'] {\n  margin-top: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-item:hover {\n  background: var(--ce-hover);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-guide {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n  width: 1px;\n  background: color-mix(in srgb, var(--ce-border) 88%, transparent);\n  pointer-events: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-chevron {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 14px;\n  height: 16px;\n  border-radius: 3px;\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n  transition:\n    background-color 100ms ease,\n    color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-chevron:hover {\n  background: color-mix(in srgb, var(--ce-muted-fg) 16%, transparent);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-chevron-spacer {\n  display: inline-block;\n  width: 14px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 17px;\n  height: 16px;\n  border-radius: 4px;\n  font-family: var(--ce-font-mono);\n  font-size: 9.5px;\n  font-weight: 700;\n  line-height: 1;\n  flex-shrink: 0;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--fn {\n  color: var(--ce-primary);\n  background: color-mix(in srgb, var(--ce-primary) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--method {\n  color: color-mix(in srgb, #5b5fc7 82%, var(--ce-fg));\n  background: color-mix(in srgb, #5b5fc7 14%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--cls {\n  color: var(--ce-warning);\n  background: color-mix(in srgb, var(--ce-warning) 16%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--iface {\n  color: var(--ce-success);\n  background: color-mix(in srgb, var(--ce-success) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--var {\n  color: var(--ce-info);\n  background: color-mix(in srgb, var(--ce-info) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--prop {\n  color: color-mix(in srgb, var(--ce-warning) 85%, var(--ce-fg));\n  background: color-mix(in srgb, var(--ce-warning) 15%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-kind--heading {\n  color: var(--ce-primary);\n  background: color-mix(in srgb, var(--ce-primary) 12%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-name {\n  flex: 1 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-family: var(--ce-font-mono);\n  font-size: 11.5px;\n  font-weight: 450;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-depth='0'][data-structural='true']\n  .ce-outline-name {\n  font-size: 12px;\n  font-weight: 600;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-depth='1'][data-structural='true']\n  .ce-outline-name {\n  font-weight: 550;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-structural='false']\n  .ce-outline-name {\n  font-weight: 400;\n  color: color-mix(in srgb, var(--ce-fg) 80%, var(--ce-muted-fg));\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-unknown='true']\n  .ce-outline-name {\n  font-style: italic;\n  color: var(--ce-muted-fg);\n  opacity: 0.78;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-line {\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  font-variant-numeric: tabular-nums;\n  color: color-mix(in srgb, var(--ce-muted-fg) 72%, transparent);\n  flex-shrink: 0;\n  transition: color 100ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-item:hover .ce-outline-line,\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-active='true']\n  .ce-outline-line {\n  color: var(--ce-fg);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-item[data-active='true'] {\n  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-item[data-active='true']::before {\n  content: '';\n  position: absolute;\n  left: 0;\n  top: 2px;\n  bottom: 2px;\n  width: 2px;\n  border-radius: 2px;\n  background: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-outline-item[data-active='true']\n  .ce-outline-name {\n  color: var(--ce-fg);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-empty {\n  padding: 10px 10px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n/* \u2500\u2500 Editor Extensions Sidebar \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-sidebar {\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 0;\n  min-width: 0;\n  background: var(--ce-sidebar);\n  color: var(--ce-fg);\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 10px 6px;\n  border-bottom: 1px solid var(--ce-border);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-title-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-title {\n  font-size: 11px;\n  font-weight: 600;\n  letter-spacing: 0.04em;\n  color: var(--ce-muted-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-count {\n  font-size: 10px;\n  font-weight: 550;\n  font-variant-numeric: tabular-nums;\n  padding: 1px 6px;\n  border-radius: 999px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-controls {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 8px 10px;\n  border-bottom: 1px solid var(--ce-border);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-bar {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 3px;\n  padding: 2px;\n  border-radius: var(--ce-radius);\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn {\n  border: none;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  border-radius: calc(var(--ce-radius) - 2px);\n  padding: 4px 6px;\n  font-size: 11px;\n  font-weight: 500;\n  cursor: pointer;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn:hover:not(:disabled) {\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn[data-active='true'] {\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn:disabled {\n  opacity: 0.45;\n  cursor: not-allowed;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-search-wrap {\n  position: relative;\n  display: flex;\n  align-items: center;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-search-input {\n  width: 100%;\n  min-width: 0;\n  padding-right: 24px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-search-clear {\n  position: absolute;\n  right: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-tabs {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-tab {\n  border: 1px solid var(--ce-border);\n  background: transparent;\n  color: var(--ce-muted-fg);\n  border-radius: 999px;\n  padding: 2px 8px;\n  font-size: 11px;\n  line-height: 1.4;\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-tab:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-tab[data-active='true'] {\n  background: var(--ce-active);\n  border-color: color-mix(in srgb, var(--ce-primary) 40%, var(--ce-border));\n  color: var(--ce-fg);\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-list {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  padding: 8px 10px 14px;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-empty {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  padding: 24px 12px;\n  text-align: center;\n  color: var(--ce-muted-fg);\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 9px 10px;\n  border-radius: var(--ce-radius);\n  border: 1px solid var(--ce-border);\n  background: var(--ce-card);\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card[data-enabled='false'] {\n  opacity: 0.78;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-top {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 8px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-heading {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-name {\n  font-size: 12px;\n  font-weight: 600;\n  color: var(--ce-fg);\n  line-height: 1.3;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-badges {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge {\n  font-size: 10px;\n  line-height: 1.35;\n  padding: 1px 5px;\n  border-radius: 4px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge--rec {\n  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge--override {\n  background: color-mix(in srgb, var(--ce-warning) 18%, transparent);\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-desc {\n  font-size: 11px;\n  line-height: 1.42;\n  color: var(--ce-muted-fg);\n  word-break: break-word;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card-footer {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-footer-meta {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-footer-actions {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  justify-content: flex-end;\n  gap: 4px;\n  margin-left: auto;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-lang-tag {\n  font-size: 10px;\n  line-height: 1.35;\n  padding: 1px 5px;\n  border-radius: 4px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  font-weight: 500;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  min-width: 0;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status-dot {\n  width: 7px;\n  height: 7px;\n  border-radius: 999px;\n  flex-shrink: 0;\n  background: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='ok'] .ce-ext-status-dot {\n  background: var(--ce-success);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='warn'] .ce-ext-status-dot {\n  background: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='err'] .ce-ext-status-dot {\n  background: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status-text {\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-version {\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-restart-btn {\n  height: 22px;\n  padding: 0 7px;\n  font-size: 10px;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n  width: 30px;\n  height: 17px;\n  padding: 2px;\n  border-radius: 999px;\n  border: 1px solid var(--ce-border);\n  background: var(--ce-muted);\n  cursor: pointer;\n  flex-shrink: 0;\n  transition:\n    background-color 140ms ease,\n    border-color 140ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch[data-checked='true'] {\n  background: var(--ce-primary);\n  border-color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch:disabled {\n  opacity: 0.5;\n  cursor: default;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-switch-thumb {\n  width: 11px;\n  height: 11px;\n  border-radius: 999px;\n  background: var(--ce-card);\n  transform: translateX(0);\n  transition: transform 140ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-ext-switch[data-checked='true']\n  .ce-ext-switch-thumb {\n  background: var(--ce-primary-fg);\n  transform: translateX(13px);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-override-bar {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  gap: 3px;\n  padding: 2px;\n  border-radius: var(--ce-radius);\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-override-btn {\n  border: none;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  border-radius: calc(var(--ce-radius) - 2px);\n  padding: 3px 4px;\n  font-size: 10px;\n  font-weight: 500;\n  cursor: pointer;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-override-btn[data-active='true'] {\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-install-hint {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 4px 6px 4px 8px;\n  border-radius: calc(var(--ce-radius) - 1px);\n  border: 1px solid var(--ce-border);\n  background: var(--ce-muted);\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-install-cmd {\n  font-family: var(--ce-font-mono);\n  font-size: 10.5px;\n  line-height: 1.35;\n  color: var(--ce-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  flex: 1 1 auto;\n  min-width: 0;\n  user-select: all;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-copy-btn {\n  height: 20px;\n  padding: 0 6px;\n  font-size: 10px;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-copy-btn[data-copied='true'] {\n  color: var(--ce-success);\n  border-color: color-mix(in srgb, var(--ce-success) 45%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-error-note {\n  font-size: 10px;\n  line-height: 1.35;\n  color: var(--ce-destructive);\n  background: color-mix(in srgb, var(--ce-destructive) 10%, transparent);\n  padding: 4px 6px;\n  border-radius: 4px;\n  word-break: break-word;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-scope-btn,\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-tab,\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-switch,\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-switch-thumb {\n    transition: none;\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-settings {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding-top: 8px;\n  margin-top: 2px;\n  border-top: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-label {\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-desc {\n  font-size: 10px;\n  line-height: 1.35;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-enum-group {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 3px;\n  padding: 2px;\n  border-radius: var(--ce-radius);\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-enum-btn {\n  flex: 1 1 auto;\n  border: none;\n  background: transparent;\n  color: var(--ce-muted-fg);\n  border-radius: calc(var(--ce-radius) - 2px);\n  padding: 3px 6px;\n  font-size: 10px;\n  font-weight: 500;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-enum-btn[data-active='true'] {\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-input-row {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-setting-input {\n  flex: 1 1 auto;\n  min-width: 0;\n  height: 24px;\n  font-size: 11px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-card[data-installing='true'] {\n  border-color: color-mix(in srgb, var(--ce-primary) 42%, var(--ce-border));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-status[data-tone='installing'] {\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-ext-status[data-tone='installing']\n  .ce-ext-status-dot {\n  background: transparent;\n  border: 1.5px solid color-mix(in srgb, var(--ce-primary) 28%, transparent);\n  border-top-color: var(--ce-primary);\n  animation: ce-ext-spin 0.8s linear infinite;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-spinner {\n  display: inline-block;\n  width: 10px;\n  height: 10px;\n  border-radius: 999px;\n  border: 1.5px solid color-mix(in srgb, var(--ce-primary) 28%, transparent);\n  border-top-color: var(--ce-primary);\n  animation: ce-ext-spin 0.8s linear infinite;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  padding-top: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-meta {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  font-size: 10px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-elapsed {\n  font-family: var(--ce-font-mono);\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-track {\n  position: relative;\n  height: 3px;\n  border-radius: 999px;\n  background: color-mix(in srgb, var(--ce-primary) 16%, var(--ce-muted));\n  overflow: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-bar {\n  position: absolute;\n  inset: 0 auto 0 0;\n  width: 38%;\n  border-radius: 999px;\n  background: var(--ce-primary);\n  animation: ce-ext-indeterminate 1.3s ease-in-out infinite;\n}\n\n@keyframes ce-ext-spin {\n  to {\n    transform: rotate(360deg);\n  }\n}\n\n@keyframes ce-ext-indeterminate {\n  0% {\n    transform: translateX(-110%);\n  }\n  100% {\n    transform: translateX(320%);\n  }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide']\n    .ce-ext-status[data-tone='installing']\n    .ce-ext-status-dot,\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-spinner,\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-bar {\n    animation: none;\n  }\n  [data-plugin-id='community.code-explorer-ide'] .ce-ext-progress-bar {\n    width: 100%;\n    opacity: 0.65;\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-outline-item[data-active='true'],\n[data-plugin-id='community.code-explorer-ide'] .ce-search-match[data-active='true'] {\n  background: color-mix(in srgb, var(--ce-primary) 16%, transparent);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-kind {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  min-width: 34px;\n  height: 18px;\n  padding: 0 5px;\n  border-radius: 4px;\n  background: var(--ce-muted);\n  border: 1px solid var(--ce-border);\n  color: var(--ce-muted-fg);\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  font-weight: 600;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-kind[data-kind='function'],\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-kind[data-kind='method'] {\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-qo-sym-line {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  font-variant-numeric: tabular-nums;\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n/* \u2500\u2500 Media Preview & SVG Preview/Source Toggle \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-segmented-toggle {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 2px;\n  border-radius: var(--ce-radius);\n  border: 1px solid var(--ce-border);\n  background: var(--ce-muted);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 20px;\n  padding: 0 8px;\n  border: none;\n  border-radius: calc(var(--ce-radius) - 2px);\n  background: transparent;\n  color: var(--ce-muted-fg);\n  font-size: 11px;\n  font-weight: 500;\n  white-space: nowrap;\n  flex-shrink: 0;\n  cursor: pointer;\n  transition:\n    background-color 0.12s ease,\n    color 0.12s ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn:hover {\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn:focus-visible {\n  outline: 2px solid var(--ce-primary);\n  outline-offset: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn[data-active='true'] {\n  background: var(--ce-primary);\n  color: var(--ce-primary-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-preview-shell {\n  flex: 1 1 auto;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-preview-host {\n  flex: 1 1 auto;\n  min-height: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-state-wrap {\n  flex: 1 1 auto;\n  min-height: 0;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 24px;\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-state-card {\n  width: 100%;\n  max-width: 440px;\n  padding: 20px 22px;\n  border-radius: 12px;\n  border: 1px solid var(--ce-border);\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  text-align: center;\n  gap: 10px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-state-icon {\n  color: var(--ce-warning);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-state-title {\n  margin: 0;\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-state-desc {\n  margin: 0;\n  font-size: 12px;\n  line-height: 1.5;\n  color: var(--ce-muted-fg);\n  overflow-wrap: anywhere;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-media-state-actions {\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: center;\n  gap: 8px;\n  margin-top: 4px;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-segmented-btn {\n    transition: none;\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-wrap {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-menu {\n  position: absolute;\n  top: calc(100% + 4px);\n  right: 0;\n  z-index: 40;\n  min-width: 210px;\n  padding: 4px;\n  border: 1px solid var(--ce-border);\n  border-radius: 6px;\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  box-shadow: 0 8px 24px var(--ui-shadow, color-mix(in srgb, var(--ce-fg) 18%, transparent));\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  width: 100%;\n  padding: 6px 8px;\n  border: none;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item:hover {\n  background: var(--ce-hover);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item[data-active='true'] {\n  background: var(--ce-active);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-item-left {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-check {\n  width: 12px;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-badge {\n  font-size: 10px;\n  padding: 1px 5px;\n  border-radius: 4px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-open-with-sep {\n  height: 1px;\n  margin: 3px 4px;\n  background: var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-custom-viewer-shell {\n  flex: 1 1 auto;\n  min-height: 0;\n  width: 100%;\n  height: 100%;\n  display: flex;\n  flex-direction: column;\n  overflow: auto;\n}\n\n/* \u2500\u2500 Multi-select, Drag & Drop, and File Compare Modal \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-selection-pill {\n  display: inline-flex;\n  align-items: center;\n  margin-left: 6px;\n  padding: 1px 6px;\n  border: 1px solid color-mix(in srgb, var(--ce-primary) 35%, transparent);\n  border-radius: 999px;\n  background: color-mix(in srgb, var(--ce-primary) 12%, transparent);\n  color: var(--ce-primary);\n  font-size: 10px;\n  font-weight: 600;\n  letter-spacing: 0;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-selection-pill:hover {\n  background: color-mix(in srgb, var(--ce-primary) 20%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-selected='true'] {\n  background: color-mix(in srgb, var(--ce-primary) 14%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree-row[data-drop-target='true'] {\n  background: color-mix(in srgb, var(--ce-primary) 18%, transparent);\n  outline: 1.5px dashed var(--ce-primary);\n  outline-offset: -1.5px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tree[data-drop-target='true'] {\n  outline: 1.5px dashed var(--ce-primary);\n  outline-offset: -2px;\n  border-radius: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-dialog {\n  display: flex;\n  flex-direction: column;\n  width: min(1240px, calc(100vw - 40px));\n  height: min(84vh, 820px);\n  border: 1px solid var(--ce-border);\n  border-radius: 10px;\n  background: var(--ce-card);\n  color: var(--ce-fg);\n  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.28);\n  overflow: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  padding: 10px 14px;\n  border-bottom: 1px solid var(--ce-border);\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-title-group {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n  font-size: 12px;\n  font-weight: 550;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-path {\n  font-family: var(--ce-font-mono);\n  font-size: 11.5px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  max-width: 340px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-arrow {\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-stats {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  margin-left: 4px;\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  font-weight: 600;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-stat-add {\n  color: var(--ce-success, #16a34a);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-stat-del {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-actions {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-body {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow: auto;\n  padding: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-compare-fallback {\n  margin: 0;\n  font-family: var(--ce-font-mono);\n  font-size: 12px;\n  line-height: 1.5;\n  white-space: pre-wrap;\n}\n\n/* Custom LSP Modal, Logs Viewer & Status Bar Language Mode Picker */\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-header-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-add-btn {\n  padding: 2px 8px;\n  font-size: 11px;\n  line-height: 1.4;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-ext-badge--custom {\n  background: color-mix(in srgb, var(--ui-primary, #2563eb) 14%, transparent);\n  color: var(--ui-primary, #2563eb);\n  border-color: color-mix(in srgb, var(--ui-primary, #2563eb) 32%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'].ce-modal-backdrop {\n  position: fixed;\n  inset: 0;\n  z-index: 1200;\n  background: rgba(0, 0, 0, 0.52);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 16px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-dialog {\n  width: min(640px, 100%);\n  max-height: min(86vh, 760px);\n  display: flex;\n  flex-direction: column;\n  background: var(--ui-card, var(--ui-background, #ffffff));\n  color: var(--ui-foreground, #111827);\n  border: 1px solid var(--ui-border, #e5e7eb);\n  border-radius: 10px;\n  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);\n  overflow: hidden;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-dialog--logs {\n  width: min(720px, 100%);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  padding: 12px 16px;\n  border-bottom: 1px solid var(--ui-border, #e5e7eb);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-title-group {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-title {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 600;\n  line-height: 1.4;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-toolbar {\n  display: grid;\n  grid-template-columns: auto minmax(0, 1fr);\n  align-items: center;\n  gap: 10px;\n  padding: 10px 16px;\n  border-bottom: 1px solid var(--ui-border, #e5e7eb);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-body {\n  padding: 14px 16px;\n  overflow-y: auto;\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n  min-height: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-grid {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 10px 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-field .ce-input {\n  width: 100%;\n  min-width: 0;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-span-full {\n  grid-column: 1 / -1;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-label {\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--ui-muted-foreground, #6b7280);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-switch-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  padding-top: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-json-area {\n  width: 100%;\n  min-height: 220px;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n  font-size: 12px;\n  line-height: 1.5;\n  resize: vertical;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-notice {\n  font-size: 12px;\n  line-height: 1.5;\n  padding: 8px 10px;\n  border-radius: 6px;\n  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);\n  color: var(--ui-foreground, #111827);\n  border: 1px solid color-mix(in srgb, var(--ui-primary, #2563eb) 28%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-result {\n  padding: 10px 12px;\n  border-radius: 6px;\n  border: 1px solid var(--ui-border, #e5e7eb);\n  background: var(--ui-muted, rgba(128, 128, 128, 0.08));\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-result[data-ok='true'] {\n  border-color: color-mix(in srgb, #16a34a 45%, var(--ui-border, #e5e7eb));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-result[data-ok='false'] {\n  border-color: color-mix(in srgb, #dc2626 45%, var(--ui-border, #e5e7eb));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-caps {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-test-stderr {\n  margin: 0;\n  max-height: 120px;\n  overflow: auto;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n  font-size: 11px;\n  line-height: 1.45;\n  white-space: pre-wrap;\n  word-break: break-word;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-footer {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 10px 16px;\n  border-top: 1px solid var(--ui-border, #e5e7eb);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-modal-footer-right {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  margin-left: auto;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-combobox {\n  position: relative;\n  min-width: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-input {\n  width: 100%;\n  min-width: 0;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-listbox {\n  position: absolute;\n  top: calc(100% + 4px);\n  left: 0;\n  right: 0;\n  max-height: 240px;\n  overflow-y: auto;\n  z-index: 20;\n  background: var(--ui-card, var(--ui-background, #ffffff));\n  border: 1px solid var(--ui-border, #e5e7eb);\n  border-radius: 6px;\n  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.2);\n  padding: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-option {\n  width: 100%;\n  display: flex;\n  flex-direction: column;\n  align-items: flex-start;\n  gap: 2px;\n  padding: 6px 8px;\n  border: 0;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ui-foreground, #111827);\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-option[data-active='true'],\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-option:hover {\n  background: var(--ui-accent, rgba(128, 128, 128, 0.14));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-option-name {\n  font-size: 12px;\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-option-meta {\n  font-size: 11px;\n  color: var(--ui-muted-foreground, #6b7280);\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-preset-empty {\n  padding: 8px;\n  font-size: 12px;\n  color: var(--ui-muted-foreground, #6b7280);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-logs-list {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  max-height: 400px;\n  overflow-y: auto;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n  font-size: 11px;\n  line-height: 1.5;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-row {\n  display: grid;\n  grid-template-columns: auto auto minmax(0, 1fr);\n  gap: 8px;\n  padding: 4px 6px;\n  border-radius: 4px;\n  background: var(--ui-muted, rgba(128, 128, 128, 0.06));\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-time {\n  color: var(--ui-muted-foreground, #6b7280);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-source {\n  color: var(--ui-primary, #2563eb);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-log-msg {\n  white-space: pre-wrap;\n  word-break: break-word;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-tabular-nums {\n  font-variant-numeric: tabular-nums;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-trigger {\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n  text-transform: lowercase;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-dot {\n  width: 5px;\n  height: 5px;\n  border-radius: 50%;\n  background: var(--ui-primary, #2563eb);\n  display: inline-block;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-popover {\n  position: absolute;\n  bottom: calc(100% + 6px);\n  right: 0;\n  width: 220px;\n  background: var(--ui-card, var(--ui-background, #ffffff));\n  color: var(--ui-foreground, #111827);\n  border: 1px solid var(--ui-border, #e5e7eb);\n  border-radius: 8px;\n  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24);\n  padding: 6px;\n  z-index: 60;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-search {\n  width: 100%;\n  min-width: 0;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-auto {\n  width: 100%;\n  padding: 5px 8px;\n  border: 1px dashed var(--ui-border, #e5e7eb);\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ui-primary, #2563eb);\n  font-size: 11px;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-list {\n  max-height: 220px;\n  overflow-y: auto;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option {\n  width: 100%;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 4px 8px;\n  border: 0;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ui-foreground, #111827);\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n  font-size: 11px;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option[data-active='true'],\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option:hover {\n  background: var(--ui-accent, rgba(128, 128, 128, 0.14));\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-preset-option,\n  [data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-option {\n    transition: none;\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-footer {\n  margin-top: 4px;\n  padding-top: 6px;\n  border-top: 1px solid var(--ui-border, #e5e7eb);\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-assoc {\n  width: 100%;\n  padding: 5px 8px;\n  border: 1px solid var(--ui-border, #e5e7eb);\n  border-radius: 4px;\n  background: var(--ui-muted-bg, rgba(128, 128, 128, 0.08));\n  color: var(--ui-foreground, #111827);\n  font-size: 11px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-assoc:hover:not(:disabled) {\n  border-color: var(--ui-primary, #2563eb);\n  color: var(--ui-primary, #2563eb);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lang-picker-assoc:disabled {\n  opacity: 0.6;\n  cursor: not-allowed;\n}\n\n.ce-vim-toggle {\n  padding: 0 6px;\n  border-radius: 999px;\n  border: 1px solid transparent;\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 18px;\n  opacity: 0.72;\n  transition:\n    opacity 120ms ease,\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n}\n\n.ce-vim-toggle:hover {\n  opacity: 1;\n  background: var(--ce-surface-hover, rgba(128, 128, 128, 0.12));\n}\n\n.ce-vim-toggle[data-active='true'] {\n  opacity: 1;\n  color: var(--ce-accent, var(--primary, #2e6b3f));\n  border-color: var(--ce-accent, var(--primary, #2e6b3f));\n  background: color-mix(in srgb, var(--ce-accent, var(--primary, #2e6b3f)) 12%, transparent);\n}\n\n.ce-vim-banner {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 10px;\n  margin-bottom: 8px;\n  border-radius: 8px;\n  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.25));\n  background: var(--ce-surface-muted, rgba(128, 128, 128, 0.08));\n  font-size: 12px;\n  line-height: 1.4;\n}\n\n.ce-vim-banner-btn {\n  flex-shrink: 0;\n  white-space: nowrap;\n  font-size: 11px;\n  padding: 2px 8px;\n}\n\n.ce-vim-help-btn {\n  width: 18px;\n  height: 18px;\n  padding: 0;\n  border-radius: 999px;\n  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.3));\n  font-size: 11px;\n  font-weight: 700;\n  justify-content: center;\n  opacity: 0.8;\n}\n\n.ce-vim-help-btn:hover {\n  opacity: 1;\n  color: var(--ce-accent, var(--primary, #2e6b3f));\n  border-color: var(--ce-accent, var(--primary, #2e6b3f));\n}\n\n.ce-vim-sheet-backdrop {\n  position: fixed;\n  inset: 0;\n  z-index: 60;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  background: rgba(0, 0, 0, 0.42);\n  backdrop-filter: blur(2px);\n  padding: 20px;\n}\n\n.ce-vim-sheet-modal {\n  width: min(720px, 94vw);\n  max-height: min(78vh, 680px);\n  display: flex;\n  flex-direction: column;\n  border-radius: 12px;\n  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.28));\n  background: var(--ce-surface, var(--background, #ffffff));\n  color: var(--ce-text, var(--foreground, #111827));\n  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);\n  overflow: hidden;\n}\n\n.ce-vim-sheet-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  padding: 12px 16px;\n  border-bottom: 1px solid var(--ce-border, rgba(128, 128, 128, 0.2));\n}\n\n.ce-vim-sheet-title-wrap {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.ce-vim-sheet-title {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 600;\n}\n\n.ce-vim-sheet-badge {\n  font-size: 11px;\n  padding: 2px 8px;\n  border-radius: 999px;\n  background: color-mix(in srgb, var(--ce-accent, var(--primary, #2e6b3f)) 12%, transparent);\n  color: var(--ce-accent, var(--primary, #2e6b3f));\n  font-weight: 500;\n}\n\n.ce-vim-sheet-header-actions {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.ce-vim-sheet-manage-btn {\n  font-size: 11px;\n  padding: 3px 8px;\n}\n\n.ce-vim-sheet-toolbar {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  padding: 10px 16px 6px;\n}\n\n.ce-vim-sheet-search-wrap {\n  position: relative;\n  flex: 1;\n}\n\n.ce-vim-sheet-search-icon {\n  position: absolute;\n  left: 10px;\n  top: 50%;\n  transform: translateY(-50%);\n  opacity: 0.55;\n  pointer-events: none;\n}\n\n.ce-vim-sheet-search {\n  width: 100%;\n  padding-left: 30px !important;\n  font-size: 12px;\n}\n\n.ce-vim-sheet-toggle-disabled {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  font-size: 12px;\n  opacity: 0.85;\n  cursor: pointer;\n  white-space: nowrap;\n}\n\n.ce-vim-sheet-tabs {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  padding: 6px 16px 10px;\n  border-bottom: 1px solid var(--ce-border, rgba(128, 128, 128, 0.16));\n}\n\n.ce-vim-sheet-body {\n  overflow-y: auto;\n  padding: 12px 16px 16px;\n  display: flex;\n  flex-direction: column;\n  gap: 16px;\n}\n\n.ce-vim-sheet-section-title {\n  margin: 0 0 8px;\n  font-size: 12px;\n  font-weight: 600;\n  opacity: 0.72;\n  letter-spacing: 0.02em;\n}\n\n.ce-vim-sheet-list {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n\n.ce-vim-sheet-row {\n  display: grid;\n  grid-template-columns: minmax(150px, 190px) 1fr;\n  gap: 12px;\n  align-items: start;\n  padding: 8px 10px;\n  border-radius: 8px;\n  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.16));\n  background: var(--ce-surface-muted, rgba(128, 128, 128, 0.04));\n}\n\n.ce-vim-sheet-row[data-disabled='true'] {\n  opacity: 0.52;\n}\n\n.ce-vim-sheet-keys {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n}\n\n.ce-vim-kbd {\n  display: inline-block;\n  padding: 2px 6px;\n  border-radius: 5px;\n  border: 1px solid var(--ce-border, rgba(128, 128, 128, 0.35));\n  background: var(--ce-surface, var(--background, #ffffff));\n  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 1.3;\n}\n\n.ce-vim-sheet-info {\n  min-width: 0;\n}\n\n.ce-vim-sheet-row-top {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px;\n  margin-bottom: 2px;\n}\n\n.ce-vim-sheet-row-title {\n  font-size: 12.5px;\n  font-weight: 600;\n}\n\n.ce-vim-sheet-mode {\n  font-size: 10px;\n  font-weight: 600;\n  padding: 1px 5px;\n  border-radius: 4px;\n  background: rgba(128, 128, 128, 0.14);\n}\n\n.ce-vim-sheet-ext-tag {\n  font-size: 10.5px;\n  opacity: 0.65;\n}\n\n.ce-vim-sheet-row-desc {\n  margin: 0;\n  font-size: 11.5px;\n  line-height: 1.45;\n  opacity: 0.78;\n}\n\n.ce-vim-sheet-empty {\n  text-align: center;\n  padding: 32px 16px;\n  font-size: 12.5px;\n  opacity: 0.65;\n}\n\n/* === LSP Indexing & Progress Indicator === */\n@keyframes ce-lsp-spin {\n  to {\n    transform: rotate(360deg);\n  }\n}\n\n@keyframes ce-lsp-topbar-slide {\n  0% {\n    transform: translateX(-100%);\n  }\n  100% {\n    transform: translateX(350%);\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-topbar {\n  position: absolute;\n  top: 0;\n  left: 0;\n  right: 0;\n  height: 2px;\n  z-index: 6;\n  overflow: hidden;\n  pointer-events: none;\n  background: color-mix(in srgb, var(--ce-accent) 12%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-topbar-track {\n  width: 30%;\n  height: 100%;\n  border-radius: 2px;\n  background: var(--ce-accent);\n  opacity: 0.78;\n  animation: ce-lsp-topbar-slide 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 1px 7px;\n  border-radius: 999px;\n  font-size: 11px;\n  line-height: 1.4;\n  white-space: nowrap;\n  max-width: 220px;\n  transition:\n    opacity 180ms ease,\n    background-color 180ms ease,\n    color 180ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress--active {\n  color: var(--ce-accent);\n  background: color-mix(in srgb, var(--ce-accent) 10%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress--ready {\n  color: var(--ce-success, #16a34a);\n  background: color-mix(in srgb, var(--ce-success, #16a34a) 10%, transparent);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-spinner {\n  flex-shrink: 0;\n  animation: ce-lsp-spin 0.9s linear infinite;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-check {\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress-label {\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress-pct {\n  font-variant-numeric: tabular-nums;\n  opacity: 0.85;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-lsp-progress-extra {\n  font-size: 10px;\n  font-weight: 600;\n  padding: 0 4px;\n  border-radius: 999px;\n  background: color-mix(in srgb, var(--ce-accent) 16%, transparent);\n}\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.code-explorer-ide'] .ce-lsp-spinner,\n  [data-plugin-id='community.code-explorer-ide'] .ce-lsp-topbar-track {\n    animation: none;\n  }\n}\n\n/* \u2500\u2500 VS Code-style Timeline Panel \u2500\u2500 */\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-section {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  flex-shrink: 0;\n  border-top: 1px solid var(--ce-border);\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer {\n  position: absolute;\n  top: -3px;\n  left: 0;\n  right: 0;\n  height: 6px;\n  cursor: row-resize;\n  z-index: 4;\n  outline: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer::after {\n  content: '';\n  position: absolute;\n  top: 2px;\n  left: 0;\n  right: 0;\n  height: 2px;\n  background: transparent;\n  transition: background 120ms ease;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer:hover::after,\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer:focus-visible::after,\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-resizer[data-resizing='true']::after {\n  background: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 4px;\n  height: 28px;\n  padding: 0 8px 0 6px;\n  user-select: none;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-row:hover {\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-toggle {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  min-width: 0;\n  flex: 1 1 auto;\n  height: 100%;\n  border: 0;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 11px;\n  font-weight: 600;\n  letter-spacing: 0.02em;\n  cursor: pointer;\n  padding: 0;\n  text-align: left;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-title {\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-scope-tag {\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-weight: 400;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-header-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-action-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 20px;\n  height: 20px;\n  border: 0;\n  border-radius: var(--ce-radius);\n  background: transparent;\n  color: var(--ce-muted-fg);\n  cursor: pointer;\n  padding: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-action-btn:hover {\n  background: var(--ce-border);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-action-btn[data-active='true'] {\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-count {\n  min-width: 18px;\n  height: 16px;\n  padding: 0 5px;\n  border-radius: 999px;\n  background: var(--ce-muted);\n  color: var(--ce-muted-fg);\n  font-size: 10px;\n  font-weight: 600;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-body {\n  display: flex;\n  flex-direction: column;\n  min-height: 80px;\n  overflow: hidden;\n  border-top: 1px solid var(--ce-border);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-list {\n  flex: 1 1 0;\n  overflow-y: auto;\n  padding: 3px 4px;\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-item {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  width: 100%;\n  min-height: 24px;\n  padding: 2px 6px;\n  border: 0;\n  border-radius: var(--ce-radius);\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-item:hover {\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-item[data-active='true'] {\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-commit-icon {\n  flex-shrink: 0;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide']\n  .ce-timeline-item[data-active='true']\n  .ce-timeline-commit-icon {\n  color: var(--ce-primary);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-summary {\n  flex: 1 1 0;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-meta {\n  flex-shrink: 0;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  font-variant-numeric: tabular-nums;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-empty {\n  padding: 12px 10px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  text-align: center;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-empty--error {\n  color: var(--ce-destructive);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-load-more {\n  margin: 4px 6px 2px;\n  height: 24px;\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  background: transparent;\n  color: var(--ce-muted-fg);\n  font-size: 11px;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-load-more:hover:not(:disabled) {\n  background: var(--ce-muted);\n  color: var(--ce-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-oid {\n  font-family: var(--ce-font-mono);\n  font-size: 11px;\n  padding: 1px 6px;\n  border-radius: var(--ce-radius);\n  background: var(--ce-muted);\n  color: var(--ce-primary);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-scope {\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  padding: 1px 6px;\n  border-radius: 999px;\n  background: var(--ce-muted);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-meta-bar {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 6px 14px;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n  border-bottom: 1px solid var(--ce-border);\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-mode-pill {\n  padding: 1px 6px;\n  border-radius: 999px;\n  background: var(--ce-muted);\n  color: var(--ce-primary);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-files {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 10px 12px;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-card {\n  border: 1px solid var(--ce-border);\n  border-radius: var(--ce-radius);\n  overflow: hidden;\n  background: var(--ce-bg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-header {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  padding: 4px 8px;\n  background: var(--ce-muted);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-toggle {\n  flex: 1 1 0;\n  min-width: 0;\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  border: 0;\n  background: transparent;\n  color: var(--ce-fg);\n  font-size: 12px;\n  cursor: pointer;\n  padding: 2px 0;\n  text-align: left;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-name {\n  font-weight: 600;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-path {\n  flex: 1 1 0;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-size: 11px;\n  color: var(--ce-muted-fg);\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-status {\n  font-family: var(--ce-font-mono);\n  font-size: 10px;\n  font-weight: 600;\n  padding: 0 5px;\n  border-radius: 3px;\n  background: var(--ce-bg);\n  color: var(--ce-muted-fg);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-timeline-diff-file-body {\n  border-top: 1px solid var(--ce-border);\n}\n\n@keyframes ce-spin {\n  from {\n    transform: rotate(0deg);\n  }\n  to {\n    transform: rotate(360deg);\n  }\n}\n\n[data-plugin-id='community.code-explorer-ide'] .ce-spin {\n  animation: ce-spin 900ms linear infinite;\n}\n\n/* \u2500\u2500 Split Editor Groups (Horizontal & Vertical Nested Panes) \u2500\u2500 */\n.ce-surface--split {\n  display: flex;\n  flex-direction: column;\n  min-height: 0;\n  min-width: 0;\n  height: 100%;\n}\n\n.ce-split-grid-root {\n  flex: 1 1 auto;\n  min-height: 0;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n}\n\n.ce-split-grid-group {\n  flex: 1 1 auto;\n  min-height: 0;\n  min-width: 0;\n}\n\n.ce-split-fallback {\n  flex: 1 1 auto;\n  min-height: 0;\n  min-width: 0;\n  display: flex;\n  gap: 1px;\n  background: var(--ui-border);\n}\n\n.ce-split-fallback--row {\n  flex-direction: row;\n}\n\n.ce-split-fallback--col {\n  flex-direction: column;\n}\n\n.ce-split-fallback-cell {\n  min-height: 0;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  background: var(--ui-background);\n}\n\n.ce-split-pane {\n  flex: 1 1 auto;\n  min-height: 0;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  background: var(--ui-background);\n  position: relative;\n  overflow: hidden;\n}\n\n.ce-split-pane[data-active-group='true'] > .ce-editor-tabs-bar {\n  box-shadow: inset 0 2px 0 0 var(--ui-primary);\n}\n\n.ce-split-pane[data-active-group='false'] > .ce-editor-tabs-bar {\n  opacity: 0.86;\n}\n\n.ce-split-pane-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 3px 10px;\n  min-height: 26px;\n  border-bottom: 1px solid var(--ui-border);\n  background: var(--ui-surface, var(--ui-background));\n  font-size: 11px;\n  color: var(--ui-muted-foreground);\n}\n\n.ce-split-pane-path {\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);\n}\n\n.ce-split-pane-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  flex-shrink: 0;\n}\n\n.ce-split-save-btn {\n  padding: 2px 7px;\n  font-size: 11px;\n  height: 20px;\n}\n\n.ce-split-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 0 4px;\n  flex-shrink: 0;\n  border-left: 1px solid var(--ui-border);\n}\n\n.ce-split-action-btn {\n  width: 24px;\n  height: 24px;\n}\n\n.ce-tab-drop-target {\n  outline: 1px dashed var(--ui-primary);\n  outline-offset: -2px;\n  background: color-mix(in srgb, var(--ui-primary) 8%, transparent);\n}\n\n.ce-editor-tab-wrap--drop-before {\n  box-shadow: inset 2px 0 0 0 var(--ui-primary);\n}\n";

// examples/plugins/code-explorer-ide/src/client/BranchStatusBar.tsx
import { useEffect, useMemo as useMemo2, useState } from "react";

// examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts
function mergeFileDiagnostics(prev, eventPath, nextForPath) {
  const others = prev.filter((item) => item.path !== eventPath);
  if (nextForPath.length === 0) return others;
  return [...others, ...nextForPath];
}
function aggregateDiagnosticsByTreePath(diagnostics) {
  const fileTotals = /* @__PURE__ */ new Map();
  const dirTotals = /* @__PURE__ */ new Map();
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const item of diagnostics) {
    const isError = item.severity === "error";
    const isWarning = item.severity === "warning";
    if (!isError && !isWarning) continue;
    if (isError) totalErrors += 1;
    if (isWarning) totalWarnings += 1;
    const filePath = item.path.replace(/^\/+/u, "");
    if (!filePath) continue;
    const existingFile = fileTotals.get(filePath) ?? { errors: 0, warnings: 0 };
    if (isError) existingFile.errors += 1;
    if (isWarning) existingFile.warnings += 1;
    fileTotals.set(filePath, existingFile);
    const parts = filePath.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      const dirPath = parts.slice(0, i).join("/");
      const existingDir = dirTotals.get(dirPath) ?? { errors: 0, warnings: 0 };
      if (isError) existingDir.errors += 1;
      if (isWarning) existingDir.warnings += 1;
      dirTotals.set(dirPath, existingDir);
    }
  }
  return {
    byFile: fileTotals,
    byDir: dirTotals,
    totalErrors,
    totalWarnings
  };
}

// examples/plugins/code-explorer-ide/src/client/i18n.ts
import { useCallback, useSyncExternalStore } from "react";
function resolvePluginLocale(rawLang) {
  const value = (rawLang ?? (typeof document !== "undefined" ? document.documentElement.lang : "") ?? "").trim().toLowerCase();
  if (value.startsWith("zh")) return "zh";
  return "en";
}
var EN_MESSAGES = {
  // Workbench Slots & Surfaces
  "slot.explorer": "Explorer",
  "slot.search": "Search",
  "slot.extensions": "Extensions",
  "slot.problems": "Problems",
  "slot.problemsFull": "Problems & References",
  "slot.branchStatus": "Repository Status",
  "slot.quickOpen": "Quick Open",
  "surface.codeViewer": "Code Editor",
  "surface.workspaceSearch": "Code Search",
  // Editor Footer Meta
  "editor.openProblemsPanel": "Open Problems panel ({count} in current file)",
  "editor.refsCount": "{count} refs",
  "editor.cursorPosition": "Ln {line}, Col {column}",
  "editor.lineCount": "{count} lines",
  "editor.updatedAt": "Updated {time}",
  "editor.unsavedStatus": "Unsaved \xB7 Cmd/Ctrl+S",
  "editor.syncedStatus": "Synced",
  "editor.lspProgressStarting": "Starting {server}\u2026",
  "editor.lspProgressIndexing": "Indexing {server}\u2026",
  "editor.lspProgressQuerying": "Analyzing {server}\u2026",
  "editor.lspProgressReady": "Index ready",
  // Explorer & File Tree
  "explorer.title": "Explorer",
  "explorer.tabFiles": "Files",
  "explorer.tabPinned": "Pinned",
  "explorer.openSearch": "Open global workspace search",
  "explorer.filterPlaceholder": "Filter loaded files...",
  "explorer.filterAria": "Filter loaded files",
  "explorer.sectionTitle": "EXPLORER",
  "explorer.newFile": "New file",
  "explorer.newFolder": "New folder",
  "explorer.revealActive": "Reveal active file in Explorer",
  "explorer.collapseAll": "Collapse folders in Explorer",
  "explorer.refreshTree": "Refresh explorer tree",
  "explorer.loadingRoot": "Loading workspace...",
  "explorer.emptyFilter": "No loaded files match your filter.",
  "explorer.emptyWorkspace": "Workspace directory is empty.",
  "explorer.noPinned": "No pinned files yet. Click the pin icon in the editor toolbar to pin files here.",
  "explorer.noPinnedFilter": "No pinned files match filter.",
  "explorer.clearFilter": "Clear filter",
  "explorer.aiModifiedHeader": "AI MODIFIED",
  "explorer.aiBadge": "AI",
  "explorer.aiBadgeTitle": "Modified by AI in recent run",
  "explorer.clearAiTouched": "Clear AI modified badges",
  "explorer.rename": "Rename",
  "explorer.delete": "Delete",
  "explorer.confirmDelete": "Delete",
  "explorer.cancel": "Cancel",
  "explorer.newFilePlaceholder": "path/to/file.ts",
  "explorer.newFolderPlaceholder": "path/to/folder",
  // Outline
  "outline.title": "OUTLINE",
  "outline.filterPlaceholder": "Filter symbols...",
  "outline.filterAria": "Filter document symbols",
  "outline.noActiveFile": "Open a file to inspect its symbols.",
  "outline.empty": "No symbols found in current file.",
  "outline.count": "{count}",
  "outline.symbolTitle": "{name} (Ln {line})",
  "outline.resizeAria": "Resize outline panel",
  "outline.resizeTitle": "Drag to resize outline (double-click to reset)",
  "outline.sortByPosition": "Sort by position (line order)",
  "outline.sortByName": "Sort alphabetically (A-Z)",
  "outline.structureOnly": "Hide local variables & properties (structure only)",
  "outline.showAllSymbols": "Show all symbols (including variables & properties)",
  "outline.collapseAll": "Collapse all outline nodes",
  "outline.expandAll": "Expand all outline nodes",
  "outline.toggleNode": "Toggle {name}",
  "outline.clearFilter": "Clear symbol filter",
  "timeline.title": "TIMELINE",
  "timeline.scopeWorkspace": "Workspace",
  "timeline.switchToWorkspace": "Show Workspace History",
  "timeline.switchToFile": "Show Active File History",
  "timeline.refresh": "Refresh Timeline",
  "timeline.loading": "Loading history...",
  "timeline.empty": "No Git history found.",
  "timeline.loadMore": "Load more commits",
  "timeline.resizeAria": "Resize timeline panel",
  "timeline.resizeTitle": "Drag to resize timeline (double-click to reset)",
  "timeline.diffTitle": "Commit Diff",
  "timeline.diffLoading": "Loading commit diff...",
  "timeline.diffEmpty": "No diff changes in this commit.",
  "timeline.diffBinary": "Binary file changes cannot be displayed as text diff.",
  "timeline.filesCount": "{count} files",
  "timeline.compareWithWorkingTree": "Compare with Working Tree",
  "timeline.showCommitDiff": "Show Commit Changes",
  "timeline.workingTreeModeBadge": "vs Working Tree",
  "timeline.copyHash": "Copy Hash",
  "timeline.copiedOid": "Copied commit {oid}",
  "timeline.openFile": "Open File",
  // Code Viewer & Toolbar
  "editor.navBack": "Go Back",
  "editor.navForward": "Go Forward",
  "editor.navBackWithTarget": "Go Back ({target})",
  "editor.navForwardWithTarget": "Go Forward ({target})",
  "editor.navTargetDeleted": "Skipped deleted file: {name}",
  "editor.savedAllCount": "Saved {count} file(s)",
  "editor.savedAllPartial": "Saved {saved} file(s), {failed} failed",
  "editor.noDirtyTabsToSave": "All open files are already saved",
  "editor.quoteToChatShortcut": "Quote selection or current line to AI chat ({shortcut})",
  "editor.wrapShortcut": "Toggle word wrap ({shortcut})",
  "tabs.reopenClosed": "Reopen Closed Tab",
  "tabs.splitActions": "Split editor actions",
  "tabs.splitRight": "Split Right",
  "tabs.splitDown": "Split Down",
  "tabs.closeGroup": "Close Split Group",
  "tabs.dropToMoveTab": "Drop tab here",
  "editor.splitEmptyPane": "Open a file to edit in this pane.",
  "tabs.saveAll": "Save All",
  "editor.empty": "Select a file from the Code Explorer sidebar to start viewing or editing.",
  "editor.streaming": "Streaming...",
  "editor.externalReadOnly": "External Stdlib (Read-only)",
  "editor.save": "Save",
  "editor.saving": "Saving...",
  "editor.saveDirtyTitle": "Save changes (Cmd/Ctrl+S)",
  "editor.saveCleanTitle": "All changes saved",
  "editor.format": "Format",
  "editor.formatTitle": "Format document (Shift+Alt+F)",
  "editor.autoFixAll": "Auto Fix",
  "editor.autoFixAllTitle": "Auto fix all issues in current file (Cmd/Ctrl+Shift+.)",
  "editor.formatMissingInstallable": "{name} is not installed. Click Install in the Extensions sidebar.",
  "editor.formatMissingCli": "{name} not found on PATH. Run: {cmd}",
  "editor.refs": "Refs",
  "editor.refsTitle": "Find semantic references at cursor (Shift+F12)",
  "editor.openReferencesPanel": "Open References panel",
  "editor.findTitle": "Find in file (Cmd/Ctrl+F)",
  "editor.replaceTitle": "Find and replace in file (Cmd/Ctrl+H)",
  "editor.wrap": "Wrap",
  "editor.wrapTitle": "Toggle line wrap",
  "editor.diff": "Diff",
  "editor.diffTitle": "Inspect Git diff for this file",
  "editor.quoteToChat": "Ask AI",
  "editor.quoteRangeToChat": "Ask AI (L{start}-{end})",
  "editor.quoteToChatTitle": "Insert file/selection reference into active chat composer",
  "editor.quoteInserted": "Reference inserted into chat composer",
  "editor.quoteFailed": "Could not insert reference into chat",
  "editor.pin": "Pin file",
  "editor.unpin": "Unpin file",
  "editor.copyPath": "Copy relative file path",
  "editor.copiedPath": "Path copied",
  "editor.openPreview": "Open in host file preview drawer",
  "editor.reload": "Reload file from disk",
  "editor.saveAndClose": "Save & Close",
  "editor.discardAndClose": "Discard & Close",
  "editor.reloadFromDisk": "Reload from Disk",
  "editor.svgViewModeAria": "SVG view mode",
  "editor.svgPreviewMode": "Preview",
  "editor.svgSourceMode": "Source",
  "editor.mediaLoading": "Loading media preview...",
  "editor.mediaUnavailable": "Host file preview component is unavailable.",
  "editor.openWith": "Open With",
  "editor.openWithAria": "Switch file viewer or set default viewer",
  "editor.viewerMediaPreview": "Media Preview",
  "editor.viewerMarkdownPreview": "Markdown Preview",
  "editor.viewerCodeEditor": "Code Editor",
  "editor.viewerDefaultBadge": "Default",
  "editor.setDefaultForExt": "Set as default for .{ext}",
  "editor.resetDefaultForExt": "Reset default for .{ext}",
  "editor.mediaLoadFailed": "Failed to preview media file",
  "editor.mediaOversized": "File is too large for inline preview ({size}, limit {limit}).",
  "editor.mediaRetry": "Retry",
  "editor.mediaOpenSource": "View Source",
  "editor.mediaOpenExternal": "Open in Drawer",
  "editor.mediaTypeMeta": "{type} \xB7 {mime}",
  "editor.binaryUnsupportedTitle": "Binary file cannot be displayed as text",
  "editor.binaryUnsupportedDesc": "This {type} file ({size}) is a binary format without an inline viewer. Download it or open it externally.",
  "editor.binaryDownload": "Download File",
  "editor.externalModifiedBanner": "This file changed on disk (e.g. via Agent or terminal). Reload or keep your local draft?",
  "editor.externalDeletedBanner": "This file was deleted or moved on disk.",
  "editor.keepDraft": "Keep Draft",
  "editor.saveToRestore": "Save to Restore",
  "editor.closeTab": "Close Tab",
  "editor.overwriteAnyway": "Overwrite Anyway",
  "editor.dismiss": "Dismiss",
  "editor.unsavedPrompt": "Save changes to {name} before closing?",
  "editor.unsavedHint": "Unsaved \xB7 Cmd/Ctrl+S",
  "editor.synced": "Synced",
  // Quick Open
  "quickOpen.trigger": "Quick Open\u2026",
  "quickOpen.title": "Quick Open File",
  "quickOpen.placeholder": "Search files by name (@symbol or :line to jump)\u2026",
  "quickOpen.symbolsShown": "{count} symbols",
  "quickOpen.symbolsNoFile": "Open a file first to search symbols.",
  "quickOpen.symbolsEmpty": "No matching symbols in current file.",
  "quickOpen.goToLinePrompt": "Type a line number to jump in {path} (e.g. :42)",
  "quickOpen.clearQuery": "Clear query",
  "quickOpen.listFilesFailed": "Failed to list workspace files",
  "quickOpen.indexing": "Indexing workspace files\u2026",
  "quickOpen.noMatches": "No matching files found.",
  "quickOpen.jumpActive": "Press Enter to jump to line {line} in {path}",
  "quickOpen.jumpLine": "Jump to line {line}",
  "quickOpen.shown": "{count} shown",
  "quickOpen.capped": " \xB7 index capped at 5000 files",
  "quickOpen.unsaved": "Unsaved",
  "quickOpen.open": "Open",
  "quickOpen.hintNav": "navigate",
  "quickOpen.hintOpen": "open",
  "quickOpen.hintClose": "close",
  // Workspace Search
  "search.placeholder": "Search in workspace...",
  "search.replacePlaceholder": "Replace with...",
  "search.includePlaceholder": "files to include (e.g. src/**/*.ts)",
  "search.excludePlaceholder": "files to exclude (e.g. **/*.test.ts)",
  "search.searchBtn": "Search",
  "search.searching": "Searching...",
  "search.replaceAll": "Replace All",
  "search.toggleReplace": "Toggle replace",
  "search.toggleFilters": "Toggle include/exclude files",
  "search.caseSensitive": "Match Case",
  "search.wholeWord": "Match Whole Word",
  "search.regex": "Use Regular Expression",
  "search.emptyPrompt": "Enter a query to search across workspace files.",
  "search.noResults": "No matches found.",
  "search.filesToInclude": "Files to include",
  "search.filesToExclude": "Files to exclude",
  "search.tip": "Tip: Click any match or use \u2191/\u2193 + Enter to open that file at the matching line.",
  "search.summary": "{matches} match(es) in {files} file(s) \xB7 scanned {scanned} file(s)",
  "search.summaryCapped": " (capped)",
  "search.summaryStale": " \xB7 inputs changed, re-run Search to replace",
  "search.unsaved": "Unsaved",
  "search.unsavedFileTitle": "Has unsaved changes in editor; save before replacing",
  "search.saveBeforeReplaceTitle": "Save unsaved changes in editor before replacing",
  "search.replaceAllTitle": "Replace all matches in shown files",
  "search.replaceStaleTitle": "Search options changed \u2014 run Search again before replacing",
  "search.replaceInFileTitle": "Replace all in {name}",
  "search.replaceInFileAria": "Replace all in {path}",
  "search.replaceMatchTitle": "Replace match at line {line}",
  "search.replaceMatchAria": "Replace match at {path}:{line}",
  "search.confirmReplaceAria": "Confirm replace all",
  "search.confirmReplaceTitle": "Replace {matches} match(es) in {files} file(s)?",
  "search.confirmReplaceAllDirty": "All matched files have unsaved changes",
  "search.confirmReplaceCapped": "Search results are capped ({reason}). Replace All will only modify the {files} matched file(s) currently listed.",
  "search.cappedReasonFiles": "max files",
  "search.cappedReasonMatches": "max matches",
  "search.confirmReplaceSkipping": "Skipping {count} unsaved open tab(s) \u2014 save first to include:",
  "search.confirmReplaceMore": "... and {count} more",
  "search.confirmReplaceBtn": "Confirm Replace",
  "search.replacing": "Replacing...",
  "search.skippedAllDirty": "Skipped replace: all target files have unsaved changes in the editor.",
  "search.skippedSingleDirty": "Skipped {name}: save unsaved changes in the editor before replacing.",
  "search.replacedDone": "Replaced {count} occurrence(s) in {files} file(s).",
  "search.replacedWithSkips": "Replaced {count} occurrence(s) in {files} file(s); {notes}.",
  "search.skipDirtyNote": "skipped {count} unsaved file(s)",
  "search.skipOtherNote": "skipped {count} non-text/unreadable file(s)",
  "explorer.menuAria": "File tree actions",
  "explorer.menuNewFile": "New File...",
  "explorer.menuNewFolder": "New Folder...",
  "explorer.menuOpen": "Open",
  "explorer.menuPinFile": "Pin File",
  "explorer.menuUnpinFile": "Unpin File",
  "explorer.menuRename": "Rename",
  "explorer.menuCopyRelativePath": "Copy Relative Path",
  "explorer.toastRenamed": "Renamed to {name}",
  "explorer.toastDeleted": "Deleted {name}",
  "explorer.menuCopiedRelativePath": "Copied relative path",
  "explorer.menuDelete": "Delete",
  "explorer.menuFindInFolder": "Find in Folder...",
  "explorer.menuFindInWorkspace": "Find in Workspace...",
  "explorer.menuOpenInTerminal": "Open in Integrated Terminal",
  "explorer.menuRevealInFileManager": "Reveal in File Manager",
  "explorer.menuOpenChanges": "Open Changes",
  "explorer.menuAddToChat": "Add to Chat",
  "explorer.menuCut": "Cut",
  "explorer.menuCopy": "Copy",
  "explorer.menuPaste": "Paste",
  "explorer.menuDuplicate": "Duplicate",
  "explorer.menuCopyName": "Copy Name",
  "explorer.menuCopiedName": "Copied name",
  "explorer.menuCollapseSubfolders": "Collapse Subfolders",
  "explorer.menuRefreshFolder": "Refresh",
  "explorer.toastCut": "Cut {name} \u2014 select a folder and paste",
  "explorer.toastCopied": "Copied {name}",
  "explorer.toastPasted": "Pasted {name}",
  "explorer.toastMoved": "Moved to {path}",
  "explorer.toastDuplicated": "Created {name}",
  "explorer.toastAddedToChat": "Added {name} to chat",
  "explorer.toastTerminalUnavailable": "Integrated terminal is unavailable in the current session.",
  "explorer.toastRevealFailed": "Unable to open file manager.",
  "explorer.selectedCount": "{count} selected",
  "explorer.clearSelection": "Clear selection",
  "explorer.menuAddSelectedToChat": "Add {count} Items to Chat",
  "explorer.menuDeleteSelected": "Delete {count} Items",
  "explorer.menuCompareSelected": "Compare Selected",
  "explorer.menuSelectForCompare": "Select for Compare",
  "explorer.menuCompareWithSelected": "Compare with {name}",
  "explorer.menuRunTestInTerminal": "Run Test in Terminal",
  "explorer.menuAskAiReviewChanges": "Ask AI to Review Changes",
  "explorer.menuAskAiExplainFolder": "Ask AI to Explain Folder",
  "explorer.dialogDeleteBatchTitle": "Delete {count} selected items?",
  "explorer.dialogDeleteBatchDesc": "This will permanently remove {count} selected item(s) and any nested files from the workspace:",
  "explorer.toastBatchDeleted": "Deleted {count} item(s)",
  "explorer.toastBatchMoved": "Moved {count} item(s) to {dest}",
  "explorer.toastBatchAddedToChat": "Added {count} item(s) to chat",
  "explorer.toastUploadedFiles": "Added {count} file(s) to {dest}",
  "explorer.toastUploadSkipped": "Skipped {count} binary or oversized file(s)",
  "explorer.toastSelectedForCompare": "Selected {name} for compare",
  "explorer.toastTestStarted": "Running test for {name} in terminal",
  "explorer.toastAiPromptInserted": "Prompt inserted into chat composer",
  "explorer.compareTitle": "Compare Files",
  "explorer.compareSwap": "Swap",
  "explorer.compareIdentical": "Files are identical.",
  "explorer.compareLoading": "Loading files for comparison...",
  "explorer.compareUnified": "Unified",
  "explorer.compareSplit": "Split",
  "explorer.compareClose": "Close",
  "tabs.menuAria": "Editor tab actions",
  "tabs.close": "Close",
  "tabs.closeOthers": "Close Others",
  "tabs.closeToRight": "Close to the Right",
  "tabs.closeSaved": "Close Saved",
  "tabs.pin": "Pin File",
  "tabs.unpin": "Unpin File",
  "tabs.revealInExplorer": "Reveal in Explorer",
  "tabs.revealInFileManager": "Reveal in File Manager",
  "tabs.copyRelativePath": "Copy Relative Path",
  "tabs.copyName": "Copy Name",
  "explorer.dialogDeleteFolderTitle": "Delete folder and its contents?",
  "explorer.dialogDeleteFileTitle": "Delete file?",
  "explorer.dialogRenameDirtyTitle": "Rename with unsaved drafts?",
  "explorer.dialogDeleteFolderDesc": "This will permanently remove {path} and all nested files from the workspace.",
  "explorer.dialogDeleteFileDesc": "This will permanently remove {path} from the workspace.",
  "explorer.dialogDeleteDirtyWarn": "{count} open tab(s) have unsaved changes that will be discarded:",
  "explorer.dialogRenameDirtyDesc": "Renaming {from} to {to} affects {count} unsaved tab(s). Their unsaved drafts will move to the new path.",
  "explorer.dialogMoreItems": "... and {count} more",
  "explorer.dialogDeleteConfirm": "Delete Permanently",
  "explorer.dialogDeleting": "Deleting...",
  "explorer.dialogRenameConfirm": "Rename & Keep Drafts",
  "explorer.dialogRenaming": "Renaming...",
  // Problems & References
  "problems.ariaLabel": "Diagnostics and References",
  "problems.viewTabsAria": "Bottom panel view",
  "problems.filterAria": "Filter problems by severity",
  "problems.tabProblems": "Problems ({count})",
  "problems.tabReferences": "References ({count})",
  "problems.filterAll": "All ({count})",
  "problems.filterErrors": "Errors ({count})",
  "problems.filterWarnings": "Warnings ({count})",
  "problems.noProblems": "No problems detected in the workspace.",
  "problems.noProblemsInFilter": "No problems detected in this filter.",
  "problems.searchingReferences": "Searching semantic references...",
  "problems.noReferences": "No references found for this symbol.",
  "problems.referencesHint": "Place the cursor on a symbol and click Refs (Shift+F12) to inspect references.",
  "problems.closePanel": "Close panel",
  "problems.closePanelTitle": "Close panel (Esc)",
  // Status bar
  "status.openGitDiff": "Open Git Diff",
  "status.noGitRepo": "No Git repo",
  "status.noGitRepoTitle": "Current project directory is not a Git repository",
  "status.offline": "IDE offline",
  "status.changed": "{count} changed",
  "status.lspDiagnosticsTitle": "LSP Diagnostics: {errors} errors, {warnings} warnings",
  "status.search": "Search",
  "status.searchTitle": "Search across workspace files",
  "status.tools": "{count} tools",
  "status.toolsTitle": "AI tool calls observed in this workspace session",
  "status.noGit": "No Git",
  // Editor Extensions Sidebar
  "extensions.title": "EXTENSIONS",
  "extensions.enabledCount": "{enabled}/{total}",
  "extensions.refresh": "Refresh extensions",
  "extensions.scopeLabel": "Configuration scope",
  "extensions.scopeGlobal": "Global",
  "extensions.scopeProject": "Project",
  "extensions.searchPlaceholder": "Search extensions...",
  "extensions.searchAria": "Search editor extensions",
  "extensions.clearFilter": "Clear filter",
  "extensions.filterAria": "Filter extensions by category",
  "extensions.filterAll": "All",
  "extensions.filterRecommended": "Recommended",
  "extensions.filterLsp": "LSP",
  "extensions.filterEditor": "Editor",
  "extensions.filterVim": "Vim",
  "extensions.kindVim": "Vim",
  "extensions.vimInactiveNotice": "Vim mode is currently off. Extensions take effect once enabled.",
  "extensions.vimEnableAction": "Enable Vim",
  "editor.vimModeToggleTitle": "Click to toggle Vim / Nvim keymap mode",
  "editor.vimModeOn": "Vim",
  "editor.vimModeOff": "Vim",
  "editorExtensions.items.vimRelativeNumbers.name": "Hybrid relative line numbers",
  "editorExtensions.items.vimRelativeNumbers.description": "Shows absolute number on the current line and relative offsets elsewhere for faster jumps.",
  "editorExtensions.items.vimFolding.name": "Code folding (za / zc / zo / zM / zR)",
  "editorExtensions.items.vimFolding.description": "Bridges Monaco folding commands for single block, recursive (zC/zO), and full-file folds.",
  "editorExtensions.items.vimComment.name": "Comment operator (gcc / gc)",
  "editorExtensions.items.vimComment.description": "Toggle line comments with gcc in Normal mode and gc in Visual mode.",
  "editorExtensions.items.vimClipboard.name": 'System clipboard registers ("+ / "*)',
  "editorExtensions.items.vimClipboard.description": 'Syncs yank and paste operations with the OS clipboard via "+ and "* registers.',
  "editorExtensions.settings.vimClipboardUnnamedplus.label": "Use system clipboard by default (unnamedplus)",
  "editorExtensions.settings.vimClipboardUnnamedplus.description": "When enabled, standard yank and paste operations read/write the OS clipboard.",
  "editorExtensions.items.vimTabNavigation.name": "Tab navigation (gt / gT)",
  "editorExtensions.items.vimTabNavigation.description": "Cycle through open editor tabs with gt (next) and gT (previous).",
  "editorExtensions.items.vimEscapeClearSearch.name": "Esc clears search highlights",
  "editorExtensions.items.vimEscapeClearSearch.description": "Pressing Esc in Normal mode clears active search highlights (:nohlsearch).",
  "editorExtensions.items.vimInsertEscape.name": "Insert mode escape sequence",
  "editorExtensions.items.vimInsertEscape.description": "Exit Insert mode back to Normal mode quickly with a two-key sequence.",
  "editorExtensions.settings.vimInsertEscapeSequence.label": "Escape sequence",
  "editorExtensions.settings.vimInsertEscapeSequence.description": "Choose jk or jj to exit Insert mode.",
  "editorExtensions.items.vimCenterOnSearch.name": "Center viewport on search (n / N)",
  "editorExtensions.items.vimCenterOnSearch.description": "Automatically centers the cursor line after jumping with n or N.",
  "editorExtensions.items.vimMoveAndIndent.name": "Visual move & indent (J / K / < / >)",
  "editorExtensions.items.vimMoveAndIndent.description": "Move selected lines up/down with K/J and indent/outdent with >/< in Visual mode.",
  "editorExtensions.items.vimDiagnosticNav.name": "Diagnostic navigation ([d / ]d)",
  "editorExtensions.items.vimDiagnosticNav.description": "Jump to previous or next LSP diagnostic marker with [d and ]d in Normal mode.",
  "editorExtensions.items.vimCheatsheet.name": "Vim keymap cheatsheet (g? / <Space>?)",
  "editorExtensions.items.vimCheatsheet.description": "Opens a categorized, searchable reference of shortcuts for all currently enabled Vim extensions.",
  "editor.vimCheatsheetTriggerTitle": "Open Vim keymap cheatsheet (g? / <Space>?)",
  "vimCheatsheet.title": "Vim Keymap Cheatsheet",
  "vimCheatsheet.activeCount": "{enabled}/{total} Vim extensions active",
  "vimCheatsheet.manageExtensions": "Manage Vim extensions",
  "vimCheatsheet.close": "Close",
  "vimCheatsheet.searchPlaceholder": "Search keys or actions (e.g. za, gcc, fold)...",
  "vimCheatsheet.showDisabled": "Show disabled",
  "vimCheatsheet.categoriesAria": "Filter Vim shortcuts by category",
  "vimCheatsheet.categoryAll": "All",
  "vimCheatsheet.empty": "No matching Vim shortcuts found.",
  "vimCheatsheet.disabledTag": "Disabled",
  "extensions.loading": "Loading extensions...",
  "extensions.loadError": "Failed to load editor extensions.",
  "extensions.retry": "Retry",
  "extensions.unavailable": "Editor extensions service is not available.",
  "extensions.emptyFilter": "No extensions match the current filter.",
  "extensions.recommendedBadge": "Recommended",
  "extensions.projectOverrideBadge": "Project override",
  "extensions.kindLsp": "LSP",
  "extensions.kindFeature": "Editor",
  "extensions.kindSnippets": "Snippets",
  "extensions.kindFormatter": "Formatter",
  "extensions.kindSchema": "Schema",
  "extensions.statusActive": "Active",
  "extensions.statusRunning": "Running",
  "extensions.statusStarting": "Starting",
  "extensions.statusIdle": "Ready",
  "extensions.statusMissingBinary": "Missing binary",
  "extensions.statusError": "Error",
  "extensions.statusDisabled": "Disabled",
  "extensions.restart": "Restart",
  "extensions.restarted": "Language server restarted",
  "extensions.actionFailed": "Failed to update extension",
  "extensions.overrideAria": "Project override for {name}",
  "extensions.overrideInherit": "Inherit",
  "extensions.overrideOn": "On",
  "extensions.overrideOff": "Off",
  "extensions.install": "Install",
  "extensions.installing": "Installing\u2026",
  "extensions.statusNotInstalled": "Not installed",
  "extensions.installingProgress": "Downloading & verifying\u2026",
  "extensions.installedToast": "Installed {name}",
  "extensions.uninstall": "Uninstall",
  "extensions.confirmUninstall": "Confirm",
  "extensions.cancel": "Cancel",
  "extensions.copy": "Copy",
  "extensions.copied": "Copied",
  "extensions.copyInstallCmd": "Copy install command",
  "extensions.redetect": "Re-detect",
  "extensions.redetectTitle": "Re-detect local runtime and restart language server",
  "extensions.sourceWorkspace": "Workspace",
  "extensions.sourceManaged": "Managed",
  "extensions.sourceSystemPath": "System",
  "extensions.settings": "Settings",
  "extensions.save": "Save",
  "editorExtensions.items.tailwindcss.name": "Tailwind CSS LSP",
  "editorExtensions.items.tailwindcss.description": "Class completions, hover previews, and v3/v4 directives for Tailwind CSS.",
  "editorExtensions.settings.registryMode.label": "Registry Mirror",
  "editorExtensions.settings.registryMode.description": "Package registry source for zero-npm managed installs.",
  "editorExtensions.settings.customRegistryUrl.label": "Custom Registry URL",
  "editorExtensions.settings.emmetTriggerOnTab.label": "Trigger Expansion on Tab",
  "editorExtensions.settings.emmetTriggerOnTab.description": "Expand Emmet abbreviations directly when pressing Tab outside selections and suggest popups.",
  "editorExtensions.settings.emmetShowSuggestions.label": "Show Abbreviation Suggestions",
  "editorExtensions.settings.emmetShowSuggestions.description": "Show Emmet abbreviation completions in the autocomplete popup.",
  "editorExtensions.settings.formatOnSave.label": "Format on Save",
  "editorExtensions.settings.formatOnSave.description": "Automatically run the active formatter before saving a file (2.5s timeout fallback).",
  "editorExtensions.settings.emmetDefaultLang.label": "HTML Document Language (lang)",
  "editorExtensions.settings.emmetDefaultLang.description": "Default lang attribute injected when expanding HTML boilerplate (!), e.g. en or zh-CN.",
  "editorExtensions.settings.customRegistryUrl.description": "Optional registry URL when Registry Mirror is set to custom.",
  "editorExtensions.settings.tailwindConfigFile.label": "Tailwind Entry / Config File",
  "editorExtensions.settings.tailwindConfigFile.description": "Relative path to Tailwind v4 CSS entry (e.g. frontend/src/styles.css) or v3 config. Leave blank for auto-detection.",
  "editorExtensions.settings.tailwindClassFunctions.label": "Class Helper Functions",
  "editorExtensions.settings.tailwindClassFunctions.description": "Comma-separated helper function names for className completion (e.g. cn, clsx, cva, twMerge).",
  "editorExtensions.settings.tsEngine.label": "Language Server Engine",
  "editorExtensions.settings.tsEngine.description": "auto prefers installed TSServer (full VS Code Quick Fixes & Refactors) and falls back to built-in TS7 Native.",
  "editorExtensions.items.typescript.name": "TypeScript & JavaScript LSP",
  "editorExtensions.items.typescript.description": "Diagnostics, completions, hover, navigation, and full VS Code Quick Fixes & Refactors (installable).",
  "editorExtensions.items.python.name": "Python LSP",
  "editorExtensions.items.python.description": "Static analysis, completions, and go-to-definition for Python projects.",
  "editorExtensions.items.go.name": "Go LSP (gopls)",
  "editorExtensions.items.go.description": "Type checking, completions, and references for Go modules.",
  "editorExtensions.items.rust.name": "Rust LSP (rust-analyzer)",
  "editorExtensions.items.rust.description": "Semantic diagnostics, completions, and navigation for Cargo crates.",
  "editorExtensions.items.ruffLsp.name": "Ruff Python LSP (ruff server)",
  "editorExtensions.items.ruffLsp.description": "Instant Python lint diagnostics, Quick Fixes, and import sorting via Astral Ruff.",
  "editorExtensions.items.htmlLsp.name": "HTML LSP (vscode-html-language-server)",
  "editorExtensions.items.htmlLsp.description": "Official VS Code HTML completions, hover, validation, and formatting.",
  "editorExtensions.items.cssLsp.name": "CSS/SCSS/Less LSP (vscode-css-language-server)",
  "editorExtensions.items.cssLsp.description": "Official VS Code CSS, SCSS, and Less diagnostics, completions, color swatches, and Quick Fixes.",
  "editorExtensions.items.jsonLsp.name": "JSON LSP (vscode-json-language-server)",
  "editorExtensions.items.jsonLsp.description": "Official VS Code JSON/JSONC schema validation, hover, and completions.",
  "editorExtensions.items.yamlLsp.name": "YAML LSP (yaml-language-server)",
  "editorExtensions.items.yamlLsp.description": "Red Hat YAML language server with SchemaStore validation, hover, and completions.",
  "editorExtensions.items.clangd.name": "C/C++ LSP (clangd)",
  "editorExtensions.items.clangd.description": "Official LLVM clangd with clang-tidy diagnostics, Quick Fixes, and header insertion.",
  "editorExtensions.items.javaLsp.name": "Java LSP (Eclipse JDT LS)",
  "editorExtensions.items.javaLsp.description": "Official Eclipse JDT Language Server for Maven and Gradle Java projects.",
  "editorExtensions.items.vueLsp.name": "Vue LSP (@vue/language-server 2.2)",
  "editorExtensions.items.vueLsp.description": "Official Vue SFC template, script, and TypeScript intelligence in single-process mode.",
  "editorExtensions.items.svelteLsp.name": "Svelte LSP (svelte-language-server)",
  "editorExtensions.items.svelteLsp.description": "Official Svelte component diagnostics, completions, and TypeScript navigation.",
  "editorExtensions.items.zigLsp.name": "Zig LSP (zls)",
  "editorExtensions.items.zigLsp.description": "Zig Language Server with semantic completions, hover docs, and build.zig support.",
  "editorExtensions.items.tomlLsp.name": "TOML LSP (Taplo)",
  "editorExtensions.items.tomlLsp.description": "Schema-aware validation, hover, and completions for Cargo.toml, pyproject.toml, and TOML files.",
  "editorExtensions.items.luaLsp.name": "Lua LSP (lua-language-server)",
  "editorExtensions.items.luaLsp.description": "LuaLS static analysis, annotations, completions, and workspace symbol navigation.",
  "editorExtensions.items.prismaLsp.name": "Prisma LSP (@prisma/language-server)",
  "editorExtensions.items.prismaLsp.description": "Schema validation, model completions, and formatting for Prisma schema files.",
  "editorExtensions.items.bashLsp.name": "Bash / Shell LSP (bash-language-server)",
  "editorExtensions.items.bashLsp.description": "Shell script completions, hover docs, and diagnostics for Bash and POSIX scripts.",
  "editorExtensions.items.dockerfileLsp.name": "Dockerfile LSP",
  "editorExtensions.items.dockerfileLsp.description": "Instruction completions, hover documentation, and linting for Dockerfile and Containerfile.",
  "editorExtensions.items.markdownLsp.name": "Markdown LSP (Marksman)",
  "editorExtensions.items.markdownLsp.description": "Wiki-link navigation, heading references, and workspace diagnostics for Markdown docs.",
  "editorExtensions.items.kotlinLsp.name": "Kotlin LSP (kotlin-language-server)",
  "editorExtensions.items.kotlinLsp.description": "Diagnostics, completions, and navigation for Gradle and Maven Kotlin projects (requires JDK 17+).",
  "editorExtensions.items.emmet.name": "Emmet",
  "editorExtensions.items.emmet.description": "Abbreviation expansion for HTML, JSX/TSX (className), and CSS.",
  "editorExtensions.items.jsxAutoClose.name": "JSX / HTML Auto Close Tag",
  "editorExtensions.items.jsxAutoClose.description": "Automatically inserts closing tags while skipping void tags and TS generics.",
  "editorExtensions.items.reactSnippets.name": "React & TypeScript Snippets",
  "editorExtensions.items.reactSnippets.description": "Common React component, hooks, and TypeScript boilerplate snippets.",
  "editorExtensions.items.prettier.name": "Prettier Code Formatter",
  "editorExtensions.items.prettier.description": "Format Markdown/MDX, JSON/JSONC, YAML, TS/JS, CSS/SCSS/LESS, HTML, and GraphQL via workspace or managed Prettier.",
  "editorExtensions.items.biome.name": "Biome Formatter",
  "editorExtensions.items.biome.description": "Fast formatting for TS/JS, JSON/JSONC, and CSS using workspace, managed, or system Biome.",
  "editorExtensions.items.ruff.name": "Ruff Python Formatter",
  "editorExtensions.items.ruff.description": "Ultra-fast Python formatting using system Ruff CLI (ruff format), compatible with Black.",
  "editorExtensions.items.gofmt.name": "Go Formatter (gofmt)",
  "editorExtensions.items.gofmt.description": "Official Go source code formatting via system gofmt.",
  "editorExtensions.items.rustfmt.name": "Rust Formatter (rustfmt)",
  "editorExtensions.items.rustfmt.description": "Official Rust source code formatting via system rustfmt (respects rustfmt.toml).",
  "editorExtensions.items.taplo.name": "Taplo TOML Formatter",
  "editorExtensions.items.taplo.description": "Format Cargo.toml, pyproject.toml, and TOML files via managed or system Taplo CLI.",
  "editorExtensions.items.shfmt.name": "Shell Formatter (shfmt)",
  "editorExtensions.items.shfmt.description": "Format Bash, Zsh, and POSIX shell scripts via system shfmt.",
  "editorExtensions.items.pathIntellisense.name": "Path IntelliSense",
  "editorExtensions.items.pathIntellisense.description": "Relative file and directory path completions inside imports and strings.",
  "editorExtensions.items.todoHighlight.name": "TODO / FIXME Highlight",
  "editorExtensions.items.todoHighlight.description": "Subtle semantic highlights for TODO, FIXME, BUG, HACK, and NOTE comment tags.",
  "editorExtensions.items.jsonSchemas.name": "Built-in JSON Schemas",
  "editorExtensions.items.jsonSchemas.description": "Offline validation and completions for package.json, tsconfig.json, and atelier-plugin.json.",
  "editorExtensions.items.inlineGitBlame.name": "Inline Git Blame",
  "editorExtensions.items.inlineGitBlame.description": "Subtle end-of-line author, relative time, and commit summary for the active cursor line.",
  // Language Picker & Custom Local Stdio LSP
  "editor.languageModeTitle": "Select Language Mode",
  "editor.languageSearchPlaceholder": "Search language mode...",
  "editor.languageAutoDetect": "Auto Detect (Reset)",
  "editor.languageAssociatePattern": "Always open {pattern} as {lang}",
  "editor.languageClearAssociation": "Clear default association for {pattern} ({lang})",
  "editor.languageAssociationSaved": "Associated {pattern} with {lang}",
  "editor.languageAssociationCleared": "Cleared association for {pattern}",
  "extensions.addCustomLsp": "Add Custom LSP",
  "extensions.customBadge": "Custom",
  "extensions.edit": "Edit",
  "extensions.delete": "Delete",
  "extensions.confirmDelete": "Confirm Delete",
  "extensions.logs": "Logs",
  "customLsp.addTitle": "Add Custom Local Stdio LSP",
  "customLsp.editTitle": "Edit Custom Local Stdio LSP",
  "customLsp.modeLabel": "Configuration mode",
  "customLsp.modeForm": "Form",
  "customLsp.modeJson": "JSON",
  "customLsp.presetPlaceholder": "Quick-fill from 17 presets (Terraform, Zig, Ruby, Gleam...)",
  "customLsp.presetNoMatch": "No matching presets or languages.",
  "customLsp.fieldId": "Server ID (custom.*)",
  "customLsp.fieldName": "Display Name",
  "customLsp.fieldCommand": "Command (PATH or absolute path)",
  "customLsp.fieldArgs": "Arguments (space separated)",
  "customLsp.fieldLanguageId": "LSP Language ID",
  "customLsp.fieldExtensions": "Extensions (e.g. .tf, .tfvars)",
  "customLsp.fieldFilenames": "Exact Filenames (optional)",
  "customLsp.fieldRootMarkers": "Root Markers (e.g. .git, Cargo.toml)",
  "customLsp.fieldRequireRootMarker": "Require root marker before starting",
  "customLsp.builtinCoexistHint": "A built-in LSP already covers this language. Custom LSP runs at higher priority (150) alongside it; you can disable the built-in one if you prefer exclusive results.",
  "customLsp.testBtn": "Test Connection",
  "customLsp.testing": "Testing...",
  "customLsp.saving": "Saving...",
  "customLsp.testSuccess": "Handshake succeeded",
  "customLsp.testFailed": "Handshake failed",
  "customLsp.errInvalidId": 'ID must start with "custom." followed by lowercase letters, numbers, dots, underscores, or hyphens.',
  "customLsp.errRequiredFields": "Display Name, Language ID, and Command are required.",
  "customLsp.errExtensionsRequired": "Provide at least one file extension or exact filename.",
  "customLsp.errInvalidJson": "Invalid JSON configuration.",
  "customLsp.logsTitle": "LSP Logs \u2014 {name}",
  "customLsp.logsLoading": "Loading logs...",
  "customLsp.logsEmpty": "No stderr or protocol log messages captured yet."
};
var ZH_MESSAGES = {
  // 工作台槽位与视图
  "slot.explorer": "\u8D44\u6E90\u7BA1\u7406\u5668",
  "slot.search": "\u641C\u7D22",
  "slot.extensions": "\u6269\u5C55",
  "slot.problems": "\u95EE\u9898",
  "slot.problemsFull": "\u95EE\u9898\u4E0E\u5F15\u7528",
  "slot.branchStatus": "\u4ED3\u5E93\u72B6\u6001",
  "slot.quickOpen": "\u5FEB\u901F\u6253\u5F00",
  "surface.codeViewer": "\u4EE3\u7801\u7F16\u8F91\u5668",
  "surface.workspaceSearch": "\u4EE3\u7801\u641C\u7D22",
  // 编辑器底部状态栏
  "editor.openProblemsPanel": "\u6253\u5F00\u95EE\u9898\u9762\u677F\uFF08\u5F53\u524D\u6587\u4EF6 {count} \u9879\uFF09",
  "editor.refsCount": "{count} \u5904\u5F15\u7528",
  "editor.cursorPosition": "\u884C {line}\uFF0C\u5217 {column}",
  "editor.lineCount": "\u5171 {count} \u884C",
  "editor.updatedAt": "\u66F4\u65B0\u4E8E {time}",
  "editor.unsavedStatus": "\u672A\u4FDD\u5B58 \xB7 Cmd/Ctrl+S",
  "editor.syncedStatus": "\u5DF2\u540C\u6B65",
  "editor.lspProgressStarting": "\u6B63\u5728\u542F\u52A8 {server}\u2026",
  "editor.lspProgressIndexing": "\u6B63\u5728\u7D22\u5F15 {server}\u2026",
  "editor.lspProgressQuerying": "\u6B63\u5728\u5206\u6790 {server}\u2026",
  "editor.lspProgressReady": "\u7D22\u5F15\u5C31\u7EEA",
  // Explorer & File Tree
  "explorer.title": "\u8D44\u6E90\u7BA1\u7406\u5668",
  "explorer.tabFiles": "\u6587\u4EF6",
  "explorer.tabPinned": "\u7F6E\u9876",
  "explorer.openSearch": "\u6253\u5F00\u5168\u5C40\u4EE3\u7801\u641C\u7D22",
  "explorer.filterPlaceholder": "\u7B5B\u9009\u5DF2\u52A0\u8F7D\u6587\u4EF6...",
  "explorer.filterAria": "\u7B5B\u9009\u5DF2\u52A0\u8F7D\u6587\u4EF6",
  "explorer.sectionTitle": "\u6587\u4EF6\u6811",
  "explorer.newFile": "\u65B0\u5EFA\u6587\u4EF6",
  "explorer.newFolder": "\u65B0\u5EFA\u6587\u4EF6\u5939",
  "explorer.revealActive": "\u5728\u6587\u4EF6\u6811\u4E2D\u5B9A\u4F4D\u5F53\u524D\u6587\u4EF6",
  "explorer.collapseAll": "\u6298\u53E0\u5168\u90E8\u6587\u4EF6\u5939",
  "explorer.refreshTree": "\u5237\u65B0\u6587\u4EF6\u6811",
  "explorer.loadingRoot": "\u6B63\u5728\u52A0\u8F7D\u5DE5\u4F5C\u533A...",
  "explorer.emptyFilter": "\u6CA1\u6709\u5339\u914D\u7B5B\u9009\u6761\u4EF6\u7684\u5DF2\u52A0\u8F7D\u6587\u4EF6\u3002",
  "explorer.emptyWorkspace": "\u5DE5\u4F5C\u533A\u76EE\u5F55\u4E3A\u7A7A\u3002",
  "explorer.noPinned": "\u6682\u65E0\u7F6E\u9876\u6587\u4EF6\u3002\u70B9\u51FB\u7F16\u8F91\u5668\u5DE5\u5177\u680F\u4E2D\u7684\u56FE\u9489\u6309\u94AE\u5373\u53EF\u5C06\u5E38\u7528\u6587\u4EF6\u56FA\u5B9A\u5230\u8FD9\u91CC\u3002",
  "explorer.noPinnedFilter": "\u6CA1\u6709\u5339\u914D\u7B5B\u9009\u6761\u4EF6\u7684\u7F6E\u9876\u6587\u4EF6\u3002",
  "explorer.clearFilter": "\u6E05\u7A7A\u7B5B\u9009",
  "explorer.aiModifiedHeader": "\u672C\u8F6E AI \u4FEE\u6539",
  "explorer.aiBadge": "AI",
  "explorer.aiBadgeTitle": "\u8FD1\u671F\u7531 AI \u4FEE\u6539\u8FC7\u7684\u6587\u4EF6",
  "explorer.clearAiTouched": "\u6E05\u7A7A AI \u4FEE\u6539\u6807\u8BB0",
  "explorer.rename": "\u91CD\u547D\u540D",
  "explorer.delete": "\u5220\u9664",
  "explorer.confirmDelete": "\u786E\u8BA4\u5220\u9664",
  "explorer.cancel": "\u53D6\u6D88",
  "explorer.newFilePlaceholder": "\u8F93\u5165\u6587\u4EF6\u8DEF\u5F84\uFF0C\u5982 src/app.ts",
  "explorer.newFolderPlaceholder": "\u8F93\u5165\u76EE\u5F55\u8DEF\u5F84\uFF0C\u5982 src/utils",
  // Outline
  "outline.title": "\u5927\u7EB2",
  "outline.filterPlaceholder": "\u7B5B\u9009\u7B26\u53F7...",
  "outline.filterAria": "\u7B5B\u9009\u5F53\u524D\u6587\u4EF6\u7B26\u53F7",
  "outline.noActiveFile": "\u6253\u5F00\u6587\u4EF6\u540E\u5373\u53EF\u67E5\u770B\u4EE3\u7801\u5927\u7EB2\u3002",
  "outline.empty": "\u5F53\u524D\u6587\u4EF6\u672A\u63D0\u53D6\u5230\u7B26\u53F7\u3002",
  "outline.count": "{count}",
  "outline.symbolTitle": "{name}\uFF08\u7B2C {line} \u884C\uFF09",
  "outline.resizeAria": "\u8C03\u6574\u5927\u7EB2\u9762\u677F\u9AD8\u5EA6",
  "outline.resizeTitle": "\u62D6\u52A8\u8C03\u6574\u5927\u7EB2\u9AD8\u5EA6\uFF08\u53CC\u51FB\u91CD\u7F6E\uFF09",
  "outline.sortByPosition": "\u6309\u4EE3\u7801\u884C\u53F7\u6392\u5E8F",
  "outline.sortByName": "\u6309\u7B26\u53F7\u540D\u79F0\u6392\u5E8F\uFF08A-Z\uFF09",
  "outline.structureOnly": "\u4EC5\u770B\u7ED3\u6784\uFF08\u9690\u85CF\u5C40\u90E8\u53D8\u91CF\u4E0E\u5C5E\u6027\uFF09",
  "outline.showAllSymbols": "\u663E\u793A\u5168\u90E8\u7B26\u53F7\uFF08\u542B\u5C40\u90E8\u53D8\u91CF\u4E0E\u5C5E\u6027\uFF09",
  "outline.collapseAll": "\u5168\u90E8\u6298\u53E0\u5927\u7EB2\u8282\u70B9",
  "outline.expandAll": "\u5168\u90E8\u5C55\u5F00\u5927\u7EB2\u8282\u70B9",
  "outline.toggleNode": "\u5C55\u5F00\u6216\u6298\u53E0 {name}",
  "outline.clearFilter": "\u6E05\u7A7A\u7B26\u53F7\u7B5B\u9009",
  "timeline.title": "\u65F6\u95F4\u7EBF",
  "timeline.scopeWorkspace": "\u5DE5\u4F5C\u533A",
  "timeline.switchToWorkspace": "\u5207\u6362\u5230\u5DE5\u4F5C\u533A\u63D0\u4EA4\u5386\u53F2",
  "timeline.switchToFile": "\u5207\u6362\u5230\u5F53\u524D\u6587\u4EF6\u5386\u53F2",
  "timeline.refresh": "\u5237\u65B0\u65F6\u95F4\u7EBF",
  "timeline.loading": "\u6B63\u5728\u52A0\u8F7D\u63D0\u4EA4\u5386\u53F2...",
  "timeline.empty": "\u6682\u65E0 Git \u63D0\u4EA4\u8BB0\u5F55\u3002",
  "timeline.loadMore": "\u52A0\u8F7D\u66F4\u591A\u63D0\u4EA4",
  "timeline.resizeAria": "\u8C03\u6574\u65F6\u95F4\u7EBF\u9762\u677F\u9AD8\u5EA6",
  "timeline.resizeTitle": "\u62D6\u52A8\u8C03\u6574\u65F6\u95F4\u7EBF\u9AD8\u5EA6\uFF08\u53CC\u51FB\u91CD\u7F6E\uFF09",
  "timeline.diffTitle": "\u63D0\u4EA4\u5DEE\u5F02\u5BF9\u6BD4",
  "timeline.diffLoading": "\u6B63\u5728\u52A0\u8F7D\u63D0\u4EA4\u5DEE\u5F02...",
  "timeline.diffEmpty": "\u8BE5\u63D0\u4EA4\u65E0\u53EF\u89C1\u5DEE\u5F02\u5185\u5BB9\u3002",
  "timeline.diffBinary": "\u4E8C\u8FDB\u5236\u6587\u4EF6\u53D8\u66F4\u6682\u4E0D\u652F\u6301\u6587\u672C\u5DEE\u5F02\u9884\u89C8\u3002",
  "timeline.filesCount": "{count} \u4E2A\u6587\u4EF6",
  "timeline.compareWithWorkingTree": "\u4E0E\u5F53\u524D\u5DE5\u4F5C\u533A\u5BF9\u6BD4",
  "timeline.showCommitDiff": "\u67E5\u770B\u672C\u6B21\u63D0\u4EA4\u53D8\u66F4",
  "timeline.workingTreeModeBadge": "\u5BF9\u6BD4\u5F53\u524D\u5DE5\u4F5C\u533A",
  "timeline.copyHash": "\u590D\u5236\u54C8\u5E0C",
  "timeline.copiedOid": "\u5DF2\u590D\u5236\u63D0\u4EA4 {oid}",
  "timeline.openFile": "\u6253\u5F00\u6587\u4EF6",
  // Code Viewer & Toolbar
  "editor.navBack": "\u540E\u9000",
  "editor.navForward": "\u524D\u8FDB",
  "editor.navBackWithTarget": "\u540E\u9000 ({target})",
  "editor.navForwardWithTarget": "\u524D\u8FDB ({target})",
  "editor.navTargetDeleted": "\u5DF2\u8DF3\u8FC7\u5DF2\u5220\u9664\u6587\u4EF6\uFF1A{name}",
  "editor.savedAllCount": "\u5DF2\u4FDD\u5B58 {count} \u4E2A\u6587\u4EF6",
  "editor.savedAllPartial": "\u5DF2\u4FDD\u5B58 {saved} \u4E2A\u6587\u4EF6\uFF0C{failed} \u4E2A\u5931\u8D25",
  "editor.noDirtyTabsToSave": "\u6240\u6709\u6253\u5F00\u7684\u6587\u4EF6\u5747\u5DF2\u4FDD\u5B58",
  "editor.quoteToChatShortcut": "\u5F15\u7528\u9009\u4E2D\u4EE3\u7801\u6216\u5F53\u524D\u884C\u81F3 AI \u5BF9\u8BDD\uFF08{shortcut}\uFF09",
  "editor.wrapShortcut": "\u5207\u6362\u81EA\u52A8\u6362\u884C\uFF08{shortcut}\uFF09",
  "tabs.reopenClosed": "\u91CD\u65B0\u6253\u5F00\u521A\u5173\u95ED\u7684\u6807\u7B7E\u9875",
  "tabs.saveAll": "\u4FDD\u5B58\u5168\u90E8\u5DF2\u4FEE\u6539\u6587\u4EF6",
  "editor.empty": "\u4ECE\u5DE6\u4FA7\u8D44\u6E90\u7BA1\u7406\u5668\u4E2D\u9009\u62E9\u6587\u4EF6\u5373\u53EF\u5F00\u59CB\u6D4F\u89C8\u6216\u7F16\u8F91\u3002",
  "editor.streaming": "\u52A0\u8F7D\u4E2D...",
  "editor.externalReadOnly": "\u5916\u90E8\u6807\u51C6\u5E93\uFF08\u53EA\u8BFB\uFF09",
  "editor.save": "\u4FDD\u5B58",
  "editor.saving": "\u4FDD\u5B58\u4E2D...",
  "editor.saveDirtyTitle": "\u4FDD\u5B58\u4FEE\u6539 (Cmd/Ctrl+S)",
  "editor.saveCleanTitle": "\u6240\u6709\u66F4\u6539\u5DF2\u4FDD\u5B58",
  "editor.format": "\u683C\u5F0F\u5316",
  "editor.formatTitle": "\u683C\u5F0F\u5316\u5F53\u524D\u6587\u4EF6 (Shift+Alt+F)",
  "editor.autoFixAll": "\u81EA\u52A8\u4FEE\u590D",
  "editor.autoFixAllTitle": "\u81EA\u52A8\u4FEE\u590D\u5F53\u524D\u6587\u4EF6\u5168\u90E8\u95EE\u9898 (Cmd/Ctrl+Shift+.)",
  "editor.formatMissingInstallable": "{name} \u5C1A\u672A\u5B89\u88C5\uFF0C\u8BF7\u5728\u5DE6\u4FA7\u300C\u6269\u5C55\u300D\u9762\u677F\u4E00\u952E\u5B89\u88C5\u3002",
  "editor.formatMissingCli": "\u672C\u673A\u672A\u68C0\u6D4B\u5230 {name}\uFF0C\u53EF\u5728\u7EC8\u7AEF\u8FD0\u884C\uFF1A{cmd}",
  "editor.refs": "\u5F15\u7528",
  "editor.refsTitle": "\u67E5\u627E\u5149\u6807\u5904\u7B26\u53F7\u7684\u8BED\u4E49\u5F15\u7528 (Shift+F12)",
  "editor.openReferencesPanel": "\u6253\u5F00\u5F15\u7528\u9762\u677F",
  "editor.findTitle": "\u5728\u6587\u4EF6\u5185\u67E5\u627E (Cmd/Ctrl+F)",
  "editor.replaceTitle": "\u5728\u6587\u4EF6\u5185\u67E5\u627E\u5E76\u66FF\u6362 (Cmd/Ctrl+H)",
  "editor.wrap": "\u6362\u884C",
  "editor.wrapTitle": "\u5207\u6362\u81EA\u52A8\u6362\u884C",
  "editor.diff": "\u5BF9\u6BD4",
  "editor.diffTitle": "\u67E5\u770B\u6B64\u6587\u4EF6\u7684 Git Diff",
  "editor.quoteToChat": "\u5F15\u7528\u5230\u5BF9\u8BDD",
  "editor.quoteRangeToChat": "\u5F15\u7528 L{start}-{end}",
  "editor.quoteToChatTitle": "\u5C06\u5F53\u524D\u6587\u4EF6/\u9009\u533A\u4EE3\u7801\u5F15\u7528\u56DE\u586B\u5230\u4F1A\u8BDD\u8F93\u5165\u6846\u5E76\u8FD4\u56DE\u5BF9\u8BDD",
  "editor.quoteInserted": "\u5DF2\u5C06\u4EE3\u7801\u5F15\u7528\u63D2\u5165\u4F1A\u8BDD\u8F93\u5165\u6846",
  "editor.quoteFailed": "\u65E0\u6CD5\u5C06\u5F15\u7528\u63D2\u5165\u5F53\u524D\u5BF9\u8BDD",
  "editor.pin": "\u7F6E\u9876\u6587\u4EF6",
  "editor.unpin": "\u53D6\u6D88\u7F6E\u9876",
  "editor.copyPath": "\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84",
  "editor.copiedPath": "\u8DEF\u5F84\u5DF2\u590D\u5236",
  "editor.openPreview": "\u5728\u5BBF\u4E3B\u6587\u4EF6\u9884\u89C8\u62BD\u5C49\u4E2D\u6253\u5F00",
  "editor.reload": "\u4ECE\u78C1\u76D8\u91CD\u65B0\u52A0\u8F7D",
  "editor.saveAndClose": "\u4FDD\u5B58\u5E76\u5173\u95ED",
  "editor.discardAndClose": "\u653E\u5F03\u66F4\u6539\u5E76\u5173\u95ED",
  "editor.reloadFromDisk": "\u4ECE\u78C1\u76D8\u91CD\u8F7D",
  "editor.svgViewModeAria": "SVG \u89C6\u56FE\u6A21\u5F0F",
  "editor.svgPreviewMode": "\u9884\u89C8",
  "editor.svgSourceMode": "\u6E90\u7801",
  "editor.mediaLoading": "\u6B63\u5728\u52A0\u8F7D\u5A92\u4F53\u9884\u89C8...",
  "editor.mediaUnavailable": "\u5F53\u524D\u5BBF\u4E3B\u73AF\u5883\u6682\u4E0D\u652F\u6301\u6587\u4EF6\u9884\u89C8\u7EC4\u4EF6\u3002",
  "editor.openWith": "\u6253\u5F00\u65B9\u5F0F",
  "editor.openWithAria": "\u5207\u6362\u6587\u4EF6\u67E5\u770B\u5668\u6216\u8BBE\u7F6E\u9ED8\u8BA4\u6253\u5F00\u65B9\u5F0F",
  "editor.viewerMediaPreview": "\u5A92\u4F53\u9884\u89C8",
  "editor.viewerMarkdownPreview": "Markdown \u9884\u89C8",
  "editor.viewerCodeEditor": "\u4EE3\u7801\u7F16\u8F91\u5668",
  "editor.viewerDefaultBadge": "\u9ED8\u8BA4",
  "editor.setDefaultForExt": "\u8BBE\u4E3A .{ext} \u9ED8\u8BA4\u6253\u5F00\u65B9\u5F0F",
  "editor.resetDefaultForExt": "\u6062\u590D .{ext} \u9ED8\u8BA4\u6253\u5F00\u65B9\u5F0F",
  "editor.mediaLoadFailed": "\u5A92\u4F53\u6587\u4EF6\u9884\u89C8\u5931\u8D25",
  "editor.mediaOversized": "\u6587\u4EF6\u4F53\u79EF\u8FC7\u5927\uFF0C\u65E0\u6CD5\u5728\u6807\u7B7E\u9875\u5185\u8054\u9884\u89C8\uFF08{size}\uFF0C\u4E0A\u9650 {limit}\uFF09\u3002",
  "editor.mediaRetry": "\u91CD\u8BD5",
  "editor.mediaOpenSource": "\u67E5\u770B\u6E90\u7801",
  "editor.mediaOpenExternal": "\u5728\u62BD\u5C49\u4E2D\u6253\u5F00",
  "editor.mediaTypeMeta": "{type} \xB7 {mime}",
  "editor.binaryUnsupportedTitle": "\u4E8C\u8FDB\u5236\u6587\u4EF6\u4E0D\u652F\u6301\u76F4\u63A5\u4F5C\u4E3A\u6587\u672C\u9884\u89C8",
  "editor.binaryUnsupportedDesc": "\u5F53\u524D {type} \u6587\u4EF6\uFF08{size}\uFF09\u4E3A\u4E8C\u8FDB\u5236\u683C\u5F0F\uFF0C\u6682\u672A\u5185\u7F6E\u5185\u8054\u9884\u89C8\u5668\uFF0C\u53EF\u76F4\u63A5\u4E0B\u8F7D\u6216\u5728\u5916\u90E8\u6253\u5F00\u3002",
  "editor.binaryDownload": "\u4E0B\u8F7D\u6587\u4EF6",
  "editor.externalModifiedBanner": "\u78C1\u76D8\u6587\u4EF6\u5DF2\u5728\u5916\u90E8\u4FEE\u6539\uFF08\u4F8B\u5982 Agent \u6216\u7EC8\u7AEF\uFF09\uFF0C\u5F53\u524D\u6807\u7B7E\u6709\u672A\u4FDD\u5B58\u6539\u52A8\u6216\u8D85\u51FA\u81EA\u52A8\u540C\u6B65\u4F53\u79EF\u4E0A\u9650\u3002",
  "editor.externalDeletedBanner": "\u8BE5\u6587\u4EF6\u5DF2\u5728\u78C1\u76D8\u4E0A\u88AB\u5220\u9664\u6216\u79FB\u52A8\u3002",
  "editor.keepDraft": "\u4FDD\u7559\u5F53\u524D\u8349\u7A3F",
  "editor.saveToRestore": "\u4FDD\u5B58\u4EE5\u6062\u590D\u6587\u4EF6",
  "editor.closeTab": "\u5173\u95ED\u6807\u7B7E",
  "editor.overwriteAnyway": "\u5F3A\u5236\u8986\u76D6",
  "editor.dismiss": "\u5FFD\u7565",
  "editor.unsavedPrompt": "\u5173\u95ED\u524D\u662F\u5426\u4FDD\u5B58\u5BF9 {name} \u7684\u66F4\u6539\uFF1F",
  "editor.unsavedHint": "\u672A\u4FDD\u5B58 \xB7 Cmd/Ctrl+S",
  "editor.synced": "\u5DF2\u540C\u6B65",
  // Quick Open
  "quickOpen.trigger": "\u5FEB\u901F\u6253\u5F00\u2026",
  "quickOpen.title": "\u5FEB\u901F\u6253\u5F00\u6587\u4EF6",
  "quickOpen.placeholder": "\u8F93\u5165\u6587\u4EF6\u540D\u6A21\u7CCA\u641C\u7D22\uFF08\u652F\u6301 @\u7B26\u53F7\u3001:\u884C\u53F7 \u76F4\u8FBE\uFF09\u2026",
  "quickOpen.symbolsShown": "\u5171 {count} \u4E2A\u7B26\u53F7",
  "quickOpen.symbolsNoFile": "\u8BF7\u5148\u6253\u5F00\u4E00\u4E2A\u6587\u4EF6\u4EE5\u641C\u7D22\u7B26\u53F7\u3002",
  "quickOpen.symbolsEmpty": "\u5F53\u524D\u6587\u4EF6\u4E2D\u672A\u627E\u5230\u5339\u914D\u7684\u7B26\u53F7\u3002",
  "quickOpen.goToLinePrompt": "\u8F93\u5165\u884C\u53F7\u8DF3\u8F6C\u5230 {path}\uFF08\u4F8B\u5982 :42\uFF09",
  "quickOpen.clearQuery": "\u6E05\u7A7A\u8F93\u5165",
  "quickOpen.listFilesFailed": "\u83B7\u53D6\u5DE5\u4F5C\u533A\u6587\u4EF6\u5217\u8868\u5931\u8D25",
  "quickOpen.indexing": "\u6B63\u5728\u7D22\u5F15\u5DE5\u4F5C\u533A\u6587\u4EF6\u2026",
  "quickOpen.noMatches": "\u672A\u627E\u5230\u5339\u914D\u7684\u6587\u4EF6\u3002",
  "quickOpen.jumpActive": "\u6309 Enter \u8DF3\u8F6C\u5230 {path} \u7B2C {line} \u884C",
  "quickOpen.jumpLine": "\u8DF3\u8F6C\u5230\u7B2C {line} \u884C",
  "quickOpen.shown": "\u5DF2\u663E\u793A {count} \u9879",
  "quickOpen.capped": " \xB7 \u7D22\u5F15\u4E0A\u9650 5000 \u4E2A\u6587\u4EF6",
  "quickOpen.unsaved": "\u672A\u4FDD\u5B58",
  "quickOpen.open": "\u5DF2\u6253\u5F00",
  "quickOpen.hintNav": "\u9009\u62E9",
  "quickOpen.hintOpen": "\u6253\u5F00",
  "quickOpen.hintClose": "\u5173\u95ED",
  // Workspace Search
  "search.placeholder": "\u5728\u5DE5\u4F5C\u533A\u4E2D\u641C\u7D22...",
  "search.replacePlaceholder": "\u66FF\u6362\u4E3A...",
  "search.includePlaceholder": "\u5305\u542B\u6587\u4EF6\uFF08\u5982 src/**/*.ts\uFF09",
  "search.excludePlaceholder": "\u6392\u9664\u6587\u4EF6\uFF08\u5982 **/*.test.ts\uFF09",
  "search.searchBtn": "\u641C\u7D22",
  "search.searching": "\u641C\u7D22\u4E2D...",
  "search.replaceAll": "\u5168\u90E8\u66FF\u6362",
  "search.toggleReplace": "\u5C55\u5F00/\u6536\u8D77\u66FF\u6362\u6846",
  "search.toggleFilters": "\u5C55\u5F00/\u6536\u8D77\u8DEF\u5F84\u8FC7\u6EE4",
  "search.caseSensitive": "\u533A\u5206\u5927\u5C0F\u5199",
  "search.wholeWord": "\u5168\u5B57\u5339\u914D",
  "search.regex": "\u4F7F\u7528\u6B63\u5219\u8868\u8FBE\u5F0F",
  "search.emptyPrompt": "\u8F93\u5165\u5173\u952E\u8BCD\u5728\u5DE5\u4F5C\u533A\u6E90\u7801\u4E2D\u641C\u7D22\u3002",
  "search.noResults": "\u672A\u627E\u5230\u5339\u914D\u7ED3\u679C\u3002",
  "search.filesToInclude": "\u5305\u542B\u7684\u6587\u4EF6",
  "search.filesToExclude": "\u6392\u9664\u7684\u6587\u4EF6",
  "search.tip": "\u63D0\u793A\uFF1A\u70B9\u51FB\u4EFB\u610F\u7ED3\u679C\uFF0C\u6216\u6309 \u2191/\u2193 + Enter \u76F4\u63A5\u8DF3\u8F6C\u5230\u5339\u914D\u884C\u3002",
  "search.summary": "{files} \u4E2A\u6587\u4EF6\u4E2D\u5171 {matches} \u5904\u5339\u914D \xB7 \u5DF2\u626B\u63CF {scanned} \u4E2A\u6587\u4EF6",
  "search.summaryCapped": "\uFF08\u5DF2\u8FBE\u4E0A\u9650\uFF09",
  "search.summaryStale": " \xB7 \u6761\u4EF6\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u641C\u7D22\u540E\u518D\u66FF\u6362",
  "search.unsaved": "\u672A\u4FDD\u5B58",
  "search.unsavedFileTitle": "\u7F16\u8F91\u5668\u4E2D\u5B58\u5728\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u8BF7\u5148\u4FDD\u5B58\u540E\u518D\u66FF\u6362",
  "search.saveBeforeReplaceTitle": "\u8BF7\u5148\u4FDD\u5B58\u7F16\u8F91\u5668\u4E2D\u7684\u672A\u4FDD\u5B58\u66F4\u6539\u518D\u66FF\u6362",
  "search.replaceAllTitle": "\u66FF\u6362\u5F53\u524D\u7ED3\u679C\u4E2D\u7684\u6240\u6709\u5339\u914D\u9879",
  "search.replaceStaleTitle": "\u641C\u7D22\u6761\u4EF6\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u641C\u7D22\u540E\u518D\u66FF\u6362",
  "search.replaceInFileTitle": "\u66FF\u6362 {name} \u4E2D\u7684\u5168\u90E8\u5339\u914D",
  "search.replaceInFileAria": "\u66FF\u6362 {path} \u4E2D\u7684\u5168\u90E8\u5339\u914D",
  "search.replaceMatchTitle": "\u66FF\u6362\u7B2C {line} \u884C\u5339\u914D\u9879",
  "search.replaceMatchAria": "\u66FF\u6362 {path}:{line} \u7684\u5339\u914D\u9879",
  "search.confirmReplaceAria": "\u786E\u8BA4\u5168\u90E8\u66FF\u6362",
  "search.confirmReplaceTitle": "\u786E\u8BA4\u66FF\u6362 {files} \u4E2A\u6587\u4EF6\u4E2D\u7684 {matches} \u5904\u5339\u914D\uFF1F",
  "search.confirmReplaceAllDirty": "\u6240\u6709\u5339\u914D\u6587\u4EF6\u5747\u6709\u672A\u4FDD\u5B58\u66F4\u6539",
  "search.confirmReplaceCapped": "\u641C\u7D22\u7ED3\u679C\u5DF2\u8FBE\u4E0A\u9650\uFF08{reason}\uFF09\uFF0C\u5168\u90E8\u66FF\u6362\u4EC5\u4FEE\u6539\u5F53\u524D\u5217\u51FA\u7684 {files} \u4E2A\u5339\u914D\u6587\u4EF6\u3002",
  "search.cappedReasonFiles": "\u6587\u4EF6\u6570\u4E0A\u9650",
  "search.cappedReasonMatches": "\u5339\u914D\u6570\u4E0A\u9650",
  "search.confirmReplaceSkipping": "\u5C06\u8DF3\u8FC7 {count} \u4E2A\u672A\u4FDD\u5B58\u6807\u7B7E\u9875\uFF08\u4FDD\u5B58\u540E\u65B9\u53EF\u5305\u542B\uFF09\uFF1A",
  "search.confirmReplaceMore": "\u2026\u2026\u4EE5\u53CA\u53E6\u5916 {count} \u9879",
  "search.confirmReplaceBtn": "\u786E\u8BA4\u66FF\u6362",
  "search.replacing": "\u66FF\u6362\u4E2D...",
  "search.skippedAllDirty": "\u5DF2\u8DF3\u8FC7\u66FF\u6362\uFF1A\u6240\u6709\u76EE\u6807\u6587\u4EF6\u5728\u7F16\u8F91\u5668\u4E2D\u5747\u6709\u672A\u4FDD\u5B58\u66F4\u6539\u3002",
  "search.skippedSingleDirty": "\u5DF2\u8DF3\u8FC7 {name}\uFF1A\u8BF7\u5148\u4FDD\u5B58\u7F16\u8F91\u5668\u4E2D\u7684\u672A\u4FDD\u5B58\u66F4\u6539\u540E\u518D\u66FF\u6362\u3002",
  "search.replacedDone": "\u5DF2\u5728 {files} \u4E2A\u6587\u4EF6\u4E2D\u66FF\u6362 {count} \u5904\u5339\u914D\u3002",
  "search.replacedWithSkips": "\u5DF2\u5728 {files} \u4E2A\u6587\u4EF6\u4E2D\u66FF\u6362 {count} \u5904\u5339\u914D\uFF1B{notes}\u3002",
  "search.skipDirtyNote": "\u8DF3\u8FC7 {count} \u4E2A\u672A\u4FDD\u5B58\u6587\u4EF6",
  "search.skipOtherNote": "\u8DF3\u8FC7 {count} \u4E2A\u975E\u6587\u672C/\u4E0D\u53EF\u8BFB\u6587\u4EF6",
  "explorer.menuAria": "\u6587\u4EF6\u6811\u64CD\u4F5C",
  "explorer.menuNewFile": "\u65B0\u5EFA\u6587\u4EF6...",
  "explorer.menuNewFolder": "\u65B0\u5EFA\u6587\u4EF6\u5939...",
  "explorer.menuOpen": "\u6253\u5F00",
  "explorer.menuPinFile": "\u7F6E\u9876\u6587\u4EF6",
  "explorer.menuUnpinFile": "\u53D6\u6D88\u7F6E\u9876",
  "explorer.menuRename": "\u91CD\u547D\u540D",
  "explorer.menuCopyRelativePath": "\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84",
  "explorer.toastRenamed": "\u5DF2\u91CD\u547D\u540D\u4E3A {name}",
  "explorer.toastDeleted": "\u5DF2\u5220\u9664 {name}",
  "explorer.menuCopiedRelativePath": "\u5DF2\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84",
  "explorer.menuDelete": "\u5220\u9664",
  "explorer.menuFindInFolder": "\u5728\u6587\u4EF6\u5939\u4E2D\u67E5\u627E...",
  "explorer.menuFindInWorkspace": "\u5728\u5DE5\u4F5C\u533A\u4E2D\u67E5\u627E...",
  "explorer.menuOpenInTerminal": "\u5728\u96C6\u6210\u7EC8\u7AEF\u4E2D\u6253\u5F00",
  "explorer.menuRevealInFileManager": "\u5728\u6587\u4EF6\u7BA1\u7406\u5668\u4E2D\u663E\u793A",
  "explorer.menuOpenChanges": "\u67E5\u770B\u66F4\u6539",
  "explorer.menuAddToChat": "\u6DFB\u52A0\u5230\u5BF9\u8BDD",
  "explorer.menuCut": "\u526A\u5207",
  "explorer.menuCopy": "\u590D\u5236",
  "explorer.menuPaste": "\u7C98\u8D34",
  "explorer.menuDuplicate": "\u521B\u5EFA\u526F\u672C",
  "explorer.menuCopyName": "\u590D\u5236\u540D\u79F0",
  "explorer.menuCopiedName": "\u5DF2\u590D\u5236\u540D\u79F0",
  "explorer.menuCollapseSubfolders": "\u6298\u53E0\u5B50\u6587\u4EF6\u5939",
  "explorer.menuRefreshFolder": "\u5237\u65B0",
  "explorer.toastCut": "\u5DF2\u526A\u5207 {name}\uFF0C\u9009\u62E9\u76EE\u6807\u4F4D\u7F6E\u540E\u7C98\u8D34",
  "explorer.toastCopied": "\u5DF2\u590D\u5236 {name}",
  "explorer.toastPasted": "\u5DF2\u7C98\u8D34 {name}",
  "explorer.toastMoved": "\u5DF2\u79FB\u52A8\u5230 {path}",
  "explorer.toastDuplicated": "\u5DF2\u521B\u5EFA\u526F\u672C {name}",
  "explorer.toastAddedToChat": "\u5DF2\u5C06 {name} \u6DFB\u52A0\u5230\u5BF9\u8BDD",
  "explorer.toastTerminalUnavailable": "\u5F53\u524D\u4F1A\u8BDD\u6682\u4E0D\u53EF\u7528\u96C6\u6210\u7EC8\u7AEF\u3002",
  "explorer.toastRevealFailed": "\u65E0\u6CD5\u6253\u5F00\u6587\u4EF6\u7BA1\u7406\u5668\u3002",
  "explorer.selectedCount": "\u5DF2\u9009 {count} \u9879",
  "explorer.clearSelection": "\u53D6\u6D88\u9009\u62E9",
  "explorer.menuAddSelectedToChat": "\u5C06\u5DF2\u9009 {count} \u9879\u6DFB\u52A0\u5230\u5BF9\u8BDD",
  "explorer.menuDeleteSelected": "\u5220\u9664\u5DF2\u9009 {count} \u9879",
  "explorer.menuCompareSelected": "\u5BF9\u6BD4\u9009\u4E2D\u7684\u4E24\u4E2A\u6587\u4EF6",
  "explorer.menuSelectForCompare": "\u9009\u62E9\u4EE5\u8FDB\u884C\u6BD4\u8F83",
  "explorer.menuCompareWithSelected": "\u4E0E {name} \u5BF9\u6BD4",
  "explorer.menuRunTestInTerminal": "\u5728\u7EC8\u7AEF\u8FD0\u884C\u6B64\u6D4B\u8BD5",
  "explorer.menuAskAiReviewChanges": "\u8BA9 AI Review \u66F4\u6539",
  "explorer.menuAskAiExplainFolder": "\u8BA9 AI \u6982\u89C8\u6B64\u76EE\u5F55",
  "explorer.dialogDeleteBatchTitle": "\u786E\u8BA4\u5220\u9664\u5DF2\u9009\u7684 {count} \u4E2A\u9879\u76EE\uFF1F",
  "explorer.dialogDeleteBatchDesc": "\u5C06\u4ECE\u5DE5\u4F5C\u533A\u6C38\u4E45\u5220\u9664\u4EE5\u4E0B {count} \u4E2A\u9879\u76EE\u53CA\u5176\u5168\u90E8\u5B50\u6587\u4EF6\uFF1A",
  "explorer.toastBatchDeleted": "\u5DF2\u5220\u9664 {count} \u4E2A\u9879\u76EE",
  "explorer.toastBatchMoved": "\u5DF2\u79FB\u52A8 {count} \u4E2A\u9879\u76EE\u5230 {dest}",
  "explorer.toastBatchAddedToChat": "\u5DF2\u5C06 {count} \u4E2A\u9879\u76EE\u6DFB\u52A0\u5230\u5BF9\u8BDD",
  "explorer.toastUploadedFiles": "\u5DF2\u62D6\u5165 {count} \u4E2A\u6587\u4EF6\u5230 {dest}",
  "explorer.toastUploadSkipped": "\u5DF2\u8DF3\u8FC7 {count} \u4E2A\u4E8C\u8FDB\u5236\u6216\u8D85\u5927\u6587\u4EF6",
  "explorer.toastSelectedForCompare": "\u5DF2\u9009\u62E9 {name} \u7528\u4E8E\u5BF9\u6BD4",
  "explorer.toastTestStarted": "\u5DF2\u5728\u7EC8\u7AEF\u8FD0\u884C {name} \u6D4B\u8BD5",
  "explorer.toastAiPromptInserted": "\u5DF2\u63D2\u5165\u5230\u53F3\u4FA7\u5BF9\u8BDD\u8F93\u5165\u6846",
  "explorer.compareTitle": "\u6587\u4EF6\u5BF9\u6BD4",
  "explorer.compareSwap": "\u4EA4\u6362\u5DE6\u53F3",
  "explorer.compareIdentical": "\u4E24\u4E2A\u6587\u4EF6\u5185\u5BB9\u5B8C\u5168\u4E00\u81F4\u3002",
  "explorer.compareLoading": "\u6B63\u5728\u52A0\u8F7D\u5BF9\u6BD4\u6587\u4EF6...",
  "explorer.compareUnified": "\u5355\u680F",
  "explorer.compareSplit": "\u5206\u680F",
  "explorer.compareClose": "\u5173\u95ED",
  "tabs.menuAria": "\u6807\u7B7E\u9875\u64CD\u4F5C",
  "tabs.close": "\u5173\u95ED",
  "tabs.closeOthers": "\u5173\u95ED\u5176\u4ED6",
  "tabs.closeToRight": "\u5173\u95ED\u53F3\u4FA7",
  "tabs.closeSaved": "\u5173\u95ED\u5DF2\u4FDD\u5B58",
  "tabs.pin": "\u7F6E\u9876\u6587\u4EF6",
  "tabs.unpin": "\u53D6\u6D88\u7F6E\u9876",
  "tabs.revealInExplorer": "\u5728\u6587\u4EF6\u6811\u4E2D\u5B9A\u4F4D",
  "tabs.revealInFileManager": "\u5728\u6587\u4EF6\u7BA1\u7406\u5668\u4E2D\u663E\u793A",
  "tabs.copyRelativePath": "\u590D\u5236\u76F8\u5BF9\u8DEF\u5F84",
  "tabs.copyName": "\u590D\u5236\u540D\u79F0",
  "tabs.splitActions": "\u5206\u5C4F\u64CD\u4F5C",
  "tabs.splitRight": "\u5411\u53F3\u5206\u5C4F",
  "tabs.splitDown": "\u5411\u4E0B\u5206\u5C4F",
  "tabs.closeGroup": "\u5173\u95ED\u5206\u5C4F\u7EC4",
  "tabs.dropToMoveTab": "\u62D6\u653E\u5230\u6B64\u5206\u5C4F",
  "editor.splitEmptyPane": "\u5728\u6B64\u5206\u5C4F\u4E2D\u6253\u5F00\u6587\u4EF6\u4EE5\u7F16\u8F91\u3002",
  "explorer.dialogDeleteFolderTitle": "\u786E\u8BA4\u5220\u9664\u6587\u4EF6\u5939\u53CA\u5176\u5168\u90E8\u5185\u5BB9\uFF1F",
  "explorer.dialogDeleteFileTitle": "\u786E\u8BA4\u5220\u9664\u6587\u4EF6\uFF1F",
  "explorer.dialogRenameDirtyTitle": "\u5B58\u5728\u672A\u4FDD\u5B58\u8349\u7A3F\uFF0C\u662F\u5426\u7EE7\u7EED\u91CD\u547D\u540D\uFF1F",
  "explorer.dialogDeleteFolderDesc": "\u5C06\u4ECE\u5DE5\u4F5C\u533A\u6C38\u4E45\u5220\u9664 {path} \u53CA\u5176\u5305\u542B\u7684\u6240\u6709\u5B50\u6587\u4EF6\u3002",
  "explorer.dialogDeleteFileDesc": "\u5C06\u4ECE\u5DE5\u4F5C\u533A\u6C38\u4E45\u5220\u9664 {path}\u3002",
  "explorer.dialogDeleteDirtyWarn": "\u4EE5\u4E0B {count} \u4E2A\u5DF2\u6253\u5F00\u6807\u7B7E\u9875\u6709\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u5C06\u88AB\u4E22\u5F03\uFF1A",
  "explorer.dialogRenameDirtyDesc": "\u5C06 {from} \u91CD\u547D\u540D\u4E3A {to} \u4F1A\u5F71\u54CD {count} \u4E2A\u672A\u4FDD\u5B58\u6807\u7B7E\u9875\uFF0C\u8349\u7A3F\u5C06\u81EA\u52A8\u8FC1\u79FB\u81F3\u65B0\u8DEF\u5F84\u3002",
  "explorer.dialogMoreItems": "\u2026\u2026\u4EE5\u53CA\u53E6\u5916 {count} \u9879",
  "explorer.dialogDeleteConfirm": "\u6C38\u4E45\u5220\u9664",
  "explorer.dialogDeleting": "\u5220\u9664\u4E2D...",
  "explorer.dialogRenameConfirm": "\u91CD\u547D\u540D\u5E76\u4FDD\u7559\u8349\u7A3F",
  "explorer.dialogRenaming": "\u91CD\u547D\u540D\u4E2D...",
  // Problems & References
  "problems.ariaLabel": "\u8BCA\u65AD\u4E0E\u5F15\u7528\u9762\u677F",
  "problems.viewTabsAria": "\u5E95\u90E8\u9762\u677F\u89C6\u56FE",
  "problems.filterAria": "\u6309\u4E25\u91CD\u7A0B\u5EA6\u7B5B\u9009\u95EE\u9898",
  "problems.tabProblems": "\u95EE\u9898 ({count})",
  "problems.tabReferences": "\u5F15\u7528 ({count})",
  "problems.filterAll": "\u5168\u90E8 ({count})",
  "problems.filterErrors": "\u9519\u8BEF ({count})",
  "problems.filterWarnings": "\u8B66\u544A ({count})",
  "problems.noProblems": "\u5F53\u524D\u5DE5\u4F5C\u533A\u672A\u68C0\u6D4B\u5230\u95EE\u9898\u3002",
  "problems.noProblemsInFilter": "\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u4E0B\u672A\u68C0\u6D4B\u5230\u95EE\u9898\u3002",
  "problems.searchingReferences": "\u6B63\u5728\u641C\u7D22\u8BED\u4E49\u5F15\u7528...",
  "problems.noReferences": "\u672A\u627E\u5230\u8BE5\u7B26\u53F7\u7684\u5F15\u7528\u3002",
  "problems.referencesHint": "\u5C06\u5149\u6807\u653E\u5728\u7B26\u53F7\u4E0A\u5E76\u70B9\u51FB\u300C\u5F15\u7528\u300D(Shift+F12) \u67E5\u770B\u6240\u6709\u5F15\u7528\u4F4D\u7F6E\u3002",
  "problems.closePanel": "\u5173\u95ED\u9762\u677F",
  "problems.closePanelTitle": "\u5173\u95ED\u9762\u677F (Esc)",
  // Status bar
  "status.openGitDiff": "\u6253\u5F00 Git Diff",
  "status.noGitRepo": "\u975E Git \u4ED3\u5E93",
  "status.noGitRepoTitle": "\u5F53\u524D\u9879\u76EE\u76EE\u5F55\u672A\u521D\u59CB\u5316 Git \u4ED3\u5E93",
  "status.offline": "IDE \u79BB\u7EBF",
  "status.changed": "{count} \u4E2A\u53D8\u66F4",
  "status.lspDiagnosticsTitle": "LSP \u8BCA\u65AD\uFF1A{errors} \u4E2A\u9519\u8BEF\uFF0C{warnings} \u4E2A\u8B66\u544A",
  "status.search": "\u641C\u7D22",
  "status.searchTitle": "\u5728\u5DE5\u4F5C\u533A\u6587\u4EF6\u4E2D\u5168\u5C40\u641C\u7D22",
  "status.tools": "{count} \u6B21\u5DE5\u5177\u8C03\u7528",
  "status.toolsTitle": "\u5F53\u524D\u5DE5\u4F5C\u533A\u4F1A\u8BDD\u4E2D\u89C2\u6D4B\u5230\u7684 AI \u5DE5\u5177\u8C03\u7528\u6B21\u6570",
  "status.noGit": "\u975E Git \u4ED3\u5E93",
  // Editor Extensions Sidebar
  "extensions.title": "\u6269\u5C55",
  "extensions.enabledCount": "{enabled}/{total}",
  "extensions.refresh": "\u5237\u65B0\u6269\u5C55\u5217\u8868",
  "extensions.scopeLabel": "\u914D\u7F6E\u4F5C\u7528\u57DF",
  "extensions.scopeGlobal": "\u5168\u5C40",
  "extensions.scopeProject": "\u5F53\u524D\u9879\u76EE",
  "extensions.searchPlaceholder": "\u641C\u7D22\u7F16\u8F91\u5668\u6269\u5C55...",
  "extensions.searchAria": "\u641C\u7D22\u7F16\u8F91\u5668\u6269\u5C55",
  "extensions.clearFilter": "\u6E05\u7A7A\u7B5B\u9009",
  "extensions.filterAria": "\u6309\u5206\u7C7B\u7B5B\u9009\u6269\u5C55",
  "extensions.filterAll": "\u5168\u90E8",
  "extensions.filterRecommended": "\u63A8\u8350",
  "extensions.filterLsp": "\u8BED\u8A00\u670D\u52A1",
  "extensions.filterEditor": "\u7F16\u8F91\u589E\u5F3A",
  "extensions.filterVim": "Vim",
  "extensions.kindVim": "Vim",
  "extensions.vimInactiveNotice": "\u5F53\u524D\u5904\u4E8E\u6807\u51C6\u6A21\u5F0F\uFF0C\u6269\u5C55\u5C06\u5728\u5F00\u542F Vim \u6A21\u5F0F\u540E\u751F\u6548\u3002",
  "extensions.vimEnableAction": "\u5F00\u542F Vim",
  "editor.vimModeToggleTitle": "\u70B9\u51FB\u5207\u6362 Vim / Nvim \u952E\u4F4D\u6A21\u5F0F",
  "editor.vimModeOn": "Vim",
  "editor.vimModeOff": "Vim",
  "editorExtensions.items.vimRelativeNumbers.name": "\u6DF7\u5408\u76F8\u5BF9\u884C\u53F7",
  "editorExtensions.items.vimRelativeNumbers.description": "\u5F53\u524D\u884C\u663E\u793A\u7EDD\u5BF9\u884C\u53F7\uFF0C\u4E0A\u4E0B\u884C\u663E\u793A\u76F8\u5BF9\u8DDD\u79BB\uFF0C\u65B9\u4FBF 5j / 8k \u5FEB\u901F\u8DF3\u8F6C\u3002",
  "editorExtensions.items.vimFolding.name": "\u4EE3\u7801\u6298\u53E0\uFF08za / zc / zo / zM / zR\uFF09",
  "editorExtensions.items.vimFolding.description": "\u6865\u63A5 Monaco \u6298\u53E0\u547D\u4EE4\uFF0C\u652F\u6301\u5355\u5757\u3001\u9012\u5F52\uFF08zC / zO\uFF09\u4E0E\u5168\u6587\u4EF6\u6298\u53E0\u3002",
  "editorExtensions.items.vimComment.name": "\u4EE3\u7801\u6CE8\u91CA\u64CD\u4F5C\u7B26\uFF08gcc / gc\uFF09",
  "editorExtensions.items.vimComment.description": "Normal \u6A21\u5F0F\u6309 gcc \u6CE8\u91CA\u5F53\u524D\u884C\uFF0CVisual \u6A21\u5F0F\u6309 gc \u6CE8\u91CA\u9009\u533A\u3002",
  "editorExtensions.items.vimClipboard.name": '\u7CFB\u7EDF\u526A\u8D34\u677F\u5BC4\u5B58\u5668\uFF08"+ / "*\uFF09',
  "editorExtensions.items.vimClipboard.description": '\u901A\u8FC7 "+ \u548C "* \u5BC4\u5B58\u5668\u4E0E\u7CFB\u7EDF\u526A\u8D34\u677F\u540C\u6B65\u590D\u5236\u4E0E\u7C98\u8D34\u5185\u5BB9\u3002',
  "editorExtensions.settings.vimClipboardUnnamedplus.label": "\u9ED8\u8BA4\u76F4\u901A\u7CFB\u7EDF\u526A\u8D34\u677F\uFF08unnamedplus\uFF09",
  "editorExtensions.settings.vimClipboardUnnamedplus.description": "\u5F00\u542F\u540E\uFF0C\u5E38\u89C4\u590D\u5236\u548C\u7C98\u8D34\u4E5F\u76F4\u63A5\u4F7F\u7528\u7CFB\u7EDF\u526A\u8D34\u677F\u3002",
  "editorExtensions.items.vimTabNavigation.name": "\u6807\u7B7E\u9875\u5207\u6362\uFF08gt / gT\uFF09",
  "editorExtensions.items.vimTabNavigation.description": "\u5728\u4EE3\u7801\u5DE5\u4F5C\u53F0\u591A\u4E2A\u6253\u5F00\u7684\u6807\u7B7E\u9875\u4E4B\u95F4\u5411\u524D/\u5411\u540E\u5FAA\u73AF\u5207\u6362\u3002",
  "editorExtensions.items.vimEscapeClearSearch.name": "Esc \u6E05\u9664\u641C\u7D22\u9AD8\u4EAE",
  "editorExtensions.items.vimEscapeClearSearch.description": "Normal \u6A21\u5F0F\u4E0B\u6309 Esc \u81EA\u52A8\u6E05\u9664\u5F53\u524D\u641C\u7D22\u9AD8\u4EAE\uFF08:nohlsearch\uFF09\u3002",
  "editorExtensions.items.vimInsertEscape.name": "\u63D2\u5165\u6A21\u5F0F\u53CC\u952E\u9000\u51FA",
  "editorExtensions.items.vimInsertEscape.description": "\u5728 Insert \u6A21\u5F0F\u4E0B\u5FEB\u901F\u8FDE\u6309\u53CC\u952E\u9000\u51FA\u56DE Normal \u6A21\u5F0F\u3002",
  "editorExtensions.settings.vimInsertEscapeSequence.label": "\u53CC\u952E\u7EC4\u5408",
  "editorExtensions.settings.vimInsertEscapeSequence.description": "\u9009\u62E9 jk \u6216 jj \u4F5C\u4E3A\u9000\u51FA\u63D2\u5165\u6A21\u5F0F\u7684\u5FEB\u6377\u952E\u3002",
  "editorExtensions.items.vimCenterOnSearch.name": "\u641C\u7D22\u8DF3\u8F6C\u81EA\u52A8\u5C45\u4E2D\uFF08n / N\uFF09",
  "editorExtensions.items.vimCenterOnSearch.description": "\u4F7F\u7528 n / N \u8DF3\u8F6C\u5339\u914D\u9879\u540E\u81EA\u52A8\u5C06\u5149\u6807\u6240\u5728\u884C\u5C45\u4E2D\u663E\u793A\u3002",
  "editorExtensions.items.vimMoveAndIndent.name": "Visual \u79FB\u52A8\u884C\u4E0E\u7F29\u8FDB\uFF08J / K / < / >\uFF09",
  "editorExtensions.items.vimMoveAndIndent.description": "Visual \u6A21\u5F0F\u4E0B\u7528 J / K \u4E0A\u4E0B\u79FB\u52A8\u9009\u4E2D\u884C\uFF0C\u7528 > / < \u8C03\u6574\u7F29\u8FDB\u3002",
  "editorExtensions.items.vimDiagnosticNav.name": "\u8BCA\u65AD\u8DF3\u8F6C\uFF08[d / ]d\uFF09",
  "editorExtensions.items.vimDiagnosticNav.description": "Normal \u6A21\u5F0F\u4E0B\u7528 [d / ]d \u8DF3\u8F6C\u5230\u4E0A\u4E00\u6761\u6216\u4E0B\u4E00\u6761\u8BCA\u65AD\u95EE\u9898\u3002",
  "editorExtensions.items.vimCheatsheet.name": "Vim \u5FEB\u6377\u952E\u5E2E\u52A9\u9762\u677F\uFF08g? / <Space>?\uFF09",
  "editorExtensions.items.vimCheatsheet.description": "\u6309\u5206\u7C7B\u5B9E\u65F6\u5C55\u793A\u5F53\u524D\u5DF2\u542F\u7528 Vim \u6269\u5C55\u7684\u6240\u6709\u5FEB\u6377\u952E\u8BF4\u660E\uFF0C\u652F\u6301\u641C\u7D22\u67E5\u8BE2\u3002",
  "editor.vimCheatsheetTriggerTitle": "\u67E5\u770B\u5DF2\u542F\u7528 Vim \u5FEB\u6377\u952E\u5E2E\u52A9\uFF08g? / <Space>?\uFF09",
  "vimCheatsheet.title": "Vim \u5FEB\u6377\u952E\u5E2E\u52A9",
  "vimCheatsheet.activeCount": "\u5DF2\u542F\u7528 {enabled}/{total} \u9879 Vim \u6269\u5C55",
  "vimCheatsheet.manageExtensions": "\u7BA1\u7406 Vim \u6269\u5C55",
  "vimCheatsheet.close": "\u5173\u95ED",
  "vimCheatsheet.searchPlaceholder": "\u641C\u7D22\u6309\u952E\u6216\u529F\u80FD\uFF08\u5982 za\u3001gcc\u3001\u6298\u53E0\u3001\u5F15\u7528\uFF09...",
  "vimCheatsheet.showDisabled": "\u663E\u793A\u672A\u542F\u7528\u9879",
  "vimCheatsheet.categoriesAria": "\u6309\u5206\u7C7B\u7B5B\u9009 Vim \u5FEB\u6377\u952E",
  "vimCheatsheet.categoryAll": "\u5168\u90E8",
  "vimCheatsheet.empty": "\u6CA1\u6709\u5339\u914D\u7684 Vim \u5FEB\u6377\u952E\u3002",
  "vimCheatsheet.disabledTag": "\u672A\u542F\u7528",
  "extensions.loading": "\u6B63\u5728\u52A0\u8F7D\u6269\u5C55...",
  "extensions.loadError": "\u52A0\u8F7D\u7F16\u8F91\u5668\u6269\u5C55\u5931\u8D25\u3002",
  "extensions.retry": "\u91CD\u8BD5",
  "extensions.unavailable": "\u5F53\u524D\u5BBF\u4E3B\u672A\u542F\u7528\u7F16\u8F91\u5668\u6269\u5C55\u670D\u52A1\u3002",
  "extensions.emptyFilter": "\u6CA1\u6709\u7B26\u5408\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u7684\u6269\u5C55\u3002",
  "extensions.recommendedBadge": "\u63A8\u8350",
  "extensions.projectOverrideBadge": "\u9879\u76EE\u8986\u76D6",
  "extensions.kindLsp": "LSP",
  "extensions.kindFeature": "\u589E\u5F3A",
  "extensions.kindSnippets": "\u7247\u6BB5",
  "extensions.kindFormatter": "\u683C\u5F0F\u5316",
  "extensions.kindSchema": "\u89C4\u8303",
  "extensions.statusActive": "\u5DF2\u542F\u7528",
  "extensions.statusRunning": "\u8FD0\u884C\u4E2D",
  "extensions.statusStarting": "\u542F\u52A8\u4E2D",
  "extensions.statusIdle": "\u5C31\u7EEA",
  "extensions.statusMissingBinary": "\u7F3A\u5C11\u53EF\u6267\u884C\u6587\u4EF6",
  "extensions.statusError": "\u5F02\u5E38",
  "extensions.statusDisabled": "\u5DF2\u505C\u7528",
  "extensions.restart": "\u91CD\u542F",
  "extensions.restarted": "\u5DF2\u91CD\u542F\u8BED\u8A00\u670D\u52A1\u5668",
  "extensions.actionFailed": "\u66F4\u65B0\u6269\u5C55\u72B6\u6001\u5931\u8D25",
  "extensions.overrideAria": "{name} \u7684\u9879\u76EE\u7EA7\u8986\u76D6\u8BBE\u7F6E",
  "extensions.overrideInherit": "\u7EE7\u627F\u5168\u5C40",
  "extensions.overrideOn": "\u542F\u7528",
  "extensions.overrideOff": "\u7981\u7528",
  "extensions.install": "\u5B89\u88C5",
  "extensions.installing": "\u5B89\u88C5\u4E2D\u2026",
  "extensions.statusNotInstalled": "\u672A\u5B89\u88C5",
  "extensions.installingProgress": "\u6B63\u5728\u4E0B\u8F7D\u5E76\u6821\u9A8C\u2026",
  "extensions.installedToast": "\u5DF2\u5B89\u88C5 {name}",
  "extensions.uninstall": "\u5378\u8F7D",
  "extensions.confirmUninstall": "\u786E\u8BA4\u5378\u8F7D",
  "extensions.cancel": "\u53D6\u6D88",
  "extensions.copy": "\u590D\u5236",
  "extensions.copied": "\u5DF2\u590D\u5236",
  "extensions.copyInstallCmd": "\u590D\u5236\u5B89\u88C5\u547D\u4EE4",
  "extensions.redetect": "\u91CD\u65B0\u68C0\u6D4B",
  "extensions.redetectTitle": "\u91CD\u65B0\u68C0\u6D4B\u672C\u673A\u8FD0\u884C\u65F6\u5E76\u70ED\u542F\u8BED\u8A00\u670D\u52A1",
  "extensions.sourceWorkspace": "\u5DE5\u4F5C\u533A",
  "extensions.sourceManaged": "\u6258\u7BA1",
  "extensions.sourceSystemPath": "\u7CFB\u7EDF",
  "extensions.settings": "\u8BBE\u7F6E",
  "extensions.save": "\u4FDD\u5B58",
  "editorExtensions.items.tailwindcss.name": "Tailwind CSS \u8BED\u8A00\u670D\u52A1",
  "editorExtensions.items.tailwindcss.description": "\u63D0\u4F9B Tailwind CSS \u7C7B\u540D\u8865\u5168\u3001\u60AC\u505C\u9884\u89C8\u53CA v3/v4 \u6307\u4EE4\u652F\u6301\u3002",
  "editorExtensions.settings.registryMode.label": "\u955C\u50CF\u6E90\u6A21\u5F0F",
  "editorExtensions.settings.registryMode.description": "\u96F6 npm \u6258\u7BA1\u5B89\u88C5\u4F7F\u7528\u7684\u5305\u4ED3\u5E93\u6E90\u7B56\u7565\u3002",
  "editorExtensions.settings.customRegistryUrl.label": "\u81EA\u5B9A\u4E49\u955C\u50CF\u5730\u5740",
  "editorExtensions.settings.customRegistryUrl.description": "\u5F53\u955C\u50CF\u6E90\u6A21\u5F0F\u8BBE\u4E3A custom \u65F6\u4F7F\u7528\u7684\u5305\u4ED3\u5E93\u5730\u5740\u3002",
  "editorExtensions.settings.tailwindConfigFile.label": "Tailwind \u5165\u53E3 / \u914D\u7F6E\u6587\u4EF6\u8DEF\u5F84",
  "editorExtensions.settings.tailwindConfigFile.description": "Tailwind v4 \u4E3B CSS \u5165\u53E3\uFF08\u5982 frontend/src/styles.css\uFF09\u6216 v3 \u914D\u7F6E\u6587\u4EF6\u76F8\u5BF9\u8DEF\u5F84\uFF0C\u7559\u7A7A\u81EA\u52A8\u63A2\u6D4B\u3002",
  "editorExtensions.settings.tailwindClassFunctions.label": "\u7C7B\u540D\u8F85\u52A9\u51FD\u6570\u5217\u8868",
  "editorExtensions.settings.tailwindClassFunctions.description": "\u9017\u53F7\u5206\u9694\u7684\u7C7B\u540D\u62FC\u63A5\u51FD\u6570\u540D\uFF08\u5982 cn, clsx, cva, twMerge\uFF09\uFF0C\u7528\u4E8E\u89E6\u53D1\u8865\u5168\u4E0E\u9884\u89C8\u3002",
  "editorExtensions.settings.emmetTriggerOnTab.label": "Tab \u952E\u76F4\u63A5\u5C55\u5F00\u7F29\u5199",
  "editorExtensions.settings.emmetTriggerOnTab.description": "\u5728\u65E0\u9009\u533A\u4E14\u8865\u5168\u5F39\u7A97\u672A\u6253\u5F00\u65F6\uFF0C\u6309 Tab \u952E\u76F4\u63A5\u5C55\u5F00 Emmet \u7F29\u5199\u3002",
  "editorExtensions.settings.emmetShowSuggestions.label": "\u5728\u8865\u5168\u5F39\u7A97\u4E2D\u663E\u793A\u7F29\u5199\u5EFA\u8BAE",
  "editorExtensions.settings.emmetShowSuggestions.description": "\u5728\u81EA\u52A8\u8865\u5168\u5217\u8868\u4E2D\u5C55\u793A Emmet \u7F29\u5199\u5019\u9009\u9879\u4E0E\u5C55\u5F00\u9884\u89C8\u3002",
  "editorExtensions.settings.formatOnSave.label": "\u4FDD\u5B58\u65F6\u81EA\u52A8\u683C\u5F0F\u5316\uFF08Format on Save\uFF09",
  "editorExtensions.settings.formatOnSave.description": "\u6309 Cmd/Ctrl+S \u4FDD\u5B58\u524D\u81EA\u52A8\u6267\u884C\u683C\u5F0F\u5316\uFF082.5s \u8D85\u65F6\u4FDD\u62A4\uFF0C\u4E0D\u963B\u585E\u4FDD\u5B58\uFF09\u3002",
  "editorExtensions.settings.emmetDefaultLang.label": "HTML \u9ED8\u8BA4\u8BED\u8A00\u5C5E\u6027\uFF08lang\uFF09",
  "editorExtensions.settings.emmetDefaultLang.description": "\u5C55\u5F00 HTML \u6A21\u677F\uFF08!\uFF09\u65F6\u9ED8\u8BA4\u5199\u5165\u7684 lang \u5C5E\u6027\u503C\uFF0C\u4F8B\u5982 en \u6216 zh-CN\u3002",
  "editorExtensions.settings.tsEngine.label": "\u8BED\u8A00\u670D\u52A1\u5F15\u64CE",
  "editorExtensions.settings.tsEngine.description": "auto \u4F18\u5148\u4F7F\u7528\u6258\u7BA1/\u5DE5\u4F5C\u533A TSServer\uFF08\u5B8C\u6574 VS Code Quick Fix \u4E0E\u91CD\u6784\uFF09\uFF0C\u672A\u5B89\u88C5\u65F6\u81EA\u52A8\u56DE\u9000\u81F3\u5185\u7F6E TS7 Native\u3002",
  "editorExtensions.items.typescript.name": "TypeScript / JavaScript \u8BED\u8A00\u670D\u52A1",
  "editorExtensions.items.typescript.description": "\u4E3A TS/JS \u63D0\u4F9B\u5B9E\u65F6\u8BCA\u65AD\u3001\u8865\u5168\u3001\u60AC\u505C\u5BFC\u822A\u53CA\u4E00\u952E\u5B89\u88C5\u7684\u5B8C\u6574 VS Code Quick Fix \u4E0E\u91CD\u6784\u80FD\u529B\u3002",
  "editorExtensions.items.python.name": "Python \u8BED\u8A00\u670D\u52A1",
  "editorExtensions.items.python.description": "\u4E3A Python \u9879\u76EE\u63D0\u4F9B\u9759\u6001\u68C0\u67E5\u3001\u8865\u5168\u4E0E\u8DF3\u8F6C\u5B9A\u4E49\u3002",
  "editorExtensions.items.go.name": "Go \u8BED\u8A00\u670D\u52A1 (gopls)",
  "editorExtensions.items.go.description": "\u4E3A Go \u6A21\u5757\u63D0\u4F9B\u7C7B\u578B\u68C0\u67E5\u3001\u8865\u5168\u4E0E\u5F15\u7528\u67E5\u627E\u3002",
  "editorExtensions.items.rust.name": "Rust \u8BED\u8A00\u670D\u52A1 (rust-analyzer)",
  "editorExtensions.items.rust.description": "\u4E3A Cargo \u5DE5\u7A0B\u63D0\u4F9B\u8BED\u4E49\u8BCA\u65AD\u3001\u8865\u5168\u4E0E\u5B9A\u4E49\u5BFC\u822A\u3002",
  "editorExtensions.items.ruffLsp.name": "Ruff Python \u8BED\u8A00\u670D\u52A1 (ruff server)",
  "editorExtensions.items.ruffLsp.description": "\u57FA\u4E8E Astral \u5B98\u65B9 Ruff \u63D0\u4F9B\u6781\u901F Python Lint \u8BCA\u65AD\u3001Quick Fix \u4E0E\u81EA\u52A8\u6574\u7406\u5BFC\u5165\u3002",
  "editorExtensions.items.htmlLsp.name": "HTML \u8BED\u8A00\u670D\u52A1 (vscode-html-language-server)",
  "editorExtensions.items.htmlLsp.description": "\u57FA\u4E8E VS Code \u5B98\u65B9 HTML \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E\u7ED3\u6784\u6821\u9A8C\u3002",
  "editorExtensions.items.cssLsp.name": "CSS/SCSS/Less \u8BED\u8A00\u670D\u52A1 (vscode-css-language-server)",
  "editorExtensions.items.cssLsp.description": "\u57FA\u4E8E VS Code \u5B98\u65B9 CSS/SCSS/Less \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B\u8BCA\u65AD\u3001\u8865\u5168\u3001\u8272\u5757\u4E0E\u5FEB\u901F\u4FEE\u590D\u3002",
  "editorExtensions.items.jsonLsp.name": "JSON \u8BED\u8A00\u670D\u52A1 (vscode-json-language-server)",
  "editorExtensions.items.jsonLsp.description": "\u57FA\u4E8E VS Code \u5B98\u65B9 JSON/JSONC \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B Schema \u6821\u9A8C\u3001\u60AC\u505C\u63D0\u793A\u4E0E\u8865\u5168\u3002",
  "editorExtensions.items.yamlLsp.name": "YAML \u8BED\u8A00\u670D\u52A1 (yaml-language-server)",
  "editorExtensions.items.yamlLsp.description": "\u57FA\u4E8E Red Hat \u5B98\u65B9 YAML \u8BED\u8A00\u670D\u52A1\u63D0\u4F9B SchemaStore \u6821\u9A8C\u3001\u8865\u5168\u4E0E\u5FEB\u901F\u4FEE\u590D\u3002",
  "editorExtensions.items.clangd.name": "C/C++ \u8BED\u8A00\u670D\u52A1 (clangd)",
  "editorExtensions.items.clangd.description": "\u57FA\u4E8E LLVM \u5B98\u65B9 clangd \u63D0\u4F9B clang-tidy \u8BCA\u65AD\u3001Quick Fix \u4E0E\u5934\u6587\u4EF6\u81EA\u52A8\u63D2\u5165\u3002",
  "editorExtensions.items.javaLsp.name": "Java \u8BED\u8A00\u670D\u52A1 (Eclipse JDT LS)",
  "editorExtensions.items.javaLsp.description": "\u57FA\u4E8E Eclipse \u5B98\u65B9 JDT \u8BED\u8A00\u670D\u52A1\u4E3A Maven / Gradle \u5DE5\u7A0B\u63D0\u4F9B\u5B8C\u6574\u8BED\u4E49\u5206\u6790\u4E0E\u91CD\u6784\u3002",
  "editorExtensions.items.vueLsp.name": "Vue \u8BED\u8A00\u670D\u52A1 (@vue/language-server 2.2)",
  "editorExtensions.items.vueLsp.description": "Vue \u5B98\u65B9\u5355\u8FDB\u7A0B\u6A21\u5F0F\u8BED\u8A00\u670D\u52A1\uFF0C\u63D0\u4F9B SFC \u6A21\u677F\u3001\u811A\u672C\u4E0E TypeScript \u8865\u5168\u4E0E\u8BCA\u65AD\u3002",
  "editorExtensions.items.svelteLsp.name": "Svelte \u8BED\u8A00\u670D\u52A1 (svelte-language-server)",
  "editorExtensions.items.svelteLsp.description": "Svelte \u5B98\u65B9\u7EC4\u4EF6\u8BCA\u65AD\u3001\u8865\u5168\u4E0E TypeScript \u8DF3\u8F6C\u652F\u6301\u3002",
  "editorExtensions.items.zigLsp.name": "Zig \u8BED\u8A00\u670D\u52A1 (zls)",
  "editorExtensions.items.zigLsp.description": "Zig \u8BED\u8A00\u670D\u52A1\u5668\uFF0C\u652F\u6301\u8BED\u4E49\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E build.zig \u5DE5\u7A0B\u89E3\u6790\u3002",
  "editorExtensions.items.tomlLsp.name": "TOML \u8BED\u8A00\u670D\u52A1 (Taplo)",
  "editorExtensions.items.tomlLsp.description": "\u4E3A Cargo.toml\u3001pyproject.toml \u7B49 TOML \u914D\u7F6E\u63D0\u4F9B Schema \u6821\u9A8C\u4E0E\u667A\u80FD\u8865\u5168\u3002",
  "editorExtensions.items.luaLsp.name": "Lua \u8BED\u8A00\u670D\u52A1 (lua-language-server)",
  "editorExtensions.items.luaLsp.description": "LuaLS \u9759\u6001\u5206\u6790\u3001\u7C7B\u578B\u6CE8\u89E3\u8865\u5168\u4E0E\u5DE5\u4F5C\u533A\u7B26\u53F7\u5BFC\u822A\u3002",
  "editorExtensions.items.prismaLsp.name": "Prisma \u8BED\u8A00\u670D\u52A1 (@prisma/language-server)",
  "editorExtensions.items.prismaLsp.description": "\u4E3A Prisma \u6570\u636E\u6A21\u578B\u6587\u4EF6\u63D0\u4F9B Schema \u6821\u9A8C\u3001\u6A21\u578B\u8865\u5168\u4E0E\u683C\u5F0F\u5316\u652F\u6301\u3002",
  "editorExtensions.items.bashLsp.name": "Bash / Shell \u8BED\u8A00\u670D\u52A1 (bash-language-server)",
  "editorExtensions.items.bashLsp.description": "\u4E3A Bash \u4E0E POSIX Shell \u811A\u672C\u63D0\u4F9B\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E\u8BED\u6CD5\u8BCA\u65AD\u3002",
  "editorExtensions.items.dockerfileLsp.name": "Dockerfile \u8BED\u8A00\u670D\u52A1",
  "editorExtensions.items.dockerfileLsp.description": "\u4E3A Dockerfile / Containerfile \u63D0\u4F9B\u6307\u4EE4\u8865\u5168\u3001\u60AC\u505C\u6587\u6863\u4E0E\u6700\u4F73\u5B9E\u8DF5\u68C0\u67E5\u3002",
  "editorExtensions.items.markdownLsp.name": "Markdown \u8BED\u8A00\u670D\u52A1 (Marksman)",
  "editorExtensions.items.markdownLsp.description": "\u4E3A Markdown \u6587\u6863\u63D0\u4F9B\u6807\u9898\u5F15\u7528\u3001\u94FE\u63A5\u8DF3\u8F6C\u4E0E\u8DE8\u6587\u6863\u7B26\u53F7\u8BCA\u65AD\u3002",
  "editorExtensions.items.kotlinLsp.name": "Kotlin \u8BED\u8A00\u670D\u52A1 (kotlin-language-server)",
  "editorExtensions.items.kotlinLsp.description": "\u4E3A Gradle \u4E0E Maven Kotlin \u5DE5\u7A0B\u63D0\u4F9B\u8BCA\u65AD\u3001\u8865\u5168\u4E0E\u8DF3\u8F6C\uFF08\u9700\u672C\u673A JDK 17+\uFF09\u3002",
  "editorExtensions.items.emmet.name": "Emmet \u7F29\u5199\u5C55\u5F00",
  "editorExtensions.items.emmet.description": "\u652F\u6301 HTML\u3001JSX/TSX\uFF08\u81EA\u52A8 className\uFF09\u4E0E CSS \u7F29\u5199\u5FEB\u901F\u5C55\u5F00\u3002",
  "editorExtensions.items.jsxAutoClose.name": "JSX / HTML \u6807\u7B7E\u81EA\u52A8\u95ED\u5408",
  "editorExtensions.items.jsxAutoClose.description": "\u8F93\u5165 > \u65F6\u81EA\u52A8\u8865\u5168\u95ED\u5408\u6807\u7B7E\uFF0C\u81EA\u52A8\u8DF3\u8FC7\u7A7A\u6807\u7B7E\u4E0E TS \u6CDB\u578B\u3002",
  "editorExtensions.items.reactSnippets.name": "React & TypeScript \u4EE3\u7801\u7247\u6BB5",
  "editorExtensions.items.reactSnippets.description": "\u5185\u7F6E\u5E38\u7528 React \u7EC4\u4EF6\u3001Hooks \u4E0E TypeScript \u6A21\u677F\u7247\u6BB5\u3002",
  "editorExtensions.items.prettier.name": "Prettier \u4EE3\u7801\u683C\u5F0F\u5316",
  "editorExtensions.items.prettier.description": "\u4F7F\u7528\u5DE5\u4F5C\u533A\u6216\u6258\u7BA1 Prettier \u683C\u5F0F\u5316 Markdown/MDX\u3001JSON/JSONC\u3001YAML\u3001TS/JS\u3001CSS/SCSS/LESS\u3001HTML \u4E0E GraphQL\u3002",
  "editorExtensions.items.biome.name": "Biome \u4EE3\u7801\u683C\u5F0F\u5316",
  "editorExtensions.items.biome.description": "\u4F7F\u7528\u5DE5\u4F5C\u533A\u3001\u6258\u7BA1\u6216\u672C\u673A Biome \u9AD8\u901F\u683C\u5F0F\u5316 TS/JS\u3001JSON/JSONC \u4E0E CSS\u3002",
  "editorExtensions.items.ruff.name": "Ruff Python \u683C\u5F0F\u5316",
  "editorExtensions.items.ruff.description": "\u4F7F\u7528\u672C\u673A Ruff\uFF08ruff format\uFF09\u9AD8\u901F\u683C\u5F0F\u5316 Python \u4EE3\u7801\uFF0C\u517C\u5BB9 Black \u89C4\u8303\u3002",
  "editorExtensions.items.gofmt.name": "Go \u683C\u5F0F\u5316 (gofmt)",
  "editorExtensions.items.gofmt.description": "\u4F7F\u7528 Go \u5B98\u65B9\u5DE5\u5177\u94FE gofmt \u683C\u5F0F\u5316 Go \u6E90\u7801\u3002",
  "editorExtensions.items.rustfmt.name": "Rust \u683C\u5F0F\u5316 (rustfmt)",
  "editorExtensions.items.rustfmt.description": "\u4F7F\u7528 Rust \u5B98\u65B9 rustfmt \u683C\u5F0F\u5316 Rust \u6E90\u7801\uFF08\u81EA\u52A8\u9075\u5FAA rustfmt.toml\uFF09\u3002",
  "editorExtensions.items.taplo.name": "Taplo TOML \u683C\u5F0F\u5316",
  "editorExtensions.items.taplo.description": "\u4F7F\u7528\u6258\u7BA1\u6216\u672C\u673A Taplo \u683C\u5F0F\u5316 Cargo.toml\u3001pyproject.toml \u7B49 TOML \u914D\u7F6E\u6587\u4EF6\u3002",
  "editorExtensions.items.shfmt.name": "Shell \u811A\u672C\u683C\u5F0F\u5316 (shfmt)",
  "editorExtensions.items.shfmt.description": "\u4F7F\u7528\u672C\u673A shfmt \u683C\u5F0F\u5316 Bash / Zsh / POSIX Shell \u811A\u672C\u3002",
  "editorExtensions.items.pathIntellisense.name": "\u76F8\u5BF9\u8DEF\u5F84\u667A\u80FD\u8865\u5168",
  "editorExtensions.items.pathIntellisense.description": "\u5728 import/\u8DEF\u5F84\u5B57\u7B26\u4E32\u5185\u8F93\u5165 ./ \u6216 ../ \u65F6\u81EA\u52A8\u8865\u5168\u5DE5\u4F5C\u533A\u6587\u4EF6\u4E0E\u76EE\u5F55\u3002",
  "editorExtensions.items.todoHighlight.name": "TODO / FIXME \u6CE8\u91CA\u9AD8\u4EAE",
  "editorExtensions.items.todoHighlight.description": "\u4EE5\u8BED\u4E49\u4E3B\u9898\u8272\u5F31\u9AD8\u4EAE TODO\u3001FIXME\u3001BUG\u3001HACK \u4E0E NOTE \u6CE8\u91CA\u6807\u8BB0\u3002",
  "editorExtensions.items.jsonSchemas.name": "\u5185\u7F6E\u79BB\u7EBF JSON Schema",
  "editorExtensions.items.jsonSchemas.description": "\u4E3A package.json\u3001tsconfig.json \u4E0E atelier-plugin.json \u63D0\u4F9B\u79BB\u7EBF\u5B57\u6BB5\u8865\u5168\u4E0E\u6821\u9A8C\u3002",
  "editorExtensions.items.inlineGitBlame.name": "\u884C\u5C3E Git Blame \u5F31\u63D0\u793A",
  "editorExtensions.items.inlineGitBlame.description": "\u5728\u5F53\u524D\u5149\u6807\u884C\u5C3E\u4EE5\u514B\u5236\u5F31\u8272\u8C03\u5C55\u793A\u6700\u8FD1\u63D0\u4EA4\u8005\u3001\u76F8\u5BF9\u65F6\u95F4\u4E0E\u63D0\u4EA4\u6458\u8981\u3002",
  // 语言模式切换与自定义本地 stdio LSP
  "editor.languageModeTitle": "\u5207\u6362\u5F53\u524D\u6587\u4EF6\u8BED\u8A00\u6A21\u5F0F",
  "editor.languageSearchPlaceholder": "\u641C\u7D22\u8BED\u8A00\u6A21\u5F0F...",
  "editor.languageAutoDetect": "\u81EA\u52A8\u8BC6\u522B\uFF08\u91CD\u7F6E\uFF09",
  "editor.languageAssociatePattern": "\u5C06 {pattern} \u9ED8\u8BA4\u5173\u8054\u4E3A {lang}",
  "editor.languageClearAssociation": "\u6E05\u9664 {pattern} \u7684\u9ED8\u8BA4\u5173\u8054\uFF08{lang}\uFF09",
  "editor.languageAssociationSaved": "\u5DF2\u5C06 {pattern} \u9ED8\u8BA4\u5173\u8054\u4E3A {lang}",
  "editor.languageAssociationCleared": "\u5DF2\u6E05\u9664 {pattern} \u7684\u9ED8\u8BA4\u5173\u8054",
  "extensions.addCustomLsp": "\u6DFB\u52A0\u81EA\u5B9A\u4E49 LSP",
  "extensions.customBadge": "\u81EA\u5B9A\u4E49",
  "extensions.edit": "\u7F16\u8F91",
  "extensions.delete": "\u5220\u9664",
  "extensions.confirmDelete": "\u786E\u8BA4\u5220\u9664",
  "extensions.logs": "\u65E5\u5FD7",
  "customLsp.addTitle": "\u6DFB\u52A0\u81EA\u5B9A\u4E49\u672C\u5730 stdio LSP",
  "customLsp.editTitle": "\u7F16\u8F91\u81EA\u5B9A\u4E49\u672C\u5730 stdio LSP",
  "customLsp.modeLabel": "\u914D\u7F6E\u6A21\u5F0F",
  "customLsp.modeForm": "\u8868\u5355",
  "customLsp.modeJson": "JSON",
  "customLsp.presetPlaceholder": "\u4ECE 17 \u4E2A\u9884\u8BBE\u5FEB\u901F\u586B\u5145\uFF08Terraform\u3001Zig\u3001Ruby\u3001Gleam...\uFF09",
  "customLsp.presetNoMatch": "\u672A\u627E\u5230\u5339\u914D\u7684\u9884\u8BBE\u6216\u8BED\u8A00\u3002",
  "customLsp.fieldId": "\u670D\u52A1 ID\uFF08\u9700\u4EE5 custom. \u5F00\u5934\uFF09",
  "customLsp.fieldName": "\u663E\u793A\u540D\u79F0",
  "customLsp.fieldCommand": "\u53EF\u6267\u884C\u547D\u4EE4\uFF08PATH \u547D\u4EE4\u540D\u6216\u7EDD\u5BF9\u8DEF\u5F84\uFF09",
  "customLsp.fieldArgs": "\u542F\u52A8\u53C2\u6570\uFF08\u7A7A\u683C\u5206\u9694\uFF09",
  "customLsp.fieldLanguageId": "LSP \u8BED\u8A00\u6807\u8BC6\uFF08languageId\uFF09",
  "customLsp.fieldExtensions": "\u6587\u4EF6\u540E\u7F00\uFF08\u5982 .tf, .tfvars\uFF09",
  "customLsp.fieldFilenames": "\u7CBE\u786E\u6587\u4EF6\u540D\uFF08\u53EF\u9009\uFF0C\u5982 Justfile\uFF09",
  "customLsp.fieldRootMarkers": "\u9879\u76EE\u6839\u6807\u8BB0\uFF08\u5982 .git, Cargo.toml\uFF09",
  "customLsp.fieldRequireRootMarker": "\u4EC5\u5728\u547D\u4E2D\u6839\u6807\u8BB0\u76EE\u5F55\u65F6\u542F\u52A8",
  "customLsp.builtinCoexistHint": "\u5F53\u524D\u8BED\u8A00\u5DF2\u6709\u5185\u7F6E LSP\uFF0C\u81EA\u5B9A\u4E49 LSP \u5C06\u4EE5\u66F4\u9AD8\u4F18\u5148\u7EA7\uFF08150\uFF09\u5171\u5B58\u8FD0\u884C\uFF1B\u5982\u9700\u72EC\u5360\u7ED3\u679C\u53EF\u5173\u95ED\u5185\u7F6E\u9879\u3002",
  "customLsp.testBtn": "\u6D4B\u8BD5\u8FDE\u63A5",
  "customLsp.testing": "\u6D4B\u8BD5\u4E2D...",
  "customLsp.saving": "\u4FDD\u5B58\u4E2D...",
  "customLsp.testSuccess": "LSP \u63E1\u624B\u6210\u529F",
  "customLsp.testFailed": "LSP \u63E1\u624B\u5931\u8D25",
  "customLsp.errInvalidId": "ID \u5FC5\u987B\u4EE5 custom. \u5F00\u5934\uFF0C\u540E\u63A5\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u70B9\u3001\u4E0B\u5212\u7EBF\u6216\u8FDE\u5B57\u7B26\u3002",
  "customLsp.errRequiredFields": "\u663E\u793A\u540D\u79F0\u3001\u8BED\u8A00\u6807\u8BC6\u4E0E\u53EF\u6267\u884C\u547D\u4EE4\u4E3A\u5FC5\u586B\u9879\u3002",
  "customLsp.errExtensionsRequired": "\u8BF7\u81F3\u5C11\u586B\u5199\u4E00\u4E2A\u6587\u4EF6\u540E\u7F00\u6216\u7CBE\u786E\u6587\u4EF6\u540D\u3002",
  "customLsp.errInvalidJson": "JSON \u914D\u7F6E\u683C\u5F0F\u65E0\u6548\u3002",
  "customLsp.logsTitle": "LSP \u65E5\u5FD7 \u2014 {name}",
  "customLsp.logsLoading": "\u6B63\u5728\u52A0\u8F7D\u65E5\u5FD7...",
  "customLsp.logsEmpty": "\u6682\u672A\u6355\u83B7\u5230 stderr \u6216\u534F\u8BAE\u65E5\u5FD7\u3002"
};
var PLUGIN_I18N_DICTIONARIES = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES
};
function formatPluginMessage(locale, key, params) {
  const template = PLUGIN_I18N_DICTIONARIES[locale][key] ?? EN_MESSAGES[key];
  if (!params) return template;
  return template.replace(
    /\{([a-zA-Z0-9_]+)\}/gu,
    (_match, name) => params[name] !== void 0 ? String(params[name]) : `{${name}}`
  );
}
var localeListeners = /* @__PURE__ */ new Set();
var currentLocale = resolvePluginLocale();
var langObserver = null;
function ensureLangObserver() {
  if (langObserver || typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return;
  }
  currentLocale = resolvePluginLocale();
  langObserver = new MutationObserver(() => {
    const next = resolvePluginLocale();
    if (next !== currentLocale) {
      currentLocale = next;
      for (const listener of localeListeners) {
        try {
          listener();
        } catch {
        }
      }
    }
  });
  langObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["lang"]
  });
}
function subscribeLocale(listener) {
  ensureLangObserver();
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
    if (localeListeners.size === 0 && langObserver) {
      langObserver.disconnect();
      langObserver = null;
    }
  };
}
function getLocaleSnapshot() {
  return currentLocale;
}
function usePluginI18n() {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, () => "en");
  const t = useCallback(
    (key, params) => formatPluginMessage(locale, key, params),
    [locale]
  );
  return { locale, t };
}

// node_modules/lucide-react/dist/esm/createLucideIcon.mjs
import { forwardRef as forwardRef2, createElement as createElement3 } from "react";

// node_modules/lucide-react/dist/esm/shared/src/utils/toKebabCase.mjs
var toKebabCase = (string) => string?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

// node_modules/lucide-react/dist/esm/shared/src/utils/toLucideIconData.mjs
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

// node_modules/lucide-react/dist/esm/shared/src/utils/toCamelCase.mjs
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

// node_modules/lucide-react/dist/esm/shared/src/utils/toPascalCase.mjs
var toPascalCase = (string) => {
  const camelCase = toCamelCase(string);
  return camelCase.charAt(0).toUpperCase() + camelCase.slice(1);
};

// node_modules/lucide-react/dist/esm/Icon.mjs
import { forwardRef, createElement as createElement2 } from "react";

// node_modules/lucide-react/dist/esm/shared/src/utils/mergeClasses.mjs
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

// node_modules/lucide-react/dist/esm/shared/src/build/defaultAttributes.mjs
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

// node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconNode.mjs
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

// node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconForReact.mjs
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

// node_modules/lucide-react/dist/esm/shared/src/utils/hasA11yProp.mjs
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

// node_modules/lucide-react/dist/esm/context.mjs
import { createContext, useContext, useMemo, createElement } from "react";
var LucideContext = createContext({});
var useLucideContext = () => useContext(LucideContext);

// node_modules/lucide-react/dist/esm/Icon.mjs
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

// node_modules/lucide-react/dist/esm/createLucideIcon.mjs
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

// node_modules/lucide-react/dist/esm/icons/arrow-down-0-1.mjs
var __iconData = {
  name: "arrow-down-0-1",
  size: 24,
  node: [
    ["path", { d: "m3 16 4 4 4-4", key: "1co6wj" }],
    ["path", { d: "M7 20V4", key: "1yoxec" }],
    ["rect", { x: "15", y: "4", width: "4", height: "6", ry: "2", key: "1bwicg" }],
    ["path", { d: "M17 20v-6h-2", key: "1qp1so" }],
    ["path", { d: "M15 20h4", key: "1j968p" }]
  ],
  aliases: ["arrow-down-01"]
};
__iconData.node;
var ArrowDown01 = createLucideIcon(__iconData);

// node_modules/lucide-react/dist/esm/icons/arrow-down-a-z.mjs
var __iconData2 = {
  name: "arrow-down-a-z",
  size: 24,
  node: [
    ["path", { d: "m3 16 4 4 4-4", key: "1co6wj" }],
    ["path", { d: "M7 20V4", key: "1yoxec" }],
    ["path", { d: "M20 8h-5", key: "1vsyxs" }],
    ["path", { d: "M15 10V6.5a2.5 2.5 0 0 1 5 0V10", key: "ag13bf" }],
    ["path", { d: "M15 14h5l-5 6h5", key: "ur5jdg" }]
  ],
  aliases: ["arrow-down-az"]
};
__iconData2.node;
var ArrowDownAZ = createLucideIcon(__iconData2);

// node_modules/lucide-react/dist/esm/icons/arrow-left-right.mjs
var __iconData3 = {
  name: "arrow-left-right",
  size: 24,
  node: [
    ["path", { d: "M8 3 4 7l4 4", key: "9rb6wj" }],
    ["path", { d: "M4 7h16", key: "6tx8e3" }],
    ["path", { d: "m16 21 4-4-4-4", key: "siv7j2" }],
    ["path", { d: "M20 17H4", key: "h6l3hr" }]
  ]
};
__iconData3.node;
var ArrowLeftRight = createLucideIcon(__iconData3);

// node_modules/lucide-react/dist/esm/icons/arrow-left.mjs
var __iconData4 = {
  name: "arrow-left",
  size: 24,
  node: [
    ["path", { d: "m12 19-7-7 7-7", key: "1l729n" }],
    ["path", { d: "M19 12H5", key: "x3x0zl" }]
  ]
};
__iconData4.node;
var ArrowLeft = createLucideIcon(__iconData4);

// node_modules/lucide-react/dist/esm/icons/arrow-right.mjs
var __iconData5 = {
  name: "arrow-right",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "m12 5 7 7-7 7", key: "xquz4c" }]
  ]
};
__iconData5.node;
var ArrowRight = createLucideIcon(__iconData5);

// node_modules/lucide-react/dist/esm/icons/check.mjs
var __iconData6 = {
  name: "check",
  size: 24,
  node: [["path", { d: "M20 6 9 17l-5-5", key: "1gmf2c" }]]
};
__iconData6.node;
var Check = createLucideIcon(__iconData6);

// node_modules/lucide-react/dist/esm/icons/chevron-down.mjs
var __iconData7 = {
  name: "chevron-down",
  size: 24,
  node: [["path", { d: "m6 9 6 6 6-6", key: "qrunsl" }]]
};
__iconData7.node;
var ChevronDown = createLucideIcon(__iconData7);

// node_modules/lucide-react/dist/esm/icons/chevron-right.mjs
var __iconData8 = {
  name: "chevron-right",
  size: 24,
  node: [["path", { d: "m9 18 6-6-6-6", key: "mthhwq" }]]
};
__iconData8.node;
var ChevronRight = createLucideIcon(__iconData8);

// node_modules/lucide-react/dist/esm/icons/chevrons-down-up.mjs
var __iconData9 = {
  name: "chevrons-down-up",
  size: 24,
  node: [
    ["path", { d: "m7 20 5-5 5 5", key: "13a0gw" }],
    ["path", { d: "m7 4 5 5 5-5", key: "1kwcof" }]
  ]
};
__iconData9.node;
var ChevronsDownUp = createLucideIcon(__iconData9);

// node_modules/lucide-react/dist/esm/icons/chevrons-up-down.mjs
var __iconData10 = {
  name: "chevrons-up-down",
  size: 24,
  node: [
    ["path", { d: "m7 15 5 5 5-5", key: "1hf1tw" }],
    ["path", { d: "m7 9 5-5 5 5", key: "sgt6xg" }]
  ]
};
__iconData10.node;
var ChevronsUpDown = createLucideIcon(__iconData10);

// node_modules/lucide-react/dist/esm/icons/circle-exclamation-point.mjs
var __iconData11 = {
  name: "circle-exclamation-point",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["line", { x1: "12", x2: "12", y1: "8", y2: "12", key: "1pkeuh" }],
    ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16", key: "4dfq90" }]
  ],
  aliases: ["alert-circle", "circle-alert"]
};
__iconData11.node;
var CircleExclamationPoint = createLucideIcon(__iconData11);

// node_modules/lucide-react/dist/esm/icons/clipboard-paste.mjs
var __iconData12 = {
  name: "clipboard-paste",
  size: 24,
  node: [
    ["path", { d: "M11 14h10", key: "1w8e9d" }],
    ["path", { d: "M16 4h2a2 2 0 0 1 2 2v1.344", key: "1e62lh" }],
    ["path", { d: "m17 18 4-4-4-4", key: "z2g111" }],
    [
      "path",
      { d: "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113", key: "bjbb7m" }
    ],
    ["rect", { x: "8", y: "2", width: "8", height: "4", rx: "1", key: "ublpy" }]
  ]
};
__iconData12.node;
var ClipboardPaste = createLucideIcon(__iconData12);

// node_modules/lucide-react/dist/esm/icons/code-xml.mjs
var __iconData13 = {
  name: "code-xml",
  size: 24,
  node: [
    ["path", { d: "m18 16 4-4-4-4", key: "1inbqp" }],
    ["path", { d: "m6 8-4 4 4 4", key: "15zrgr" }],
    ["path", { d: "m14.5 4-5 16", key: "e7oirm" }]
  ],
  aliases: ["code-2"]
};
__iconData13.node;
var CodeXml = createLucideIcon(__iconData13);

// node_modules/lucide-react/dist/esm/icons/columns-2.mjs
var __iconData14 = {
  name: "columns-2",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M12 3v18", key: "108xh3" }]
  ],
  aliases: ["columns"]
};
__iconData14.node;
var Columns2 = createLucideIcon(__iconData14);

// node_modules/lucide-react/dist/esm/icons/copy-plus.mjs
var __iconData15 = {
  name: "copy-plus",
  size: 24,
  node: [
    ["line", { x1: "15", x2: "15", y1: "12", y2: "18", key: "1p7wdc" }],
    ["line", { x1: "12", x2: "18", y1: "15", y2: "15", key: "1nscbv" }],
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2", key: "17jyea" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", key: "zix9uf" }]
  ]
};
__iconData15.node;
var CopyPlus = createLucideIcon(__iconData15);

// node_modules/lucide-react/dist/esm/icons/copy.mjs
var __iconData16 = {
  name: "copy",
  size: 24,
  node: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2", key: "17jyea" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", key: "zix9uf" }]
  ]
};
__iconData16.node;
var Copy = createLucideIcon(__iconData16);

// node_modules/lucide-react/dist/esm/icons/crosshair.mjs
var __iconData17 = {
  name: "crosshair",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["line", { x1: "22", x2: "18", y1: "12", y2: "12", key: "l9bcsi" }],
    ["line", { x1: "6", x2: "2", y1: "12", y2: "12", key: "13hhkx" }],
    ["line", { x1: "12", x2: "12", y1: "6", y2: "2", key: "10w3f3" }],
    ["line", { x1: "12", x2: "12", y1: "22", y2: "18", key: "15g9kq" }]
  ]
};
__iconData17.node;
var Crosshair = createLucideIcon(__iconData17);

// node_modules/lucide-react/dist/esm/icons/ellipsis.mjs
var __iconData18 = {
  name: "ellipsis",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "1", key: "41hilf" }],
    ["circle", { cx: "19", cy: "12", r: "1", key: "1wjl8i" }],
    ["circle", { cx: "5", cy: "12", r: "1", key: "1pcz8c" }]
  ],
  aliases: ["more-horizontal"]
};
__iconData18.node;
var Ellipsis = createLucideIcon(__iconData18);

// node_modules/lucide-react/dist/esm/icons/external-link.mjs
var __iconData19 = {
  name: "external-link",
  size: 24,
  node: [
    ["path", { d: "M15 3h6v6", key: "1q9fwt" }],
    ["path", { d: "M10 14 21 3", key: "gplh6r" }],
    ["path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", key: "a6xqqp" }]
  ]
};
__iconData19.node;
var ExternalLink = createLucideIcon(__iconData19);

// node_modules/lucide-react/dist/esm/icons/eye.mjs
var __iconData20 = {
  name: "eye",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
        key: "1nclc0"
      }
    ],
    ["circle", { cx: "12", cy: "12", r: "3", key: "1v7zrd" }]
  ]
};
__iconData20.node;
var Eye = createLucideIcon(__iconData20);

// node_modules/lucide-react/dist/esm/icons/file-code-corner.mjs
var __iconData21 = {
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
__iconData21.node;
var FileCodeCorner = createLucideIcon(__iconData21);

// node_modules/lucide-react/dist/esm/icons/file-code.mjs
var __iconData22 = {
  name: "file-code",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
        key: "1oefj6"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    ["path", { d: "M10 12.5 8 15l2 2.5", key: "1tg20x" }],
    ["path", { d: "m14 12.5 2 2.5-2 2.5", key: "yinavb" }]
  ]
};
__iconData22.node;
var FileCode = createLucideIcon(__iconData22);

// node_modules/lucide-react/dist/esm/icons/file-diff.mjs
var __iconData23 = {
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
__iconData23.node;
var FileDiff = createLucideIcon(__iconData23);

// node_modules/lucide-react/dist/esm/icons/file-plus-corner.mjs
var __iconData24 = {
  name: "file-plus-corner",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M11.35 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v5.35",
        key: "17jvcc"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    ["path", { d: "M14 19h6", key: "bvotb8" }],
    ["path", { d: "M17 16v6", key: "18yu1i" }]
  ],
  aliases: ["file-plus-2"]
};
__iconData24.node;
var FilePlusCorner = createLucideIcon(__iconData24);

// node_modules/lucide-react/dist/esm/icons/file-type.mjs
var __iconData25 = {
  name: "file-type",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
        key: "1oefj6"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    ["path", { d: "M11 18h2", key: "12mj7e" }],
    ["path", { d: "M12 12v6", key: "3ahymv" }],
    ["path", { d: "M9 13v-.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v.5", key: "qbrxap" }]
  ]
};
__iconData25.node;
var FileType = createLucideIcon(__iconData25);

// node_modules/lucide-react/dist/esm/icons/folder-git-2.mjs
var __iconData26 = {
  name: "folder-git-2",
  size: 24,
  node: [
    ["path", { d: "M18 19a5 5 0 0 1-5-5v8", key: "sz5oeg" }],
    [
      "path",
      {
        d: "M9 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v5",
        key: "1w6njk"
      }
    ],
    ["circle", { cx: "13", cy: "12", r: "2", key: "1j92g6" }],
    ["circle", { cx: "20", cy: "19", r: "2", key: "1obnsp" }]
  ]
};
__iconData26.node;
var FolderGit2 = createLucideIcon(__iconData26);

// node_modules/lucide-react/dist/esm/icons/folder-open.mjs
var __iconData27 = {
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
__iconData27.node;
var FolderOpen = createLucideIcon(__iconData27);

// node_modules/lucide-react/dist/esm/icons/folder-plus.mjs
var __iconData28 = {
  name: "folder-plus",
  size: 24,
  node: [
    ["path", { d: "M12 10v6", key: "1bos4e" }],
    ["path", { d: "M9 13h6", key: "1uhe8q" }],
    [
      "path",
      {
        d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
        key: "1kt360"
      }
    ]
  ]
};
__iconData28.node;
var FolderPlus = createLucideIcon(__iconData28);

// node_modules/lucide-react/dist/esm/icons/folder-search.mjs
var __iconData29 = {
  name: "folder-search",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M10.7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v4.1",
        key: "1bw5m7"
      }
    ],
    ["path", { d: "m21 21-1.9-1.9", key: "1g2n9r" }],
    ["circle", { cx: "17", cy: "17", r: "3", key: "18b49y" }]
  ]
};
__iconData29.node;
var FolderSearch = createLucideIcon(__iconData29);

// node_modules/lucide-react/dist/esm/icons/folder.mjs
var __iconData30 = {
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
__iconData30.node;
var Folder = createLucideIcon(__iconData30);

// node_modules/lucide-react/dist/esm/icons/funnel.mjs
var __iconData31 = {
  name: "funnel",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z",
        key: "sc7q7i"
      }
    ]
  ],
  aliases: ["filter"]
};
__iconData31.node;
var Funnel = createLucideIcon(__iconData31);

// node_modules/lucide-react/dist/esm/icons/git-branch.mjs
var __iconData32 = {
  name: "git-branch",
  size: 24,
  node: [
    ["path", { d: "M15 6a9 9 0 0 0-9 9V3", key: "1cii5b" }],
    ["circle", { cx: "18", cy: "6", r: "3", key: "1h7g24" }],
    ["circle", { cx: "6", cy: "18", r: "3", key: "fqmcym" }]
  ]
};
__iconData32.node;
var GitBranch = createLucideIcon(__iconData32);

// node_modules/lucide-react/dist/esm/icons/git-commit-horizontal.mjs
var __iconData33 = {
  name: "git-commit-horizontal",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "3", key: "1v7zrd" }],
    ["line", { x1: "3", x2: "9", y1: "12", y2: "12", key: "1dyftd" }],
    ["line", { x1: "15", x2: "21", y1: "12", y2: "12", key: "oup4p8" }]
  ],
  aliases: ["git-commit"]
};
__iconData33.node;
var GitCommitHorizontal = createLucideIcon(__iconData33);

// node_modules/lucide-react/dist/esm/icons/info.mjs
var __iconData34 = {
  name: "info",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "M12 16v-4", key: "1dtifu" }],
    ["path", { d: "M12 8h.01", key: "e9boi3" }]
  ]
};
__iconData34.node;
var Info = createLucideIcon(__iconData34);

// node_modules/lucide-react/dist/esm/icons/keyboard.mjs
var __iconData35 = {
  name: "keyboard",
  size: 24,
  node: [
    ["path", { d: "M10 8h.01", key: "1r9ogq" }],
    ["path", { d: "M12 12h.01", key: "1mp3jc" }],
    ["path", { d: "M14 8h.01", key: "1primd" }],
    ["path", { d: "M16 12h.01", key: "1l6xoz" }],
    ["path", { d: "M18 8h.01", key: "emo2bl" }],
    ["path", { d: "M6 8h.01", key: "x9i8wu" }],
    ["path", { d: "M7 16h10", key: "wp8him" }],
    ["path", { d: "M8 12h.01", key: "czm47f" }],
    ["rect", { width: "20", height: "16", x: "2", y: "4", rx: "2", key: "18n3k1" }]
  ]
};
__iconData35.node;
var Keyboard = createLucideIcon(__iconData35);

// node_modules/lucide-react/dist/esm/icons/layers.mjs
var __iconData36 = {
  name: "layers",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
        key: "zw3jo"
      }
    ],
    [
      "path",
      {
        d: "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",
        key: "1wduqc"
      }
    ],
    [
      "path",
      {
        d: "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",
        key: "kqbvx6"
      }
    ]
  ],
  aliases: ["layers-3"]
};
__iconData36.node;
var Layers = createLucideIcon(__iconData36);

// node_modules/lucide-react/dist/esm/icons/list-tree.mjs
var __iconData37 = {
  name: "list-tree",
  size: 24,
  node: [
    ["path", { d: "M8 5h13", key: "1pao27" }],
    ["path", { d: "M13 12h8", key: "h98zly" }],
    ["path", { d: "M13 19h8", key: "c3s6r1" }],
    ["path", { d: "M3 10a2 2 0 0 0 2 2h3", key: "1npucw" }],
    ["path", { d: "M3 5v12a2 2 0 0 0 2 2h3", key: "x1gjn2" }]
  ]
};
__iconData37.node;
var ListTree = createLucideIcon(__iconData37);

// node_modules/lucide-react/dist/esm/icons/lock.mjs
var __iconData38 = {
  name: "lock",
  size: 24,
  node: [
    ["rect", { width: "18", height: "11", x: "3", y: "11", rx: "2", ry: "2", key: "1w4ew1" }],
    ["path", { d: "M7 11V7a5 5 0 0 1 10 0v4", key: "fwvmzm" }]
  ]
};
__iconData38.node;
var Lock = createLucideIcon(__iconData38);

// node_modules/lucide-react/dist/esm/icons/message-square-plus.mjs
var __iconData39 = {
  name: "message-square-plus",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z",
        key: "18887p"
      }
    ],
    ["path", { d: "M12 8v6", key: "1ib9pf" }],
    ["path", { d: "M9 11h6", key: "1fldmi" }]
  ]
};
__iconData39.node;
var MessageSquarePlus = createLucideIcon(__iconData39);

// node_modules/lucide-react/dist/esm/icons/pencil.mjs
var __iconData40 = {
  name: "pencil",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
        key: "1a8usu"
      }
    ],
    ["path", { d: "m15 5 4 4", key: "1mk7zo" }]
  ]
};
__iconData40.node;
var Pencil = createLucideIcon(__iconData40);

// node_modules/lucide-react/dist/esm/icons/pin.mjs
var __iconData41 = {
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
__iconData41.node;
var Pin = createLucideIcon(__iconData41);

// node_modules/lucide-react/dist/esm/icons/play.mjs
var __iconData42 = {
  name: "play",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z",
        key: "10ikf1"
      }
    ]
  ]
};
__iconData42.node;
var Play = createLucideIcon(__iconData42);

// node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData43 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData43.node;
var RefreshCw = createLucideIcon(__iconData43);

// node_modules/lucide-react/dist/esm/icons/replace-all.mjs
var __iconData44 = {
  name: "replace-all",
  size: 24,
  node: [
    ["path", { d: "M14 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1", key: "zg1ipl" }],
    ["path", { d: "M14 4a1 1 0 0 1 1-1", key: "dhj8ez" }],
    ["path", { d: "M15 10a1 1 0 0 1-1-1", key: "1mnyi5" }],
    ["path", { d: "M19 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1", key: "txt6k4" }],
    ["path", { d: "M21 4a1 1 0 0 0-1-1", key: "sfs9ap" }],
    ["path", { d: "M21 9a1 1 0 0 1-1 1", key: "mp6qeo" }],
    ["path", { d: "m3 7 3 3 3-3", key: "x25e72" }],
    ["path", { d: "M6 10V5a2 2 0 0 1 2-2h2", key: "15xut4" }],
    ["rect", { x: "3", y: "14", width: "7", height: "7", rx: "1", key: "1bkyp8" }]
  ]
};
__iconData44.node;
var ReplaceAll = createLucideIcon(__iconData44);

// node_modules/lucide-react/dist/esm/icons/replace.mjs
var __iconData45 = {
  name: "replace",
  size: 24,
  node: [
    ["path", { d: "M14 4a1 1 0 0 1 1-1", key: "dhj8ez" }],
    ["path", { d: "M15 10a1 1 0 0 1-1-1", key: "1mnyi5" }],
    ["path", { d: "M21 4a1 1 0 0 0-1-1", key: "sfs9ap" }],
    ["path", { d: "M21 9a1 1 0 0 1-1 1", key: "mp6qeo" }],
    ["path", { d: "m3 7 3 3 3-3", key: "x25e72" }],
    ["path", { d: "M6 10V5a2 2 0 0 1 2-2h2", key: "15xut4" }],
    ["rect", { x: "3", y: "14", width: "7", height: "7", rx: "1", key: "1bkyp8" }]
  ]
};
__iconData45.node;
var Replace = createLucideIcon(__iconData45);

// node_modules/lucide-react/dist/esm/icons/rotate-ccw-clock.mjs
var __iconData46 = {
  name: "rotate-ccw-clock",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", key: "1357e3" }],
    ["path", { d: "M3 3v5h5", key: "1xhq8a" }],
    ["path", { d: "M12 7v5l4 2", key: "1fdv2h" }]
  ],
  aliases: ["history"]
};
__iconData46.node;
var RotateCcwClock = createLucideIcon(__iconData46);

// node_modules/lucide-react/dist/esm/icons/rows-2.mjs
var __iconData47 = {
  name: "rows-2",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M3 12h18", key: "1i2n21" }]
  ],
  aliases: ["rows"]
};
__iconData47.node;
var Rows2 = createLucideIcon(__iconData47);

// node_modules/lucide-react/dist/esm/icons/save.mjs
var __iconData48 = {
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
__iconData48.node;
var Save = createLucideIcon(__iconData48);

// node_modules/lucide-react/dist/esm/icons/scissors.mjs
var __iconData49 = {
  name: "scissors",
  size: 24,
  node: [
    ["circle", { cx: "6", cy: "6", r: "3", key: "1lh9wr" }],
    ["path", { d: "M8.12 8.12 12 12", key: "1alkpv" }],
    ["path", { d: "M20 4 8.12 15.88", key: "xgtan2" }],
    ["circle", { cx: "6", cy: "18", r: "3", key: "fqmcym" }],
    ["path", { d: "M14.8 14.8 20 20", key: "ptml3r" }]
  ]
};
__iconData49.node;
var Scissors = createLucideIcon(__iconData49);

// node_modules/lucide-react/dist/esm/icons/search.mjs
var __iconData50 = {
  name: "search",
  size: 24,
  node: [
    ["path", { d: "m21 21-4.34-4.34", key: "14j7rj" }],
    ["circle", { cx: "11", cy: "11", r: "8", key: "4ej97u" }]
  ]
};
__iconData50.node;
var Search = createLucideIcon(__iconData50);

// node_modules/lucide-react/dist/esm/icons/sparkles.mjs
var __iconData51 = {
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
__iconData51.node;
var Sparkles = createLucideIcon(__iconData51);

// node_modules/lucide-react/dist/esm/icons/terminal.mjs
var __iconData52 = {
  name: "terminal",
  size: 24,
  node: [
    ["path", { d: "M12 19h8", key: "baeox8" }],
    ["path", { d: "m4 17 6-6-6-6", key: "1yngyt" }]
  ]
};
__iconData52.node;
var Terminal = createLucideIcon(__iconData52);

// node_modules/lucide-react/dist/esm/icons/text-wrap.mjs
var __iconData53 = {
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
__iconData53.node;
var TextWrap = createLucideIcon(__iconData53);

// node_modules/lucide-react/dist/esm/icons/trash.mjs
var __iconData54 = {
  name: "trash",
  size: 24,
  node: [
    ["path", { d: "M10 11v6", key: "nco0om" }],
    ["path", { d: "M14 11v6", key: "outv1u" }],
    ["path", { d: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", key: "miytrc" }],
    ["path", { d: "M3 6h18", key: "d0wm0j" }],
    ["path", { d: "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", key: "e791ji" }]
  ],
  aliases: ["trash-2"]
};
__iconData54.node;
var Trash = createLucideIcon(__iconData54);

// node_modules/lucide-react/dist/esm/icons/triangle-exclamation-point.mjs
var __iconData55 = {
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
__iconData55.node;
var TriangleExclamationPoint = createLucideIcon(__iconData55);

// node_modules/lucide-react/dist/esm/icons/wand-sparkles.mjs
var __iconData56 = {
  name: "wand-sparkles",
  size: 24,
  node: [
    [
      "path",
      {
        d: "m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72",
        key: "ul74o6"
      }
    ],
    ["path", { d: "m14 7 3 3", key: "1r5n42" }],
    ["path", { d: "M5 6v4", key: "ilb8ba" }],
    ["path", { d: "M19 14v4", key: "blhpug" }],
    ["path", { d: "M10 2v2", key: "7u0qdc" }],
    ["path", { d: "M7 8H3", key: "zfb6yr" }],
    ["path", { d: "M21 16h-4", key: "1cnmox" }],
    ["path", { d: "M11 3H9", key: "1obp7u" }]
  ],
  aliases: ["wand-2"]
};
__iconData56.node;
var WandSparkles = createLucideIcon(__iconData56);

// node_modules/lucide-react/dist/esm/icons/x.mjs
var __iconData57 = {
  name: "x",
  size: 24,
  node: [
    ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
    ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
  ]
};
__iconData57.node;
var X = createLucideIcon(__iconData57);

// shared/editor-extensions/custom-lsp-presets.ts
var CUSTOM_LSP_PRESETS = [
  {
    presetId: "terraform-ls",
    label: "Terraform (terraform-ls)",
    installHint: "brew install hashicorp/tap/terraform-ls",
    config: {
      id: "custom.terraform-ls",
      name: "Terraform LS",
      description: "HashiCorp Terraform language server",
      enabled: true,
      languageId: "terraform",
      languageIdByExtension: { ".tfvars": "terraform-vars" },
      extensions: [".tf", ".tfvars"],
      filenames: [],
      command: "terraform-ls",
      args: ["serve"],
      rootMarkers: [".terraform.lock.hcl", "main.tf", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "tofu-ls",
    label: "OpenTofu (tofu-ls)",
    installHint: "brew install opentofu/tap/tofu-ls",
    config: {
      id: "custom.tofu-ls",
      name: "OpenTofu LS",
      description: "OpenTofu language server",
      enabled: true,
      languageId: "opentofu",
      languageIdByExtension: { ".tfvars": "opentofu-vars" },
      extensions: [".tf", ".tfvars", ".tofu"],
      filenames: [],
      command: "tofu-ls",
      args: ["serve"],
      rootMarkers: [".terraform.lock.hcl", "main.tf", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "ruby-lsp",
    label: "Ruby (ruby-lsp)",
    installHint: "gem install ruby-lsp",
    config: {
      id: "custom.ruby-lsp",
      name: "Ruby LSP",
      description: "Shopify Ruby Language Server",
      enabled: true,
      languageId: "ruby",
      extensions: [".rb", ".gemspec"],
      filenames: ["Gemfile", "Rakefile"],
      command: "ruby-lsp",
      args: [],
      rootMarkers: ["Gemfile", ".ruby-version", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "solargraph",
    label: "Ruby (solargraph)",
    installHint: "gem install solargraph",
    config: {
      id: "custom.solargraph",
      name: "Solargraph",
      description: "Ruby Solargraph language server",
      enabled: true,
      languageId: "ruby",
      extensions: [".rb", ".gemspec"],
      filenames: ["Gemfile", "Rakefile"],
      command: "solargraph",
      args: ["stdio"],
      rootMarkers: ["Gemfile", ".solargraph.yml", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "phpactor",
    label: "PHP (phpactor)",
    installHint: "composer global require phpactor/phpactor",
    config: {
      id: "custom.phpactor",
      name: "Phpactor",
      description: "PHP refactoring and language server",
      enabled: true,
      languageId: "php",
      extensions: [".php", ".phtml"],
      filenames: [],
      command: "phpactor",
      args: ["language-server"],
      rootMarkers: ["composer.json", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "intelephense",
    label: "PHP (intelephense)",
    installHint: "npm i -g intelephense",
    config: {
      id: "custom.intelephense",
      name: "Intelephense",
      description: "PHP Intelephense language server",
      enabled: true,
      languageId: "php",
      extensions: [".php", ".phtml"],
      filenames: [],
      command: "intelephense",
      args: ["--stdio"],
      rootMarkers: ["composer.json", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "elixir-ls",
    label: "Elixir (elixir-ls)",
    installHint: "brew install elixir-ls",
    config: {
      id: "custom.elixir-ls",
      name: "ElixirLS",
      description: "Elixir language server",
      enabled: true,
      languageId: "elixir",
      extensions: [".ex", ".exs"],
      filenames: [],
      command: "elixir-ls",
      args: [],
      rootMarkers: ["mix.exs", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "dart",
    label: "Dart / Flutter (dart language-server)",
    installHint: "Included with Dart / Flutter SDK",
    config: {
      id: "custom.dart",
      name: "Dart Language Server",
      description: "Official Dart / Flutter LSP",
      enabled: true,
      languageId: "dart",
      extensions: [".dart"],
      filenames: [],
      command: "dart",
      args: ["language-server", "--protocol=lsp"],
      rootMarkers: ["pubspec.yaml", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "sourcekit-lsp",
    label: "Swift (sourcekit-lsp)",
    installHint: "Included with Xcode / Swift toolchain",
    config: {
      id: "custom.sourcekit-lsp",
      name: "SourceKit-LSP",
      description: "Official Swift language server",
      enabled: true,
      languageId: "swift",
      extensions: [".swift"],
      filenames: [],
      command: "sourcekit-lsp",
      args: [],
      rootMarkers: ["Package.swift", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "metals",
    label: "Scala (metals)",
    installHint: "cs install metals",
    config: {
      id: "custom.metals",
      name: "Metals (Scala)",
      description: "Scala language server",
      enabled: true,
      languageId: "scala",
      extensions: [".scala", ".sc", ".sbt"],
      filenames: [],
      command: "metals",
      args: [],
      rootMarkers: ["build.sbt", "build.sc", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "gleam",
    label: "Gleam (gleam lsp)",
    installHint: "brew install gleam",
    config: {
      id: "custom.gleam",
      name: "Gleam LSP",
      description: "Built-in Gleam language server",
      enabled: true,
      languageId: "gleam",
      extensions: [".gleam"],
      filenames: [],
      command: "gleam",
      args: ["lsp"],
      rootMarkers: ["gleam.toml", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "nixd",
    label: "Nix (nixd)",
    installHint: "nix profile install nixpkgs#nixd",
    config: {
      id: "custom.nixd",
      name: "nixd",
      description: "Nix language server",
      enabled: true,
      languageId: "nix",
      extensions: [".nix"],
      filenames: [],
      command: "nixd",
      args: [],
      rootMarkers: ["flake.nix", "default.nix", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "buf",
    label: "Protobuf (buf lsp)",
    installHint: "brew install bufbuild/buf/buf",
    config: {
      id: "custom.buf-lsp",
      name: "Buf Protobuf LSP",
      description: "Buf Protobuf language server",
      enabled: true,
      languageId: "proto",
      extensions: [".proto"],
      filenames: [],
      command: "buf",
      args: ["beta", "lsp"],
      rootMarkers: ["buf.yaml", "buf.work.yaml", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "ocamllsp",
    label: "OCaml (ocamllsp)",
    installHint: "opam install ocaml-lsp-server",
    config: {
      id: "custom.ocamllsp",
      name: "OCaml LSP",
      description: "OCaml language server",
      enabled: true,
      languageId: "ocaml",
      extensions: [".ml", ".mli"],
      filenames: [],
      command: "ocamllsp",
      args: [],
      rootMarkers: ["dune-project", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "tinymist",
    label: "Typst (tinymist)",
    installHint: "cargo install --locked tinymist-cli",
    config: {
      id: "custom.tinymist",
      name: "Tinymist (Typst)",
      description: "Typst language server",
      enabled: true,
      languageId: "typst",
      extensions: [".typ"],
      filenames: [],
      command: "tinymist",
      args: ["lsp"],
      rootMarkers: ["typst.toml", ".git"],
      requireRootMarker: false
    }
  },
  {
    presetId: "deno",
    label: "Deno (deno lsp)",
    installHint: "brew install deno",
    config: {
      id: "custom.deno",
      name: "Deno LSP",
      description: "Deno TypeScript/JavaScript language server (only in Deno projects)",
      enabled: true,
      languageId: "typescript",
      extensions: [".ts", ".tsx", ".js", ".jsx"],
      filenames: [],
      command: "deno",
      args: ["lsp"],
      rootMarkers: ["deno.json", "deno.jsonc"],
      requireRootMarker: true
    }
  },
  {
    presetId: "ty",
    label: "Python (ty server)",
    installHint: "uv tool install ty",
    config: {
      id: "custom.ty",
      name: "ty (Astral Python)",
      description: "Astral ty fast Python type checker & LSP",
      enabled: true,
      languageId: "python",
      extensions: [".py", ".pyi"],
      filenames: [],
      command: "ty",
      args: ["server"],
      rootMarkers: ["pyproject.toml", "ty.toml", ".git"],
      requireRootMarker: false
    }
  }
];

// shared/lsp/language-descriptors.ts
var LANGUAGE_DESCRIPTORS = [
  {
    lspLanguageId: "typescript",
    monacoLanguageId: "typescript",
    extensions: [".ts", ".mts", ".cts"],
    aliases: ["ts"],
    triggerCharacters: [".", '"', "'", "`", "/", "@", "<"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "typescriptreact",
    monacoLanguageId: "typescript",
    extensions: [".tsx"],
    aliases: ["tsx"],
    triggerCharacters: [".", '"', "'", "`", "/", "@", "<"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "javascript",
    monacoLanguageId: "javascript",
    extensions: [".js", ".mjs", ".cjs"],
    aliases: ["js"],
    triggerCharacters: [".", '"', "'", "`", "/", "@", "<"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "javascriptreact",
    monacoLanguageId: "javascript",
    extensions: [".jsx"],
    aliases: ["jsx"],
    triggerCharacters: [".", '"', "'", "`", "/", "@", "<"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "html",
    monacoLanguageId: "html",
    extensions: [".html", ".htm"],
    triggerCharacters: [".", ":", "-", '"', "'", "/", "<", "@", " "],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "css",
    monacoLanguageId: "css",
    extensions: [".css"],
    triggerCharacters: [".", ":", "-", '"', "'", "/", "@", " "],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "scss",
    monacoLanguageId: "scss",
    extensions: [".scss"],
    triggerCharacters: [".", ":", "-", '"', "'", "/", "@", "$", " "],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "less",
    monacoLanguageId: "less",
    extensions: [".less"],
    triggerCharacters: [".", ":", "-", '"', "'", "/", "@", " "],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "json",
    monacoLanguageId: "json",
    extensions: [".json"],
    triggerCharacters: ['"', ":", ","],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "jsonc",
    monacoLanguageId: "json",
    extensions: [".jsonc"],
    triggerCharacters: ['"', ":", ","],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "yaml",
    monacoLanguageId: "yaml",
    extensions: [".yml", ".yaml"],
    aliases: ["yml"],
    triggerCharacters: [":", " ", "-", "."],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "python",
    monacoLanguageId: "python",
    extensions: [".py", ".pyi"],
    aliases: ["py"],
    triggerCharacters: [".", "@"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "go",
    monacoLanguageId: "go",
    extensions: [".go"],
    aliases: ["golang"],
    triggerCharacters: ["."],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "rust",
    monacoLanguageId: "rust",
    extensions: [".rs"],
    aliases: ["rs"],
    triggerCharacters: [".", ":", "<"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "c",
    monacoLanguageId: "c",
    extensions: [".c", ".h"],
    triggerCharacters: [".", ">", ":", "/"],
    backendLsp: true
  },
  {
    lspLanguageId: "cpp",
    monacoLanguageId: "cpp",
    extensions: [".cc", ".cpp", ".cxx", ".hh", ".hpp", ".hxx"],
    aliases: ["c++", "cxx", "cc"],
    triggerCharacters: [".", ">", ":", "/"],
    backendLsp: true
  },
  {
    lspLanguageId: "java",
    monacoLanguageId: "java",
    extensions: [".java"],
    triggerCharacters: [".", "@", "#"],
    backendLsp: true
  },
  {
    lspLanguageId: "dockerfile",
    monacoLanguageId: "dockerfile",
    extensions: [".dockerfile"],
    filenames: ["Dockerfile", "Containerfile", ".dockerfile"],
    filenamePrefixes: ["Dockerfile.", "Containerfile."],
    aliases: ["docker"],
    shikiGrammar: "docker",
    triggerCharacters: [".", "/", "-", "="],
    comments: { lineComment: "#" },
    backendLsp: true
  },
  {
    lspLanguageId: "markdown",
    monacoLanguageId: "markdown",
    extensions: [".md", ".mdx"],
    aliases: ["md"],
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "graphql",
    monacoLanguageId: "graphql",
    extensions: [".graphql", ".gql"],
    aliases: ["gql"],
    formattable: true
  },
  {
    lspLanguageId: "shell",
    monacoLanguageId: "shell",
    extensions: [".sh", ".bash", ".zsh"],
    aliases: ["sh", "bash", "zsh", "shellscript"],
    shikiGrammar: "shellscript",
    formattable: true,
    backendLsp: true
  },
  {
    lspLanguageId: "toml",
    monacoLanguageId: "toml",
    extensions: [".toml"],
    formattable: true,
    shikiFallback: true,
    shikiGrammar: "toml",
    comments: { lineComment: "#" },
    brackets: [
      ["[", "]"],
      ["{", "}"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "ini",
    monacoLanguageId: "ini",
    extensions: [".ini", ".cfg", ".cnf", ".conf"],
    filenames: [
      ".editorconfig",
      ".gitconfig",
      ".gitattributes",
      ".npmrc",
      ".yarnrc",
      ".flake8",
      ".pylintrc"
    ],
    aliases: ["cfg", "conf", "editorconfig"],
    shikiGrammar: "ini",
    comments: { lineComment: ";" },
    brackets: [["[", "]"]]
  },
  {
    lspLanguageId: "apache",
    monacoLanguageId: "apache",
    extensions: [".htaccess", ".apacheconf"],
    filenames: ["httpd.conf", "apache2.conf", ".htaccess"],
    filenameSuffixes: [".apache.conf", ".httpd.conf"],
    aliases: ["apacheconf", "htaccess"],
    shikiFallback: true,
    shikiGrammar: "apache",
    comments: { lineComment: "#" },
    brackets: [["<", ">"]]
  },
  {
    lspLanguageId: "systemd",
    monacoLanguageId: "systemd",
    extensions: [
      ".service",
      ".timer",
      ".socket",
      ".mount",
      ".automount",
      ".target",
      ".path",
      ".slice",
      ".scope"
    ],
    aliases: ["systemd-unit"],
    shikiFallback: true,
    shikiGrammar: "systemd",
    comments: { lineComment: "#" },
    brackets: [["[", "]"]]
  },
  {
    lspLanguageId: "nginx",
    monacoLanguageId: "nginx",
    extensions: [".nginx", ".nginxconf"],
    filenames: ["nginx.conf"],
    filenameSuffixes: [".nginx.conf"],
    aliases: ["nginxconf"],
    shikiFallback: true,
    shikiGrammar: "nginx",
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "dotenv",
    monacoLanguageId: "dotenv",
    extensions: [".env"],
    filenames: [".env"],
    filenamePrefixes: [".env."],
    aliases: ["env"],
    shikiFallback: true,
    shikiGrammar: "dotenv",
    comments: { lineComment: "#" }
  },
  {
    lspLanguageId: "ignore",
    monacoLanguageId: "ignore",
    extensions: [".gitignore", ".dockerignore", ".npmignore", ".ignore"],
    filenames: [
      ".gitignore",
      ".dockerignore",
      ".npmignore",
      ".eslintignore",
      ".prettierignore",
      ".hgignore",
      ".cursorignore",
      ".helmignore",
      ".gcloudignore"
    ],
    aliases: ["gitignore", "dockerignore", "npmignore"],
    shikiFallback: true,
    shikiGrammar: "shellscript",
    comments: { lineComment: "#" }
  },
  {
    lspLanguageId: "properties",
    monacoLanguageId: "properties",
    extensions: [".properties"],
    aliases: ["prop"],
    shikiFallback: true,
    shikiGrammar: "properties",
    comments: { lineComment: "#" }
  },
  {
    lspLanguageId: "ssh-config",
    monacoLanguageId: "ssh-config",
    extensions: [".sshconfig"],
    filenames: ["ssh_config", "sshd_config"],
    aliases: ["ssh_config", "sshconfig"],
    shikiFallback: true,
    shikiGrammar: "ssh-config",
    comments: { lineComment: "#" }
  },
  {
    lspLanguageId: "caddyfile",
    monacoLanguageId: "caddyfile",
    extensions: [".caddyfile", ".caddy"],
    filenames: ["Caddyfile"],
    filenamePrefixes: ["Caddyfile."],
    aliases: ["caddy"],
    shikiFallback: true,
    shikiGrammar: "nginx",
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "makefile",
    monacoLanguageId: "makefile",
    extensions: [".mk", ".mak"],
    filenames: ["Makefile", "GNUmakefile"],
    filenamePrefixes: ["Makefile.", "GNUmakefile."],
    aliases: ["make"],
    shikiFallback: true,
    shikiGrammar: "makefile",
    comments: { lineComment: "#" },
    brackets: [
      ["(", ")"],
      ["{", "}"]
    ]
  },
  {
    lspLanguageId: "cmake",
    monacoLanguageId: "cmake",
    extensions: [".cmake"],
    filenames: ["CMakeLists.txt"],
    comments: { lineComment: "#" },
    brackets: [["(", ")"]]
  },
  {
    lspLanguageId: "zig",
    monacoLanguageId: "zig",
    extensions: [".zig", ".zon"],
    triggerCharacters: [".", "@"],
    shikiFallback: true,
    shikiGrammar: "zig",
    comments: { lineComment: "//" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "prisma",
    monacoLanguageId: "prisma",
    extensions: [".prisma"],
    triggerCharacters: ["@", "."],
    shikiFallback: true,
    shikiGrammar: "prisma",
    comments: { lineComment: "//" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "nix",
    monacoLanguageId: "nix",
    extensions: [".nix"],
    triggerCharacters: ["."],
    shikiFallback: true,
    shikiGrammar: "nix",
    comments: { lineComment: "#", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "vue",
    monacoLanguageId: "vue",
    extensions: [".vue"],
    triggerCharacters: [".", '"', "'", "/", "<", "@", ":", "#"],
    shikiFallback: true,
    shikiGrammar: "vue",
    comments: { blockComment: ["<!--", "-->"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
      ["<", ">"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "svelte",
    monacoLanguageId: "svelte",
    extensions: [".svelte"],
    triggerCharacters: [".", '"', "'", "/", "<", "@", ":"],
    shikiFallback: true,
    shikiGrammar: "svelte",
    comments: { blockComment: ["<!--", "-->"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
      ["<", ">"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "astro",
    monacoLanguageId: "astro",
    extensions: [".astro"],
    triggerCharacters: [".", '"', "'", "/", "<", "@"],
    shikiFallback: true,
    shikiGrammar: "astro",
    comments: { blockComment: ["<!--", "-->"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
      ["<", ">"]
    ]
  },
  {
    lspLanguageId: "lua",
    monacoLanguageId: "lua",
    extensions: [".lua"],
    triggerCharacters: [".", ":"],
    comments: { lineComment: "--", blockComment: ["--[[", "]]"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "kotlin",
    monacoLanguageId: "kotlin",
    extensions: [".kt", ".kts"],
    triggerCharacters: [".", ":"],
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ],
    backendLsp: true
  },
  {
    lspLanguageId: "gleam",
    monacoLanguageId: "gleam",
    extensions: [".gleam"],
    shikiFallback: true,
    shikiGrammar: "gleam",
    comments: { lineComment: "//" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "ocaml",
    monacoLanguageId: "ocaml",
    extensions: [".ml", ".mli"],
    shikiFallback: true,
    shikiGrammar: "ocaml",
    comments: { blockComment: ["(*", "*)"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "haskell",
    monacoLanguageId: "haskell",
    extensions: [".hs", ".lhs"],
    shikiFallback: true,
    shikiGrammar: "haskell",
    comments: { lineComment: "--", blockComment: ["{-", "-}"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "erlang",
    monacoLanguageId: "erlang",
    extensions: [".erl", ".hrl"],
    shikiFallback: true,
    shikiGrammar: "erlang",
    comments: { lineComment: "%" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "nim",
    monacoLanguageId: "nim",
    extensions: [".nim", ".nims", ".nimble"],
    shikiFallback: true,
    shikiGrammar: "nim",
    comments: { lineComment: "#", blockComment: ["#[", "]#"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "crystal",
    monacoLanguageId: "crystal",
    extensions: [".cr"],
    shikiFallback: true,
    shikiGrammar: "crystal",
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "odin",
    monacoLanguageId: "odin",
    extensions: [".odin"],
    shikiFallback: true,
    shikiGrammar: "odin",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "d",
    monacoLanguageId: "d",
    extensions: [".d", ".di"],
    shikiFallback: true,
    shikiGrammar: "d",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "move",
    monacoLanguageId: "move",
    extensions: [".move"],
    shikiFallback: true,
    shikiGrammar: "move",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "cairo",
    monacoLanguageId: "cairo",
    extensions: [".cairo"],
    shikiFallback: true,
    shikiGrammar: "cairo",
    comments: { lineComment: "//" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "glsl",
    monacoLanguageId: "glsl",
    extensions: [".glsl", ".vert", ".frag", ".geom", ".comp"],
    shikiFallback: true,
    shikiGrammar: "glsl",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "hlsl",
    monacoLanguageId: "hlsl",
    extensions: [".hlsl", ".hlsli", ".fx"],
    shikiFallback: true,
    shikiGrammar: "hlsl",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "cmake",
    monacoLanguageId: "cmake",
    extensions: [".cmake"],
    filenames: ["CMakeLists.txt"],
    shikiFallback: true,
    shikiGrammar: "cmake",
    comments: { lineComment: "#" },
    brackets: [["(", ")"]]
  },
  {
    lspLanguageId: "just",
    monacoLanguageId: "just",
    extensions: [".just"],
    filenames: ["Justfile", "justfile", ".justfile"],
    shikiFallback: true,
    shikiGrammar: "just",
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "cue",
    monacoLanguageId: "cue",
    extensions: [".cue"],
    shikiFallback: true,
    shikiGrammar: "cue",
    comments: { lineComment: "//" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "jsonnet",
    monacoLanguageId: "jsonnet",
    extensions: [".jsonnet", ".libsonnet"],
    shikiFallback: true,
    shikiGrammar: "jsonnet",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "kdl",
    monacoLanguageId: "kdl",
    extensions: [".kdl"],
    shikiFallback: true,
    shikiGrammar: "kdl",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "starlark",
    monacoLanguageId: "starlark",
    extensions: [".bzl", ".star"],
    filenames: ["BUILD", "BUILD.bazel", "WORKSPACE", "WORKSPACE.bazel", "MODULE.bazel"],
    shikiFallback: true,
    shikiGrammar: "python",
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "groovy",
    monacoLanguageId: "groovy",
    extensions: [".groovy", ".gradle", ".gvy"],
    filenames: ["Jenkinsfile"],
    shikiFallback: true,
    shikiGrammar: "groovy",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "fish",
    monacoLanguageId: "fish",
    extensions: [".fish"],
    shikiFallback: true,
    shikiGrammar: "fish",
    comments: { lineComment: "#" },
    brackets: [
      ["(", ")"],
      ["[", "]"]
    ]
  },
  {
    lspLanguageId: "nushell",
    monacoLanguageId: "nushell",
    extensions: [".nu"],
    aliases: ["nu"],
    shikiFallback: true,
    shikiGrammar: "nushell",
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "typst",
    monacoLanguageId: "typst",
    extensions: [".typ"],
    shikiFallback: true,
    shikiGrammar: "typst",
    comments: { lineComment: "//", blockComment: ["/*", "*/"] },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "latex",
    monacoLanguageId: "latex",
    extensions: [".tex", ".sty", ".cls.tex"],
    aliases: ["tex"],
    shikiFallback: true,
    shikiGrammar: "latex",
    comments: { lineComment: "%" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "bibtex",
    monacoLanguageId: "bibtex",
    extensions: [".bib"],
    shikiFallback: true,
    shikiGrammar: "bibtex",
    comments: { lineComment: "%" },
    brackets: [
      ["{", "}"],
      ["(", ")"]
    ]
  },
  {
    lspLanguageId: "diff",
    monacoLanguageId: "diff",
    extensions: [".diff", ".patch"],
    shikiFallback: true,
    shikiGrammar: "diff"
  },
  {
    lspLanguageId: "csv",
    monacoLanguageId: "csv",
    extensions: [".csv"],
    shikiFallback: true,
    shikiGrammar: "csv"
  },
  {
    lspLanguageId: "http",
    monacoLanguageId: "http",
    extensions: [".http", ".rest"],
    shikiFallback: true,
    shikiGrammar: "http",
    comments: { lineComment: "#" }
  },
  {
    lspLanguageId: "mermaid",
    monacoLanguageId: "mermaid",
    extensions: [".mmd", ".mermaid"],
    shikiFallback: true,
    shikiGrammar: "mermaid",
    comments: { lineComment: "%%" }
  }
];

// shared/lsp/monaco-builtin-languages.ts
var MONACO_BUILTIN_LANGUAGES = [
  { id: "abap", extensions: [".abap"] },
  { id: "aes", extensions: [".aes"] },
  { id: "apex", extensions: [".cls"] },
  { id: "azcli", extensions: [".azcli"] },
  { id: "bat", extensions: [".bat", ".cmd"], aliases: ["batch"] },
  { id: "bicep", extensions: [".bicep"] },
  { id: "cameligo", extensions: [".mligo"] },
  { id: "clojure", extensions: [".clj", ".cljs", ".cljc", ".edn"] },
  { id: "coffeescript", extensions: [".coffee"], aliases: ["coffee"] },
  { id: "csharp", extensions: [".cs", ".csx", ".cake"], aliases: ["cs", "c#"] },
  { id: "csp", extensions: [".csp"] },
  { id: "cypher", extensions: [".cypher", ".cyp"] },
  { id: "dart", extensions: [".dart"] },
  { id: "ecl", extensions: [".ecl"] },
  { id: "elixir", extensions: [".ex", ".exs"] },
  { id: "flow9", extensions: [".flow"] },
  { id: "freemarker2", extensions: [".ftl", ".ftlh", ".ftlx"] },
  { id: "fsharp", extensions: [".fs", ".fsi", ".fsx", ".fsscript"], aliases: ["fs", "f#"] },
  { id: "graphql", extensions: [".graphql", ".gql"] },
  { id: "handlebars", extensions: [".handlebars", ".hbs"] },
  { id: "hcl", extensions: [".tf", ".tfvars", ".hcl"], aliases: ["terraform"] },
  { id: "julia", extensions: [".jl"] },
  { id: "lexon", extensions: [".lex"] },
  { id: "liquid", extensions: [".liquid"] },
  { id: "m3", extensions: [".m3", ".i3", ".mg", ".ig"] },
  { id: "mdx", extensions: [".mdx"] },
  { id: "mips", extensions: [".s"] },
  { id: "msdax", extensions: [".dax", ".msdax"] },
  { id: "objective-c", extensions: [".m", ".mm"], aliases: ["objc"] },
  { id: "pascal", extensions: [".pas", ".p"] },
  { id: "pascaligo", extensions: [".ligo"] },
  { id: "perl", extensions: [".pl", ".pm"] },
  { id: "php", extensions: [".php", ".php4", ".php5", ".phtml", ".ctp"] },
  { id: "pla", extensions: [".pla"] },
  { id: "postiats", extensions: [".dats", ".sats", ".hats"] },
  { id: "powerquery", extensions: [".pq", ".pqm"] },
  { id: "powershell", extensions: [".ps1", ".psm1", ".psd1"], aliases: ["pwsh", "ps1"] },
  { id: "proto", extensions: [".proto"], aliases: ["protobuf"] },
  { id: "pug", extensions: [".jade", ".pug"] },
  { id: "qsharp", extensions: [".qs"] },
  { id: "r", extensions: [".r", ".rhistory", ".rmd", ".rprofile", ".rt"] },
  { id: "razor", extensions: [".cshtml"] },
  { id: "redis", extensions: [".redis"] },
  { id: "restructuredtext", extensions: [".rst"], aliases: ["rst"] },
  {
    id: "ruby",
    extensions: [".rb", ".rbx", ".rjs", ".gemspec"],
    filenames: ["Gemfile", "Rakefile", "Guardfile", "Podfile", "Vagrantfile", "Fastfile"],
    aliases: ["rb"]
  },
  { id: "sb", extensions: [".sb"] },
  { id: "scala", extensions: [".scala", ".sc", ".sbt"] },
  { id: "scheme", extensions: [".scm", ".ss", ".sch", ".rkt"] },
  { id: "sol", extensions: [".sol"], aliases: ["solidity"] },
  { id: "sparql", extensions: [".rq"] },
  { id: "sql", extensions: [".sql"] },
  { id: "st", extensions: [".st", ".iecst", ".iecplc"] },
  { id: "swift", extensions: [".swift"] },
  { id: "systemverilog", extensions: [".sv", ".svh"], aliases: ["sv"] },
  { id: "tcl", extensions: [".tcl"] },
  { id: "twig", extensions: [".twig"] },
  { id: "typespec", extensions: [".tsp"] },
  { id: "vb", extensions: [".vb"] },
  { id: "wgsl", extensions: [".wgsl"] },
  {
    id: "xml",
    extensions: [
      ".xml",
      ".xsd",
      ".dtd",
      ".ascx",
      ".csproj",
      ".plist",
      ".props",
      ".targets",
      ".wxi",
      ".wxl",
      ".wxs",
      ".xaml",
      ".svg",
      ".svgz",
      ".opf",
      ".xslt",
      ".xsl"
    ]
  }
];
var MONACO_BUILTIN_LANGUAGE_IDS = MONACO_BUILTIN_LANGUAGES.map(
  (entry) => entry.id
);
var BUILTIN_EXT_TO_ID = /* @__PURE__ */ new Map();
var BUILTIN_FILENAME_TO_ID = /* @__PURE__ */ new Map();
var BUILTIN_ALIAS_TO_ID = /* @__PURE__ */ new Map();
for (const entry of MONACO_BUILTIN_LANGUAGES) {
  BUILTIN_ALIAS_TO_ID.set(entry.id.toLowerCase(), entry.id);
  for (const alias of entry.aliases ?? []) {
    const key = alias.toLowerCase();
    if (!BUILTIN_ALIAS_TO_ID.has(key)) BUILTIN_ALIAS_TO_ID.set(key, entry.id);
  }
  for (const ext of entry.extensions) {
    const key = ext.toLowerCase();
    if (!BUILTIN_EXT_TO_ID.has(key)) BUILTIN_EXT_TO_ID.set(key, entry.id);
  }
  for (const fn of entry.filenames ?? []) {
    const key = fn.toLowerCase();
    if (!BUILTIN_FILENAME_TO_ID.has(key)) BUILTIN_FILENAME_TO_ID.set(key, entry.id);
  }
}
function resolveMonacoBuiltinAlias(language) {
  return BUILTIN_ALIAS_TO_ID.get(language.trim().toLowerCase()) ?? null;
}
function resolveMonacoBuiltinLanguageId(basename2) {
  const lower = basename2.trim().toLowerCase();
  if (!lower) return null;
  const byFilename = BUILTIN_FILENAME_TO_ID.get(lower);
  if (byFilename) return byFilename;
  const dotIdx = lower.lastIndexOf(".");
  if (dotIdx > 0) {
    return BUILTIN_EXT_TO_ID.get(lower.slice(dotIdx)) ?? null;
  }
  return null;
}

// shared/lsp/languages.ts
function collectExtensions(languageIds) {
  const idSet = new Set(languageIds);
  return LANGUAGE_DESCRIPTORS.filter((d) => idSet.has(d.lspLanguageId)).flatMap(
    (d) => d.extensions
  );
}
var TS_JS_LANGUAGE_IDS = [
  "typescript",
  "typescriptreact",
  "javascript",
  "javascriptreact"
];
var PYTHON_LANGUAGE_IDS = ["python"];
var GO_LANGUAGE_IDS = ["go"];
var RUST_LANGUAGE_IDS = ["rust"];
var HTML_LANGUAGE_IDS = ["html"];
var CSS_LANGUAGE_IDS = ["css", "scss", "less"];
var JSON_LANGUAGE_IDS = ["json", "jsonc"];
var YAML_LANGUAGE_IDS = ["yaml"];
var CPP_LANGUAGE_IDS = ["c", "cpp"];
var JAVA_LANGUAGE_IDS = ["java"];
var TS_JS_EXTENSIONS = collectExtensions(TS_JS_LANGUAGE_IDS);
var PYTHON_EXTENSIONS = collectExtensions(PYTHON_LANGUAGE_IDS);
var GO_EXTENSIONS = collectExtensions(GO_LANGUAGE_IDS);
var RUST_EXTENSIONS = collectExtensions(RUST_LANGUAGE_IDS);
var HTML_EXTENSIONS = collectExtensions(HTML_LANGUAGE_IDS);
var CSS_EXTENSIONS = collectExtensions(CSS_LANGUAGE_IDS);
var JSON_EXTENSIONS = collectExtensions(JSON_LANGUAGE_IDS);
var YAML_EXTENSIONS = collectExtensions(YAML_LANGUAGE_IDS);
var CPP_EXTENSIONS = collectExtensions(CPP_LANGUAGE_IDS);
var JAVA_EXTENSIONS = collectExtensions(JAVA_LANGUAGE_IDS);
var BACKEND_LSP_LANGUAGE_IDS = LANGUAGE_DESCRIPTORS.filter(
  (d) => d.backendLsp
).map((d) => d.lspLanguageId);
var MONACO_BACKEND_LSP_LANGUAGES = Array.from(
  new Set(LANGUAGE_DESCRIPTORS.filter((d) => d.backendLsp).map((d) => d.monacoLanguageId))
);
var MONACO_FORMATTABLE_LANGUAGES = Array.from(
  new Set(LANGUAGE_DESCRIPTORS.filter((d) => d.formattable).map((d) => d.monacoLanguageId))
);
var SHIKI_FALLBACK_LANGUAGES = Array.from(
  new Set(LANGUAGE_DESCRIPTORS.filter((d) => d.shikiFallback).map((d) => d.monacoLanguageId))
);
var LSP_LANGUAGE_TO_MONACO = Object.fromEntries(
  LANGUAGE_DESCRIPTORS.map((d) => [d.lspLanguageId, d.monacoLanguageId])
);
var MONACO_BACKEND_LSP_LANGUAGE_SET = new Set(MONACO_BACKEND_LSP_LANGUAGES);
var EXTENSION_TO_DESCRIPTOR = /* @__PURE__ */ new Map();
var FILENAME_TO_DESCRIPTOR = /* @__PURE__ */ new Map();
var FILENAME_SUFFIX_ENTRIES = [];
var FILENAME_PREFIX_ENTRIES = [];
var ALIAS_TO_MONACO = /* @__PURE__ */ new Map();
var MONACO_TO_TRIGGERS = /* @__PURE__ */ new Map();
var MONACO_TO_SHIKI_GRAMMAR = /* @__PURE__ */ new Map();
for (const descriptor of LANGUAGE_DESCRIPTORS) {
  for (const ext of descriptor.extensions) {
    const key = ext.toLowerCase();
    if (!EXTENSION_TO_DESCRIPTOR.has(key)) {
      EXTENSION_TO_DESCRIPTOR.set(key, descriptor);
    }
  }
  for (const filename of descriptor.filenames ?? []) {
    const key = filename.toLowerCase();
    if (!FILENAME_TO_DESCRIPTOR.has(key)) {
      FILENAME_TO_DESCRIPTOR.set(key, descriptor);
    }
  }
  for (const suffix of descriptor.filenameSuffixes ?? []) {
    FILENAME_SUFFIX_ENTRIES.push([suffix.toLowerCase(), descriptor]);
  }
  for (const prefix of descriptor.filenamePrefixes ?? []) {
    FILENAME_PREFIX_ENTRIES.push([prefix.toLowerCase(), descriptor]);
  }
  ALIAS_TO_MONACO.set(descriptor.lspLanguageId.toLowerCase(), descriptor.monacoLanguageId);
  ALIAS_TO_MONACO.set(descriptor.monacoLanguageId.toLowerCase(), descriptor.monacoLanguageId);
  for (const alias of descriptor.aliases ?? []) {
    const key = alias.toLowerCase();
    if (!ALIAS_TO_MONACO.has(key)) {
      ALIAS_TO_MONACO.set(key, descriptor.monacoLanguageId);
    }
  }
  if (descriptor.triggerCharacters && !MONACO_TO_TRIGGERS.has(descriptor.monacoLanguageId)) {
    MONACO_TO_TRIGGERS.set(descriptor.monacoLanguageId, descriptor.triggerCharacters);
  }
  const grammarId = descriptor.shikiGrammar ?? (descriptor.shikiFallback ? descriptor.monacoLanguageId : void 0);
  const monacoKey = descriptor.monacoLanguageId.toLowerCase();
  if (grammarId && !MONACO_TO_SHIKI_GRAMMAR.has(monacoKey)) {
    MONACO_TO_SHIKI_GRAMMAR.set(monacoKey, grammarId);
  }
}
FILENAME_SUFFIX_ENTRIES.sort((a, b) => b[0].length - a[0].length);
FILENAME_PREFIX_ENTRIES.sort((a, b) => b[0].length - a[0].length);
function extractFileBasename(filePath) {
  const normalized = filePath.trim();
  const slashIdx = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  return slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
}
function extractLowerExtensionFromBasename(base) {
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0) return "";
  return base.slice(dotIdx).toLowerCase();
}
function normalizeLanguageAlias(language) {
  const lower = language.trim().toLowerCase();
  return ALIAS_TO_MONACO.get(lower) ?? resolveMonacoBuiltinAlias(lower) ?? lower;
}
function resolveFileAssociation(basename2, fileAssociations) {
  if (!fileAssociations) return null;
  const lowerBase = basename2.toLowerCase();
  const ext = extractLowerExtensionFromBasename(basename2);
  let suffixMatch = null;
  for (const [pattern, target] of Object.entries(fileAssociations)) {
    const pat = pattern.trim().toLowerCase();
    const lang = target.trim();
    if (!pat || !lang) continue;
    if (pat === lowerBase) {
      return normalizeLanguageAlias(lang);
    }
    if (pat.startsWith("*.")) {
      const suffix = pat.slice(1);
      if (lowerBase.length > suffix.length && lowerBase.endsWith(suffix)) {
        if (!suffixMatch || suffix.length > suffixMatch.len) {
          suffixMatch = { len: suffix.length, lang };
        }
      }
    } else if (pat.startsWith(".") && ext === pat) {
      if (!suffixMatch || pat.length > suffixMatch.len) {
        suffixMatch = { len: pat.length, lang };
      }
    }
  }
  return suffixMatch ? normalizeLanguageAlias(suffixMatch.lang) : null;
}
function resolveDynamicRuleLanguageId(filePath, dynamicRules) {
  if (!dynamicRules || dynamicRules.length === 0) return null;
  const base = extractFileBasename(filePath);
  if (!base) return null;
  const lowerBase = base.toLowerCase();
  const ext = extractLowerExtensionFromBasename(base);
  for (const rule of dynamicRules) {
    if (rule.filenames?.some((fn) => fn.toLowerCase() === lowerBase)) {
      return ext && rule.languageIdByExtension?.[ext] || rule.languageId;
    }
    if (ext && rule.extensions.some((item) => item.toLowerCase() === ext)) {
      const override = rule.languageIdByExtension ? Object.entries(rule.languageIdByExtension).find(([k]) => k.toLowerCase() === ext)?.[1] : void 0;
      return override ?? rule.languageId;
    }
  }
  return null;
}
function resolveLanguageDescriptor(filePath) {
  const base = extractFileBasename(filePath);
  if (!base) return null;
  const lowerBase = base.toLowerCase();
  const byFilename = FILENAME_TO_DESCRIPTOR.get(lowerBase);
  if (byFilename) return byFilename;
  for (const [suffix, descriptor] of FILENAME_SUFFIX_ENTRIES) {
    if (lowerBase.length > suffix.length && lowerBase.endsWith(suffix)) {
      return descriptor;
    }
  }
  const ext = extractLowerExtensionFromBasename(base);
  if (ext) {
    const byExt = EXTENSION_TO_DESCRIPTOR.get(ext);
    if (byExt) return byExt;
  }
  for (const [prefix, descriptor] of FILENAME_PREFIX_ENTRIES) {
    if (lowerBase.length > prefix.length && lowerBase.startsWith(prefix)) {
      return descriptor;
    }
  }
  return null;
}
function resolveExtensionLanguageId(filePath, fallback, dynamicRules) {
  if (filePath) {
    const descriptor = resolveLanguageDescriptor(filePath);
    if (descriptor) return descriptor.lspLanguageId;
    const dynamic = resolveDynamicRuleLanguageId(filePath, dynamicRules);
    if (dynamic) return dynamic;
    const builtin = resolveMonacoBuiltinLanguageId(extractFileBasename(filePath));
    if (builtin) return builtin;
  }
  const normalizedFallback = (fallback ?? "").trim().toLowerCase();
  return normalizedFallback || null;
}
function resolveMonacoLanguageId(filePath, explicitLanguage, options) {
  const lowerExplicit = (explicitLanguage ?? "").trim().toLowerCase();
  if (lowerExplicit && lowerExplicit !== "text" && lowerExplicit !== "plaintext") {
    return normalizeLanguageAlias(lowerExplicit);
  }
  if (filePath) {
    const base = extractFileBasename(filePath);
    if (base) {
      const associated = resolveFileAssociation(base, options?.fileAssociations);
      if (associated) return associated;
      const descriptor = resolveLanguageDescriptor(filePath);
      if (descriptor) return descriptor.monacoLanguageId;
      const builtin = resolveMonacoBuiltinLanguageId(base);
      if (builtin) return builtin;
      const dynamic = resolveDynamicRuleLanguageId(filePath, options?.dynamicRules);
      if (dynamic) return normalizeLanguageAlias(dynamic);
    }
  }
  return "plaintext";
}
function listAvailableLanguageIds(dynamicRules) {
  const ids = /* @__PURE__ */ new Set(["plaintext"]);
  for (const d of LANGUAGE_DESCRIPTORS) ids.add(d.monacoLanguageId);
  for (const id of MONACO_BUILTIN_LANGUAGE_IDS) ids.add(id);
  for (const r of dynamicRules ?? []) {
    if (r.languageId.trim()) ids.add(r.languageId.trim().toLowerCase());
  }
  return Array.from(ids).sort();
}

// shared/plugins/editor-navigation-history.ts
var MAX_NAVIGATION_HISTORY_ENTRIES = 50;
var SAME_FILE_MERGE_LINE_THRESHOLD = 3;
var EMPTY_NAVIGATION_HISTORY = {
  backStack: [],
  forwardStack: []
};
function normalizePath(raw) {
  return raw.trim().replace(/\\/gu, "/").replace(/^\/+/u, "");
}
function normalizeNavigationEntry(entry) {
  if (!entry) return null;
  const path = normalizePath(entry.path);
  if (!path) return null;
  const line = Number.isFinite(entry.line) ? Math.max(1, Math.trunc(entry.line)) : 1;
  const column = Number.isFinite(entry.column) ? Math.max(1, Math.trunc(entry.column)) : 1;
  return { path, line, column };
}
function isSameFileNearby(a, b, threshold = SAME_FILE_MERGE_LINE_THRESHOLD) {
  return a.path === b.path && Math.abs(a.line - b.line) <= threshold;
}
function pushToStack(stack, entry) {
  const top = stack[stack.length - 1];
  if (top && isSameFileNearby(top, entry)) {
    if (top.line === entry.line && top.column === entry.column) {
      return stack;
    }
    return [...stack.slice(0, -1), entry];
  }
  const next = [...stack, entry];
  return next.length > MAX_NAVIGATION_HISTORY_ENTRIES ? next.slice(next.length - MAX_NAVIGATION_HISTORY_ENTRIES) : next;
}
function compactAdjacentEntries(stack) {
  const result = [];
  for (const item of stack) {
    const prev = result[result.length - 1];
    if (prev && isSameFileNearby(prev, item)) {
      result[result.length - 1] = item;
    } else {
      result.push(item);
    }
  }
  return result;
}
function recordNavigationOrigin(state, origin, target) {
  const normalizedOrigin = normalizeNavigationEntry(origin);
  if (!normalizedOrigin) return state;
  const normalizedTarget = normalizeNavigationEntry(target);
  if (normalizedTarget && isSameFileNearby(normalizedOrigin, normalizedTarget)) {
    return state;
  }
  const nextBack = pushToStack(state.backStack, normalizedOrigin);
  if (nextBack === state.backStack && state.forwardStack.length === 0) {
    return state;
  }
  return {
    backStack: nextBack,
    forwardStack: []
  };
}
function navigateBack(state, current) {
  if (state.backStack.length === 0) {
    return { state, target: null };
  }
  const target = state.backStack[state.backStack.length - 1] ?? null;
  if (!target) {
    return { state, target: null };
  }
  const nextBack = state.backStack.slice(0, -1);
  const normalizedCurrent = normalizeNavigationEntry(current);
  const nextForward = normalizedCurrent && !isSameFileNearby(normalizedCurrent, target) ? pushToStack(state.forwardStack, normalizedCurrent) : state.forwardStack;
  return {
    state: {
      backStack: nextBack,
      forwardStack: nextForward
    },
    target
  };
}
function navigateForward(state, current) {
  if (state.forwardStack.length === 0) {
    return { state, target: null };
  }
  const target = state.forwardStack[state.forwardStack.length - 1] ?? null;
  if (!target) {
    return { state, target: null };
  }
  const nextForward = state.forwardStack.slice(0, -1);
  const normalizedCurrent = normalizeNavigationEntry(current);
  const nextBack = normalizedCurrent && !isSameFileNearby(normalizedCurrent, target) ? pushToStack(state.backStack, normalizedCurrent) : state.backStack;
  return {
    state: {
      backStack: nextBack,
      forwardStack: nextForward
    },
    target
  };
}
function peekBackTarget(state) {
  return state.backStack[state.backStack.length - 1] ?? null;
}
function peekForwardTarget(state) {
  return state.forwardStack[state.forwardStack.length - 1] ?? null;
}
function matchesPathOrPrefix(candidatePath, targetPath) {
  const candidate = normalizePath(candidatePath);
  const target = normalizePath(targetPath);
  if (!candidate || !target) return false;
  return candidate === target || candidate.startsWith(`${target}/`);
}
function pruneNavigationPath(state, deletedPath) {
  const norm = normalizePath(deletedPath);
  if (!norm) return state;
  const filteredBack = state.backStack.filter((item) => !matchesPathOrPrefix(item.path, norm));
  const filteredForward = state.forwardStack.filter(
    (item) => !matchesPathOrPrefix(item.path, norm)
  );
  if (filteredBack.length === state.backStack.length && filteredForward.length === state.forwardStack.length) {
    return state;
  }
  return {
    backStack: compactAdjacentEntries(filteredBack),
    forwardStack: compactAdjacentEntries(filteredForward)
  };
}
function remapNavigationPath(state, fromPath, toPath) {
  const normFrom = normalizePath(fromPath);
  const normTo = normalizePath(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return state;
  const prefix = `${normFrom}/`;
  let changed = false;
  const remapEntry = (entry) => {
    const norm = normalizePath(entry.path);
    if (norm === normFrom) {
      changed = true;
      return { ...entry, path: normTo };
    }
    if (norm.startsWith(prefix)) {
      changed = true;
      return { ...entry, path: `${normTo}/${norm.slice(prefix.length)}` };
    }
    return entry;
  };
  const nextBack = state.backStack.map(remapEntry);
  const nextForward = state.forwardStack.map(remapEntry);
  if (!changed) return state;
  return {
    backStack: compactAdjacentEntries(nextBack),
    forwardStack: compactAdjacentEntries(nextForward)
  };
}
function rollbackNavigationOrigin(state, direction, originPath) {
  const normalized = normalizePath(originPath);
  if (!normalized) return state;
  if (direction === "back") {
    const top2 = state.forwardStack[state.forwardStack.length - 1];
    if (!top2 || top2.path !== normalized) return state;
    return {
      backStack: state.backStack,
      forwardStack: state.forwardStack.slice(0, -1)
    };
  }
  const top = state.backStack[state.backStack.length - 1];
  if (!top || top.path !== normalized) return state;
  return {
    backStack: state.backStack.slice(0, -1),
    forwardStack: state.forwardStack
  };
}
function projectScopeKey(projectId) {
  const trimmed = typeof projectId === "string" ? projectId.trim() : "";
  return trimmed || "__default__";
}
function createEditorNavigationHistoryStore() {
  const statesByProject = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  let suppressDepth = 0;
  const getState = (projectId) => {
    return statesByProject.get(projectScopeKey(projectId)) ?? EMPTY_NAVIGATION_HISTORY;
  };
  const setState = (projectId, next) => {
    const scope = projectScopeKey(projectId);
    const prev = statesByProject.get(scope) ?? EMPTY_NAVIGATION_HISTORY;
    if (next === prev) return;
    if (next.backStack.length === 0 && next.forwardStack.length === 0) {
      statesByProject.delete(scope);
    } else {
      statesByProject.set(scope, next);
    }
    for (const listener of listeners) {
      listener(scope, next);
    }
  };
  return {
    getState,
    peekBack: (projectId) => peekBackTarget(getState(projectId)),
    peekForward: (projectId) => peekForwardTarget(getState(projectId)),
    recordOrigin(projectId, origin, target) {
      if (suppressDepth > 0) return;
      const prev = getState(projectId);
      const next = recordNavigationOrigin(prev, origin, target);
      setState(projectId, next);
    },
    goBack(projectId, current) {
      const prev = getState(projectId);
      const result = navigateBack(prev, current);
      if (!result.target) return null;
      setState(projectId, result.state);
      return result.target;
    },
    goForward(projectId, current) {
      const prev = getState(projectId);
      const result = navigateForward(prev, current);
      if (!result.target) return null;
      setState(projectId, result.state);
      return result.target;
    },
    prunePath(projectId, deletedPath) {
      const prev = getState(projectId);
      const next = pruneNavigationPath(prev, deletedPath);
      setState(projectId, next);
    },
    remapPath(projectId, fromPath, toPath) {
      const prev = getState(projectId);
      const next = remapNavigationPath(prev, fromPath, toPath);
      setState(projectId, next);
    },
    rollbackOrigin(projectId, direction, originPath) {
      const prev = getState(projectId);
      const next = rollbackNavigationOrigin(prev, direction, originPath);
      setState(projectId, next);
    },
    clear(projectId) {
      setState(projectId, EMPTY_NAVIGATION_HISTORY);
    },
    isRecordingSuppressed: () => suppressDepth > 0,
    runWithoutRecording(fn) {
      suppressDepth += 1;
      try {
        return fn();
      } finally {
        suppressDepth -= 1;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}

// examples/plugins/code-explorer-ide/src/client/project-scoped-store.ts
function scopeKey(projectId) {
  return projectId ? `project:${projectId}` : "global";
}
var ProjectScopedStore = class {
  byScope = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  initialValue;
  constructor(initialValue) {
    this.initialValue = initialValue;
  }
  get(projectId) {
    return this.byScope.get(scopeKey(projectId)) ?? this.initialValue;
  }
  update(projectId, updater) {
    const scope = scopeKey(projectId);
    const prev = this.byScope.get(scope) ?? this.initialValue;
    const next = updater(prev);
    if (next === prev) return prev;
    this.byScope.set(scope, next);
    for (const listener of [...this.listeners]) {
      listener(scope, next);
    }
    return next;
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  clear() {
    this.byScope.clear();
    this.listeners.clear();
  }
};

// examples/plugins/code-explorer-ide/src/client/types.ts
var PLUGIN_ID = "community.code-explorer-ide";
var STYLE_ATTR = "data-atelier-plugin";
var PINNED_STORAGE_KEY = "pinned-files";
var OPEN_TABS_STORAGE_KEY = "open-tabs";
var CODE_EDITOR_RESOURCE_KEY = "code-editor";
function inferLanguage(filePath) {
  const lang = resolveMonacoLanguageId(filePath);
  return lang === "plaintext" ? "text" : lang;
}
function fileAccentClass(name) {
  const lower = String(name || "").toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts") || lower.endsWith(".cts"))
    return "ce-file-icon--ts";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".jsx") || lower.endsWith(".cjs")) {
    return "ce-file-icon--js";
  }
  if (lower.endsWith(".json") || lower.endsWith(".jsonc")) return "ce-file-icon--json";
  if (lower.endsWith(".css") || lower.endsWith(".scss")) return "ce-file-icon--css";
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) return "ce-file-icon--md";
  if (lower.endsWith(".py") || lower.endsWith(".pyi")) return "ce-file-icon--py";
  if (lower.endsWith(".rs")) return "ce-file-icon--rs";
  if (lower.endsWith(".go")) return "ce-file-icon--go";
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
function resolvePlatformInstallHint(hints) {
  if (!hints) return null;
  const ua = typeof navigator !== "undefined" ? (navigator.userAgent || "").toLowerCase() : "";
  if (ua.includes("win")) return hints.windows ?? hints.macos ?? hints.linux ?? null;
  if (ua.includes("mac")) return hints.macos ?? hints.linux ?? hints.windows ?? null;
  if (ua.includes("linux")) return hints.linux ?? hints.macos ?? hints.windows ?? null;
  return hints.macos ?? hints.linux ?? hints.windows ?? null;
}

// examples/plugins/code-explorer-ide/src/client/BranchStatusBar.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function BranchStatusBar({ projectId, sdk, actions }) {
  const { t } = usePluginI18n();
  const [branch, setBranch] = useState("HEAD");
  const [isGitRepo, setIsGitRepo] = useState(true);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [toolCalls, setToolCalls] = useState(0);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const status = await sdk.worker.call("git.status", {}, { projectId });
        if (!alive) return;
        const repoAvailable = status?.isRepository !== false;
        setIsGitRepo(repoAvailable);
        setBranch(repoAvailable ? status?.branch || "HEAD" : "");
        setDirtyCount(repoAvailable && Array.isArray(status?.files) ? status.files.length : 0);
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
    }, { projectId }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, sdk]);
  const { diagnostics } = actions.useProjectDiagnostics(projectId);
  const { totalErrors: diagErrors, totalWarnings: diagWarnings } = useMemo2(
    () => aggregateDiagnosticsByTreePath(diagnostics),
    [diagnostics]
  );
  return /* @__PURE__ */ jsxs("div", { "data-plugin-id": PLUGIN_ID, className: "ce-status-bar", children: [
    /* @__PURE__ */ jsxs(
      "button",
      {
        type: "button",
        className: "ce-btn",
        disabled: !offline && !isGitRepo,
        onClick: () => actions.openDiffSurface(""),
        title: !offline && !isGitRepo ? t("status.noGitRepoTitle") : t("status.openGitDiff"),
        children: [
          /* @__PURE__ */ jsx(GitBranch, { size: 12, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx("span", { className: "ce-status-branch", children: offline ? t("status.offline") : !isGitRepo ? t("status.noGitRepo") : branch }),
          !offline && isGitRepo && /* @__PURE__ */ jsx("span", { className: dirtyCount > 0 ? "ce-dot ce-dot--warning" : "ce-dot ce-dot--success" }),
          !offline && isGitRepo && dirtyCount > 0 && /* @__PURE__ */ jsx("span", { className: "ce-status-dirty", children: t("status.changed", { count: dirtyCount }) })
        ]
      }
    ),
    /* @__PURE__ */ jsxs(
      "span",
      {
        className: "ce-status-diag",
        title: t("status.lspDiagnosticsTitle", { errors: diagErrors, warnings: diagWarnings }),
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
        title: t("status.searchTitle"),
        children: [
          /* @__PURE__ */ jsx(Search, { size: 12, "aria-hidden": "true" }),
          t("status.search")
        ]
      }
    ),
    toolCalls > 0 && /* @__PURE__ */ jsxs("span", { className: "ce-status-tools", title: t("status.toolsTitle"), children: [
      /* @__PURE__ */ jsx(Sparkles, { size: 11, "aria-hidden": "true" }),
      t("status.tools", { count: toolCalls })
    ] })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/CodeViewerSurface.tsx
import { useCallback as useCallback3, useEffect as useEffect7, useMemo as useMemo8, useRef as useRef6, useState as useState7 } from "react";

// examples/plugins/code-explorer-ide/src/client/editor-tabs-store.ts
var MAX_OPEN_EDITOR_TABS = 24;
var MAX_RECENTLY_CLOSED_TABS = 20;
function getEditorTab(state, filePath) {
  if (!filePath) return void 0;
  return state.tabs.find((t) => t.path === filePath);
}
function normalizeTabPath(raw) {
  return raw.replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "");
}
function matchesPathOrPrefix2(candidatePath, targetPath) {
  const candidate = normalizeTabPath(candidatePath);
  const target = normalizeTabPath(targetPath);
  if (!candidate || !target) return false;
  return candidate === target || candidate.startsWith(`${target}/`);
}
function computeTabDisambiguation(paths) {
  const byBase = /* @__PURE__ */ new Map();
  for (const p of paths) {
    const normalized = p.replace(/\\/g, "/");
    const parts = normalized.split("/").filter(Boolean);
    const base = parts[parts.length - 1] ?? normalized;
    const list = byBase.get(base) ?? [];
    list.push(p);
    byBase.set(base, list);
  }
  const result = /* @__PURE__ */ new Map();
  for (const group of byBase.values()) {
    if (group.length < 2) continue;
    const dirSegmentsByPath = group.map((p) => {
      const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
      return { path: p, dirs: parts.slice(0, -1) };
    });
    for (const item of dirSegmentsByPath) {
      if (item.dirs.length === 0) continue;
      let chosen = item.dirs[item.dirs.length - 1] ?? "";
      for (let depth = 1; depth <= item.dirs.length; depth += 1) {
        const candidate = item.dirs.slice(item.dirs.length - depth).join("/");
        const collides = dirSegmentsByPath.some(
          (other) => other.path !== item.path && other.dirs.slice(Math.max(0, other.dirs.length - depth)).join("/") === candidate
        );
        chosen = candidate;
        if (!collides) break;
      }
      if (chosen) {
        result.set(item.path, chosen);
      }
    }
  }
  return result;
}
function isTransientExternalTabPath(filePath) {
  return filePath.startsWith("@external/");
}
function parsePersistedEditorTabs(raw) {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw;
  if (!Array.isArray(candidate.paths)) return null;
  const paths = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of candidate.paths) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || isTransientExternalTabPath(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    paths.push(trimmed);
    if (paths.length >= MAX_OPEN_EDITOR_TABS) break;
  }
  const rawActive = typeof candidate.activePath === "string" ? candidate.activePath.trim() : "";
  const activePath = rawActive && paths.includes(rawActive) ? rawActive : paths[paths.length - 1] ?? null;
  return { paths, activePath };
}
async function runSaveAllDirtyTabs(options) {
  let savedCount = 0;
  let failedCount = 0;
  let firstFailedPath = null;
  for (const targetPath of options.dirtyPaths) {
    if (options.getCurrentProjectId() !== options.startProjectId) {
      return { abortedByProjectSwitch: true, savedCount, failedCount, firstFailedPath };
    }
    const latestTab = options.getLatestTab(targetPath);
    if (!latestTab || !latestTab.isDirty || options.isReadOnlyPath(latestTab.path)) {
      continue;
    }
    const ok = await options.saveTab(latestTab.path, latestTab.draftContent);
    if (ok) {
      savedCount += 1;
    } else {
      failedCount += 1;
      if (!firstFailedPath) firstFailedPath = latestTab.path;
    }
    if (options.getCurrentProjectId() !== options.startProjectId) {
      return { abortedByProjectSwitch: true, savedCount, failedCount, firstFailedPath };
    }
  }
  return {
    abortedByProjectSwitch: options.getCurrentProjectId() !== options.startProjectId,
    savedCount,
    failedCount,
    firstFailedPath
  };
}

// examples/plugins/code-explorer-ide/src/client/keyboard-navigation.ts
function matchesCustomBinding(event, binding, isMac) {
  const codeMatches = event.code ? event.code === binding.code : binding.code.startsWith("Key") ? event.key.toLowerCase() === binding.code.slice(3).toLowerCase() : event.key === binding.code;
  if (!codeMatches) return false;
  let expectCtrl = false;
  let expectMeta = false;
  let expectAlt = false;
  let expectShift = false;
  for (const mod of binding.modifiers) {
    if (mod === "Mod") {
      if (isMac) expectMeta = true;
      else expectCtrl = true;
    } else if (mod === "Control") {
      expectCtrl = true;
    } else if (mod === "Meta") {
      expectMeta = true;
    } else if (mod === "Alt") {
      expectAlt = true;
    } else if (mod === "Shift") {
      expectShift = true;
    }
  }
  return event.ctrlKey === expectCtrl && event.metaKey === expectMeta && event.altKey === expectAlt && event.shiftKey === expectShift;
}
function matchCommandWithPrefs(event, isMac, commandId, prefs, defaultMatcher) {
  if (prefs && !prefs.enabled) return false;
  const overrides = prefs?.editorBindings;
  if (overrides && Object.hasOwn(overrides, commandId)) {
    const custom = overrides[commandId];
    if (!custom) return false;
    return matchesCustomBinding(event, custom, isMac);
  }
  return defaultMatcher();
}
function formatEditorShortcutHint(commandId, isMac, defaultHint, prefs) {
  if (prefs && !prefs.enabled) return "";
  const overrides = prefs?.editorBindings;
  if (!overrides || !Object.hasOwn(overrides, commandId)) return defaultHint;
  const custom = overrides[commandId];
  if (!custom) return "";
  const parts = [];
  const hasCtrl = custom.modifiers.includes("Control") || !isMac && custom.modifiers.includes("Mod");
  const hasAlt = custom.modifiers.includes("Alt");
  const hasShift = custom.modifiers.includes("Shift");
  const hasMeta = custom.modifiers.includes("Meta") || isMac && custom.modifiers.includes("Mod");
  const specialCodeLabels = {
    ArrowLeft: "\u2190",
    ArrowRight: "\u2192",
    ArrowUp: "\u2191",
    ArrowDown: "\u2193",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backquote: "`"
  };
  const keyLabel = specialCodeLabels[custom.code] ?? custom.code.replace(/^(?:Key|Digit)/u, "");
  if (isMac) {
    if (hasCtrl) parts.push("\u2303");
    if (hasAlt) parts.push("\u2325");
    if (hasShift) parts.push("\u21E7");
    if (hasMeta) parts.push("\u2318");
    parts.push(keyLabel);
    return parts.join("");
  }
  if (hasCtrl) parts.push("Ctrl");
  if (hasMeta) parts.push("Meta");
  if (hasAlt) parts.push("Alt");
  if (hasShift) parts.push("Shift");
  parts.push(keyLabel);
  return parts.join("+");
}
function matchIdeShortcut(event, isMac = detectMacPlatform(), prefs) {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;
  const key = event.key.toLowerCase();
  const isDefaultModShift = (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey;
  if (matchCommandWithPrefs(event, isMac, "editor.focusSearch", prefs, () => isDefaultModShift && key === "f")) {
    return "focus-search";
  }
  if (matchCommandWithPrefs(event, isMac, "editor.focusReplace", prefs, () => isDefaultModShift && key === "h")) {
    return "focus-replace";
  }
  if (matchCommandWithPrefs(event, isMac, "editor.quickOpen", prefs, () => isDefaultModShift && key === "o")) {
    return "focus-outline";
  }
  if (matchCommandWithPrefs(event, isMac, "editor.focusExplorer", prefs, () => isDefaultModShift && key === "e")) {
    return "focus-explorer";
  }
  if (matchCommandWithPrefs(event, isMac, "editor.focusProblems", prefs, () => isDefaultModShift && key === "m")) {
    return "focus-problems";
  }
  if (matchCommandWithPrefs(event, isMac, "editor.focusExtensions", prefs, () => isDefaultModShift && key === "x")) {
    return "focus-extensions";
  }
  return null;
}
function isGoToLineShortcut(event, isMac = detectMacPlatform(), prefs) {
  if (event.defaultPrevented || event.isComposing || event.repeat) return false;
  return matchCommandWithPrefs(
    event,
    isMac,
    "editor.goToLine",
    prefs,
    () => event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "g"
  );
}
function resolveListNavigationKey(key, currentIndex, itemCount) {
  if (key === "Escape") {
    return { action: "escape", nextIndex: itemCount > 0 ? currentIndex : -1 };
  }
  if (itemCount <= 0) {
    return { action: "none", nextIndex: -1 };
  }
  if (key === "ArrowDown") {
    const next = currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
    return { action: "move", nextIndex: next };
  }
  if (key === "ArrowUp") {
    const next = currentIndex <= 0 ? itemCount - 1 : currentIndex - 1;
    return { action: "move", nextIndex: next };
  }
  if (key === "Home") {
    return { action: "move", nextIndex: 0 };
  }
  if (key === "End") {
    return { action: "move", nextIndex: itemCount - 1 };
  }
  if (key === "Enter") {
    if (currentIndex >= 0 && currentIndex < itemCount) {
      return { action: "select", nextIndex: currentIndex };
    }
    return { action: "none", nextIndex: currentIndex };
  }
  return { action: "none", nextIndex: currentIndex };
}
function isWorkbenchVisibleInDom() {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]')
  );
}
function isNonEditorEditableTarget(targetOrEvent) {
  if (!targetOrEvent || typeof targetOrEvent !== "object") {
    return false;
  }
  let rawTarget = targetOrEvent;
  if ("composedPath" in targetOrEvent && typeof targetOrEvent.composedPath === "function") {
    const path = targetOrEvent.composedPath();
    rawTarget = path[0] ?? targetOrEvent.target;
  } else if ("target" in targetOrEvent) {
    rawTarget = targetOrEvent.target;
  }
  if (!rawTarget || typeof rawTarget !== "object") {
    return false;
  }
  const el = rawTarget;
  if (typeof el.matches === "function" && el.matches(".monaco-editor textarea.inputarea")) {
    return false;
  }
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return Boolean(el.isContentEditable);
}
function isModalDialogOpenInDom(root) {
  const queryRoot = root ?? (typeof document !== "undefined" ? document : null);
  if (!queryRoot) return false;
  const dialogs = Array.from(queryRoot.querySelectorAll('[role="dialog"], [role="alertdialog"]'));
  return dialogs.some((el) => {
    if (el.hidden) return false;
    if (el.getAttribute?.("aria-hidden") === "true") return false;
    if (el.getAttribute?.("data-state") === "closed") return false;
    if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) return false;
    return true;
  });
}
async function copyPathWithToast(copyFn, onCopied) {
  try {
    const copied = await copyFn();
    if (copied) {
      onCopied();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
function shouldRenderTabBar(params) {
  return params.tabCount > 0 || params.hasBack || params.hasForward || params.recentlyClosedCount > 0;
}
function shouldShowTabBarOverflow(params) {
  return params.tabCount > 1 || params.recentlyClosedCount > 0 || params.dirtyCount > 0;
}
function focusMonacoEditorInput() {
  if (typeof document === "undefined") return false;
  const textarea = document.querySelector(".monaco-editor textarea.inputarea");
  if (!textarea) return false;
  textarea.focus();
  return true;
}
function detectMacPlatform() {
  if (typeof navigator === "undefined") return false;
  const uaPlatform = navigator.userAgentData?.platform;
  const platform = uaPlatform || navigator.platform || navigator.userAgent || "";
  return /mac|iphone|ipad|ipod/iu.test(platform);
}
function matchHistoryNavigationShortcut(event, isMac = detectMacPlatform(), prefs) {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;
  const defaultBack = () => {
    if (isMac) {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
      return event.code === "Minus" || event.key === "-" || event.key === "_";
    }
    return event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === "ArrowLeft";
  };
  const defaultForward = () => {
    if (isMac) {
      if (!event.ctrlKey || event.metaKey || event.altKey || !event.shiftKey) return false;
      return event.code === "Minus" || event.key === "-" || event.key === "_";
    }
    return event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === "ArrowRight";
  };
  if (matchCommandWithPrefs(event, isMac, "editor.navigateBack", prefs, defaultBack)) return "back";
  if (matchCommandWithPrefs(event, isMac, "editor.navigateForward", prefs, defaultForward)) return "forward";
  return null;
}
function matchHistoryNavigationMouseButton(button) {
  if (button === 3) return "back";
  if (button === 4) return "forward";
  return null;
}
function matchesKeyOrCode(event, code, lowerKey) {
  if (event.code) return event.code === code;
  return event.key.toLowerCase() === lowerKey;
}
function resolveDigit1To9(event) {
  if (event.code && /^Digit[1-9]$/u.test(event.code)) {
    return Number(event.code.slice(5));
  }
  if (/^[1-9]$/u.test(event.key)) {
    return Number(event.key);
  }
  return null;
}
function matchEditorTabShortcut(event, isMac = detectMacPlatform(), prefs) {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;
  if (prefs && !prefs.enabled) return null;
  const primaryMod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (event.ctrlKey && !event.metaKey && !event.altKey && (event.code === "Tab" || event.key === "Tab")) {
    return { type: "cycle-tab", direction: event.shiftKey ? "prev" : "next" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.saveAll",
    prefs,
    () => primaryMod && event.altKey && !event.shiftKey && matchesKeyOrCode(event, "KeyS", "s")
  )) {
    return { type: "save-all-tabs" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.addToChat",
    prefs,
    () => primaryMod && !event.altKey && !event.shiftKey && matchesKeyOrCode(event, "KeyL", "l")
  )) {
    return { type: "quote-to-chat" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.closeTab",
    prefs,
    () => (primaryMod && !event.altKey || event.altKey && !event.ctrlKey && !event.metaKey) && !event.shiftKey && matchesKeyOrCode(event, "KeyW", "w")
  )) {
    return { type: "close-active-tab" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.reopenClosedTab",
    prefs,
    () => (primaryMod && !event.altKey || event.altKey && !event.ctrlKey && !event.metaKey) && event.shiftKey && matchesKeyOrCode(event, "KeyT", "t")
  )) {
    return { type: "reopen-closed-tab" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.copyRelativePath",
    prefs,
    () => primaryMod && event.altKey && event.shiftKey && matchesKeyOrCode(event, "KeyC", "c")
  )) {
    return { type: "copy-relative-path" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.toggleWordWrap",
    prefs,
    () => event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && matchesKeyOrCode(event, "KeyZ", "z")
  )) {
    return { type: "toggle-word-wrap" };
  }
  if (matchCommandWithPrefs(
    event,
    isMac,
    "editor.revealInExplorer",
    prefs,
    () => event.altKey && !event.ctrlKey && !event.metaKey && event.shiftKey && matchesKeyOrCode(event, "KeyR", "r")
  )) {
    return { type: "reveal-in-explorer" };
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    const digit = resolveDigit1To9(event);
    if (digit !== null) {
      return { type: "activate-tab-index", index: digit };
    }
  }
  return null;
}

// examples/plugins/code-explorer-ide/src/client/EditorTabBar.tsx
import { useEffect as useEffect2, useLayoutEffect, useMemo as useMemo3, useRef, useState as useState2 } from "react";
import { createPortal } from "react-dom";
import { Fragment, jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var TAB_DRAG_MIME = "application/x-atelier-editor-tab";
function EditorTabBar({
  tabs,
  activePath,
  diagnosticsByFile,
  pinnedPaths,
  onSelectTab,
  onRequestCloseTab,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onCloseCleanTabs,
  onTogglePin,
  onRevealInExplorer,
  onRevealInFileManager,
  onCopyRelativePath,
  onCopyName,
  backTarget,
  forwardTarget,
  onNavigateBack,
  onNavigateForward,
  recentlyClosedCount = 0,
  onReopenLastClosedTab,
  dirtyCount = 0,
  onSaveAllDirtyTabs,
  groupId = "group-1",
  isSplit = false,
  isActiveGroup = true,
  onSplitRight,
  onSplitDown,
  onCloseGroup,
  onMoveTab
}) {
  const { t } = usePluginI18n();
  const tabRefs = useRef(/* @__PURE__ */ new Map());
  const menuWrapRef = useRef(null);
  const menuBtnRef = useRef(null);
  const contextMenuRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState2(false);
  const [dragOverBar, setDragOverBar] = useState2(false);
  const [dragOverTabIdx, setDragOverTabIdx] = useState2(null);
  const [contextMenu, setContextMenu] = useState2(null);
  const [menuPos, setMenuPos] = useState2(
    null
  );
  const disambiguation = useMemo3(() => computeTabDisambiguation(tabs.map((t2) => t2.path)), [tabs]);
  const portalRoot = typeof document !== "undefined" ? document.body : null;
  useEffect2(() => {
    if (!activePath) return;
    tabRefs.current.get(activePath)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activePath]);
  useEffect2(() => {
    if (!menuOpen) return;
    const onPointerDown = (event) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);
  useEffect2(() => {
    if (!contextMenu) return;
    const targetPath = contextMenu.path;
    const restoreFocus = () => {
      tabRefs.current.get(targetPath)?.focus();
    };
    const getItems = () => Array.from(
      contextMenuRef.current?.querySelectorAll(
        '[role="menuitem"]:not([disabled])'
      ) ?? []
    );
    const rafId = window.requestAnimationFrame(() => {
      getItems()[0]?.focus({ preventScroll: true });
    });
    const onMouseDown = (event) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target)) {
        setContextMenu(null);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setContextMenu(null);
        restoreFocus();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
        const items = getItems();
        if (items.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const activeIdx = items.indexOf(document.activeElement);
        let nextIdx = 0;
        if (event.key === "ArrowDown") {
          nextIdx = activeIdx >= 0 ? (activeIdx + 1) % items.length : 0;
        } else if (event.key === "ArrowUp") {
          nextIdx = activeIdx >= 0 ? (activeIdx - 1 + items.length) % items.length : items.length - 1;
        } else if (event.key === "End") {
          nextIdx = items.length - 1;
        }
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    const onScroll = () => setContextMenu(null);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onScroll);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onScroll);
    };
  }, [contextMenu]);
  useLayoutEffect(() => {
    if (!contextMenu) {
      setMenuPos(null);
      return;
    }
    const el = contextMenuRef.current;
    const pad = 8;
    const width = el?.offsetWidth || 220;
    const height = el?.offsetHeight || 280;
    const left = Math.max(pad, Math.min(contextMenu.x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(contextMenu.y, window.innerHeight - height - pad));
    setMenuPos({ left, top });
  }, [contextMenu]);
  if (!shouldRenderTabBar({
    tabCount: tabs.length,
    hasBack: Boolean(backTarget),
    hasForward: Boolean(forwardTarget),
    recentlyClosedCount
  })) {
    return null;
  }
  const hasOtherCleanTabs = Boolean(
    activePath && tabs.some((tab) => tab.path !== activePath && !tab.isDirty)
  );
  const hasAnyCleanTabs = tabs.some((tab) => !tab.isDirty);
  const handleKeyDown = (event) => {
    const idx = tabs.findIndex((tab) => tab.path === activePath);
    if (idx < 0) return;
    let nextIdx = null;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      event.preventDefault();
      const target = tabs[nextIdx];
      if (target) {
        onSelectTab(target.path);
        tabRefs.current.get(target.path)?.focus();
      }
    }
  };
  const openTabContextMenu = (event, tabPath) => {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(false);
    setContextMenu({ x: event.clientX, y: event.clientY, path: tabPath });
  };
  const backTooltip = backTarget ? t("editor.navBackWithTarget", { target: `${basename(backTarget.path)}:${backTarget.line}` }) : t("editor.navBack");
  const forwardTooltip = forwardTarget ? t("editor.navForwardWithTarget", {
    target: `${basename(forwardTarget.path)}:${forwardTarget.line}`
  }) : t("editor.navForward");
  const parseDraggedTab = (event) => {
    const raw = event.dataTransfer.getData(TAB_DRAG_MIME);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed.groupId === "string" && typeof parsed.path === "string" && parsed.path) {
        return { groupId: parsed.groupId, path: parsed.path };
      }
    } catch {
      return null;
    }
    return null;
  };
  const handleBarDragOver = (event) => {
    if (!onMoveTab || !event.dataTransfer.types.includes(TAB_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverBar(true);
  };
  const handleBarDrop = (event, targetIndex) => {
    setDragOverBar(false);
    setDragOverTabIdx(null);
    if (!onMoveTab) return;
    const dragged = parseDraggedTab(event);
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    onMoveTab(dragged.groupId, dragged.path, targetIndex);
  };
  return /* @__PURE__ */ jsxs2(
    "div",
    {
      className: dragOverBar ? "ce-editor-tabs-bar ce-tab-drop-target" : "ce-editor-tabs-bar",
      "data-active-group": isActiveGroup ? "true" : "false",
      onDragOver: handleBarDragOver,
      onDragLeave: () => {
        setDragOverBar(false);
        setDragOverTabIdx(null);
      },
      onDrop: (e) => handleBarDrop(e),
      children: [
        (onNavigateBack || onNavigateForward) && /* @__PURE__ */ jsxs2("div", { className: "ce-nav-history-group", role: "group", "aria-label": t("editor.navBack"), children: [
          /* @__PURE__ */ jsx2(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-nav-history-btn",
              disabled: !backTarget,
              title: backTooltip,
              "aria-label": backTooltip,
              onClick: () => onNavigateBack?.(),
              children: /* @__PURE__ */ jsx2(ArrowLeft, { size: 13, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx2(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-nav-history-btn",
              disabled: !forwardTarget,
              title: forwardTooltip,
              "aria-label": forwardTooltip,
              onClick: () => onNavigateForward?.(),
              children: /* @__PURE__ */ jsx2(ArrowRight, { size: 13, "aria-hidden": "true" })
            }
          )
        ] }),
        /* @__PURE__ */ jsx2(
          "div",
          {
            className: "ce-editor-tabs",
            role: "tablist",
            "aria-label": "Open files",
            onKeyDown: handleKeyDown,
            onWheel: (e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
                e.currentTarget.scrollLeft += e.deltaY;
              }
            },
            children: tabs.map((tab, tabIdx) => {
              const active = tab.path === activePath;
              const name = basename(tab.path);
              const dirHint = disambiguation.get(tab.path);
              const isExternalReadOnly = tab.path.startsWith("@external/");
              const diag = diagnosticsByFile.get(tab.path);
              const hasError = (diag?.errors ?? 0) > 0;
              const hasWarning = !hasError && (diag?.warnings ?? 0) > 0;
              return /* @__PURE__ */ jsxs2(
                "div",
                {
                  className: dragOverTabIdx === tabIdx ? "ce-editor-tab-wrap ce-editor-tab-wrap--drop-before" : "ce-editor-tab-wrap",
                  "data-active": active || void 0,
                  "data-dirty": tab.isDirty || void 0,
                  draggable: Boolean(onMoveTab),
                  onDragStart: (e) => {
                    if (!onMoveTab) return;
                    e.dataTransfer.setData(TAB_DRAG_MIME, JSON.stringify({ groupId, path: tab.path }));
                    e.dataTransfer.effectAllowed = "move";
                  },
                  onDragOver: (e) => {
                    if (!onMoveTab || !e.dataTransfer.types.includes(TAB_DRAG_MIME)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    setDragOverBar(true);
                    setDragOverTabIdx(tabIdx);
                  },
                  onDrop: (e) => handleBarDrop(e, tabIdx),
                  onContextMenu: (e) => openTabContextMenu(e, tab.path),
                  onMouseDown: (e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      onRequestCloseTab(tab.path);
                    }
                  },
                  children: [
                    /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        ref: (el) => {
                          if (el) tabRefs.current.set(tab.path, el);
                          else tabRefs.current.delete(tab.path);
                        },
                        type: "button",
                        role: "tab",
                        "aria-selected": active,
                        tabIndex: active ? 0 : -1,
                        className: "ce-editor-tab",
                        title: tab.path,
                        onClick: () => onSelectTab(tab.path),
                        children: [
                          /* @__PURE__ */ jsx2(
                            FileCodeCorner,
                            {
                              size: 12,
                              className: `ce-file-icon ${fileAccentClass(name)}`,
                              "aria-hidden": "true"
                            }
                          ),
                          isExternalReadOnly && /* @__PURE__ */ jsx2(Lock, { size: 11, className: "ce-tab-readonly-icon", "aria-label": "Read-only" }),
                          /* @__PURE__ */ jsx2("span", { className: "ce-editor-tab-label", children: name }),
                          dirHint && /* @__PURE__ */ jsx2("span", { className: "ce-editor-tab-dir", children: dirHint }),
                          !isExternalReadOnly && tab.isDirty && /* @__PURE__ */ jsx2("span", { className: "ce-tab-dirty-dot", title: "Unsaved changes", "aria-label": "Unsaved" }),
                          hasError && /* @__PURE__ */ jsx2("span", { className: "ce-tab-diag ce-tab-diag--error", title: `${diag?.errors} errors`, children: diag?.errors }),
                          hasWarning && /* @__PURE__ */ jsx2(
                            "span",
                            {
                              className: "ce-tab-diag ce-tab-diag--warning",
                              title: `${diag?.warnings} warnings`,
                              children: diag?.warnings
                            }
                          )
                        ]
                      }
                    ),
                    /* @__PURE__ */ jsx2(
                      "button",
                      {
                        type: "button",
                        className: "ce-editor-tab-close",
                        "aria-label": `Close ${name}`,
                        title: `Close ${name}`,
                        onClick: (e) => {
                          e.stopPropagation();
                          onRequestCloseTab(tab.path);
                        },
                        children: /* @__PURE__ */ jsx2(X, { size: 11, "aria-hidden": "true" })
                      }
                    )
                  ]
                },
                tab.path
              );
            })
          }
        ),
        (onSplitRight || onSplitDown || isSplit && onCloseGroup) && /* @__PURE__ */ jsxs2("div", { className: "ce-split-actions", role: "group", "aria-label": t("tabs.splitActions"), children: [
          onSplitRight && /* @__PURE__ */ jsx2(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-split-action-btn",
              disabled: !activePath,
              title: t("tabs.splitRight"),
              "aria-label": t("tabs.splitRight"),
              onClick: () => onSplitRight(activePath ?? void 0),
              children: /* @__PURE__ */ jsx2(Columns2, { size: 13, "aria-hidden": "true" })
            }
          ),
          onSplitDown && /* @__PURE__ */ jsx2(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-split-action-btn",
              disabled: !activePath,
              title: t("tabs.splitDown"),
              "aria-label": t("tabs.splitDown"),
              onClick: () => onSplitDown(activePath ?? void 0),
              children: /* @__PURE__ */ jsx2(Rows2, { size: 13, "aria-hidden": "true" })
            }
          ),
          isSplit && onCloseGroup && /* @__PURE__ */ jsx2(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-split-action-btn",
              title: t("tabs.closeGroup"),
              "aria-label": t("tabs.closeGroup"),
              onClick: () => onCloseGroup(),
              children: /* @__PURE__ */ jsx2(X, { size: 13, "aria-hidden": "true" })
            }
          )
        ] }),
        shouldShowTabBarOverflow({
          tabCount: tabs.length,
          recentlyClosedCount,
          dirtyCount
        }) && (onCloseOtherTabs || onCloseCleanTabs || onReopenLastClosedTab || onSaveAllDirtyTabs) && /* @__PURE__ */ jsxs2("div", { ref: menuWrapRef, className: "ce-tabs-overflow", children: [
          /* @__PURE__ */ jsx2(
            "button",
            {
              ref: menuBtnRef,
              type: "button",
              className: "ce-icon-btn",
              "aria-label": "Tab actions",
              "aria-haspopup": "menu",
              "aria-expanded": menuOpen,
              title: `Tab actions (${tabs.length} open)`,
              onClick: () => setMenuOpen((v) => !v),
              children: /* @__PURE__ */ jsx2(Ellipsis, { size: 13, "aria-hidden": "true" })
            }
          ),
          menuOpen && /* @__PURE__ */ jsxs2("div", { className: "ce-popover-menu", role: "menu", "aria-label": "Tab actions", children: [
            /* @__PURE__ */ jsx2("div", { className: "ce-popover-header", children: `${tabs.length} open tabs` }),
            onReopenLastClosedTab && /* @__PURE__ */ jsx2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "ce-popover-item",
                disabled: recentlyClosedCount === 0,
                onClick: () => {
                  onReopenLastClosedTab();
                  setMenuOpen(false);
                  menuBtnRef.current?.focus();
                },
                children: t("tabs.reopenClosed")
              }
            ),
            onSaveAllDirtyTabs && /* @__PURE__ */ jsx2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "ce-popover-item",
                disabled: dirtyCount === 0,
                onClick: () => {
                  onSaveAllDirtyTabs();
                  setMenuOpen(false);
                  menuBtnRef.current?.focus();
                },
                children: t("tabs.saveAll")
              }
            ),
            onCloseOtherTabs && activePath && /* @__PURE__ */ jsx2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "ce-popover-item",
                disabled: !hasOtherCleanTabs,
                onClick: () => {
                  onCloseOtherTabs(activePath);
                  setMenuOpen(false);
                  menuBtnRef.current?.focus();
                },
                children: t("tabs.closeOthers")
              }
            ),
            onCloseCleanTabs && /* @__PURE__ */ jsx2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "ce-popover-item",
                disabled: !hasAnyCleanTabs,
                onClick: () => {
                  onCloseCleanTabs();
                  setMenuOpen(false);
                  menuBtnRef.current?.focus();
                },
                children: t("tabs.closeSaved")
              }
            )
          ] })
        ] }),
        contextMenu && portalRoot && (() => {
          const targetIdx = tabs.findIndex((item) => item.path === contextMenu.path);
          const hasOthers = tabs.some((item) => item.path !== contextMenu.path && !item.isDirty);
          const hasRightClean = targetIdx >= 0 && tabs.slice(targetIdx + 1).some((item) => !item.isDirty);
          const isExternal = contextMenu.path.startsWith("@external/");
          const isPinned = Boolean(pinnedPaths?.includes(contextMenu.path));
          return createPortal(
            /* @__PURE__ */ jsx2("div", { "data-plugin-id": PLUGIN_ID, className: "ce-portal-layer", children: /* @__PURE__ */ jsxs2(
              "div",
              {
                ref: contextMenuRef,
                role: "menu",
                "aria-label": t("tabs.menuAria"),
                className: "ce-context-menu",
                style: {
                  left: menuPos?.left ?? Math.max(8, Math.min(contextMenu.x, window.innerWidth - 220)),
                  top: menuPos?.top ?? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 280))
                },
                children: [
                  /* @__PURE__ */ jsxs2(
                    "button",
                    {
                      type: "button",
                      role: "menuitem",
                      className: "ce-context-item",
                      onClick: () => {
                        onRequestCloseTab(contextMenu.path);
                        setContextMenu(null);
                      },
                      children: [
                        /* @__PURE__ */ jsx2(X, { size: 13, "aria-hidden": "true" }),
                        /* @__PURE__ */ jsx2("span", { children: t("tabs.close") })
                      ]
                    }
                  ),
                  onCloseOtherTabs && /* @__PURE__ */ jsx2(
                    "button",
                    {
                      type: "button",
                      role: "menuitem",
                      className: "ce-context-item",
                      disabled: !hasOthers,
                      onClick: () => {
                        onCloseOtherTabs(contextMenu.path);
                        setContextMenu(null);
                      },
                      children: /* @__PURE__ */ jsx2("span", { children: t("tabs.closeOthers") })
                    }
                  ),
                  onCloseTabsToRight && /* @__PURE__ */ jsx2(
                    "button",
                    {
                      type: "button",
                      role: "menuitem",
                      className: "ce-context-item",
                      disabled: !hasRightClean,
                      onClick: () => {
                        onCloseTabsToRight(contextMenu.path);
                        setContextMenu(null);
                      },
                      children: /* @__PURE__ */ jsx2("span", { children: t("tabs.closeToRight") })
                    }
                  ),
                  onCloseCleanTabs && /* @__PURE__ */ jsx2(
                    "button",
                    {
                      type: "button",
                      role: "menuitem",
                      className: "ce-context-item",
                      disabled: !hasAnyCleanTabs,
                      onClick: () => {
                        onCloseCleanTabs();
                        setContextMenu(null);
                      },
                      children: /* @__PURE__ */ jsx2("span", { children: t("tabs.closeSaved") })
                    }
                  ),
                  (onSplitRight || onSplitDown) && /* @__PURE__ */ jsxs2(Fragment, { children: [
                    /* @__PURE__ */ jsx2("div", { className: "ce-context-sep", role: "separator" }),
                    onSplitRight && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onSplitRight(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(Columns2, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: t("tabs.splitRight") })
                        ]
                      }
                    ),
                    onSplitDown && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onSplitDown(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(Rows2, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: t("tabs.splitDown") })
                        ]
                      }
                    )
                  ] }),
                  !isExternal && (onTogglePin || onRevealInExplorer || onRevealInFileManager) && /* @__PURE__ */ jsxs2(Fragment, { children: [
                    /* @__PURE__ */ jsx2("div", { className: "ce-context-sep", role: "separator" }),
                    onTogglePin && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onTogglePin(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(Pin, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: isPinned ? t("tabs.unpin") : t("tabs.pin") })
                        ]
                      }
                    ),
                    onRevealInExplorer && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onRevealInExplorer(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(Crosshair, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: t("tabs.revealInExplorer") })
                        ]
                      }
                    ),
                    onRevealInFileManager && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onRevealInFileManager(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(FolderOpen, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: t("tabs.revealInFileManager") })
                        ]
                      }
                    )
                  ] }),
                  (onCopyRelativePath || onCopyName) && /* @__PURE__ */ jsxs2(Fragment, { children: [
                    /* @__PURE__ */ jsx2("div", { className: "ce-context-sep", role: "separator" }),
                    onCopyRelativePath && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onCopyRelativePath(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(Copy, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: t("tabs.copyRelativePath") })
                        ]
                      }
                    ),
                    onCopyName && /* @__PURE__ */ jsxs2(
                      "button",
                      {
                        type: "button",
                        role: "menuitem",
                        className: "ce-context-item",
                        onClick: () => {
                          onCopyName(contextMenu.path);
                          setContextMenu(null);
                        },
                        children: [
                          /* @__PURE__ */ jsx2(FileType, { size: 13, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx2("span", { children: t("tabs.copyName") })
                        ]
                      }
                    )
                  ] })
                ]
              }
            ) }),
            portalRoot
          );
        })()
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/EditorGroupGrid.tsx
import { jsx as jsx3 } from "react/jsx-runtime";
function EditorGroupGrid({
  root,
  activeGroupId,
  SplitPane,
  onResizeBranch,
  renderLeaf
}) {
  const isSplit = root.kind === "branch";
  const renderNode = (node) => {
    if (node.kind === "leaf") {
      return renderLeaf(node, {
        isActiveGroup: node.id === activeGroupId,
        isSplit
      });
    }
    if (SplitPane) {
      return /* @__PURE__ */ jsx3(
        SplitPane,
        {
          orientation: node.orientation,
          className: "ce-split-grid-group",
          onLayoutChanged: (sizes) => onResizeBranch(node.id, sizes),
          panes: node.children.map((child, idx) => ({
            id: child.id,
            defaultSize: node.sizes[idx] ?? 100 / Math.max(1, node.children.length),
            minSize: 15,
            content: renderNode(child)
          }))
        },
        node.id
      );
    }
    const isHorizontal = node.orientation === "horizontal";
    return /* @__PURE__ */ jsx3(
      "div",
      {
        className: isHorizontal ? "ce-split-fallback ce-split-fallback--row" : "ce-split-fallback ce-split-fallback--col",
        children: node.children.map((child, idx) => /* @__PURE__ */ jsx3(
          "div",
          {
            className: "ce-split-fallback-cell",
            style: {
              flexGrow: node.sizes[idx] ?? 100 / Math.max(1, node.children.length),
              flexBasis: 0
            },
            children: renderNode(child)
          },
          child.id
        ))
      },
      node.id
    );
  };
  return /* @__PURE__ */ jsx3("div", { className: "ce-split-grid-root", children: renderNode(root) });
}

// examples/plugins/code-explorer-ide/src/client/SplitLeafPane.tsx
import { useCallback as useCallback2, useEffect as useEffect3, useMemo as useMemo4, useRef as useRef2, useState as useState3 } from "react";

// examples/plugins/code-explorer-ide/src/client/editor-groups-store.ts
var MAX_EDITOR_GROUPS = 8;
var DEFAULT_GROUP_ID = "group-1";
var groupRevealRequestSeq = 0;
function nextGroupRevealRequestId() {
  groupRevealRequestSeq += 1;
  return groupRevealRequestSeq;
}
function createEmptyBuffer(filePath) {
  return {
    path: filePath,
    savedContent: "",
    draftContent: "",
    fileSize: 0,
    loaded: false,
    isDirty: false
  };
}
function createEmptyEditorGroupsState() {
  return {
    root: {
      kind: "leaf",
      id: DEFAULT_GROUP_ID,
      tabs: [],
      activePath: null
    },
    activeGroupId: DEFAULT_GROUP_ID,
    buffers: {},
    nextGroupSeq: 2,
    nextBranchSeq: 1
  };
}
function listGroupLeaves(node) {
  if (node.kind === "leaf") return [node];
  const leaves = [];
  for (const child of node.children) {
    leaves.push(...listGroupLeaves(child));
  }
  return leaves;
}
function findGroupLeaf(node, groupId) {
  if (node.kind === "leaf") {
    return node.id === groupId ? node : void 0;
  }
  for (const child of node.children) {
    const found = findGroupLeaf(child, groupId);
    if (found) return found;
  }
  return void 0;
}
function getActiveGroup(state) {
  const found = findGroupLeaf(state.root, state.activeGroupId);
  if (found) return found;
  const leaves = listGroupLeaves(state.root);
  return leaves[0] ?? {
    kind: "leaf",
    id: DEFAULT_GROUP_ID,
    tabs: [],
    activePath: null
  };
}
function isSplitLayout(state) {
  return state.root.kind === "branch";
}
function getAllOpenPaths(state) {
  const seen = /* @__PURE__ */ new Set();
  const ordered = [];
  for (const leaf of listGroupLeaves(state.root)) {
    for (const tabPath of leaf.tabs) {
      if (!seen.has(tabPath)) {
        seen.add(tabPath);
        ordered.push(tabPath);
      }
    }
  }
  return ordered;
}
function getGroupTabEntries(state, group) {
  return group.tabs.map((tabPath) => {
    const buf = state.buffers[tabPath] ?? createEmptyBuffer(tabPath);
    const revealTarget = group.revealByPath?.[tabPath];
    return {
      path: tabPath,
      savedContent: buf.savedContent,
      draftContent: buf.draftContent,
      mtimeMs: buf.mtimeMs,
      fileSize: buf.fileSize,
      loaded: buf.loaded,
      isDirty: buf.isDirty,
      externalChange: buf.externalChange,
      ...revealTarget ? {
        revealLine: revealTarget.line,
        revealColumn: revealTarget.column,
        revealTarget,
        revealSeq: revealTarget.requestId
      } : { revealSeq: 0 }
    };
  });
}
function normalizeSizes(sizes, count) {
  if (count <= 0) return [];
  if (count === 1) return [100];
  const raw = Array.from({ length: count }, (_, idx) => {
    const value = sizes[idx];
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 100 / count;
  });
  const total = raw.reduce((acc, v) => acc + v, 0);
  if (total <= 0) {
    return Array.from({ length: count }, () => Math.round(100 / count * 100) / 100);
  }
  const scaled = raw.map((v) => Math.max(10, v / total * 100));
  const scaledSum = scaled.reduce((acc, v) => acc + v, 0);
  const rounded = scaled.map((v) => Math.round(v / scaledSum * 1e4) / 100);
  const drift = Math.round((100 - rounded.reduce((acc, v) => acc + v, 0)) * 100) / 100;
  if (rounded.length > 0 && Math.abs(drift) > 0) {
    rounded[rounded.length - 1] = Math.round(((rounded[rounded.length - 1] ?? 0) + drift) * 100) / 100;
  }
  return rounded;
}
function collectReferencedPaths(node, out = /* @__PURE__ */ new Set()) {
  if (node.kind === "leaf") {
    for (const p of node.tabs) out.add(p);
    return out;
  }
  for (const child of node.children) {
    collectReferencedPaths(child, out);
  }
  return out;
}
function pruneUnusedBuffers(root, buffers) {
  const referenced = collectReferencedPaths(root);
  let pruned = false;
  const next = {};
  for (const [key, buf] of Object.entries(buffers)) {
    if (referenced.has(key)) {
      next[key] = buf;
    } else {
      pruned = true;
    }
  }
  return pruned ? next : buffers;
}
function ensureBuffer(buffers, filePath) {
  if (buffers[filePath]) return buffers;
  return { ...buffers, [filePath]: createEmptyBuffer(filePath) };
}
function mapLeaves(node, fn) {
  if (node.kind === "leaf") return fn(node);
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const updated = mapLeaves(child, fn);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...node, children: nextChildren } : node;
}
function updateLeafById(node, groupId, fn) {
  return mapLeaves(node, (leaf) => leaf.id === groupId ? fn(leaf) : leaf);
}
function removeLeafAndCollapse(node, targetGroupId) {
  if (node.kind === "leaf") {
    return node.id === targetGroupId ? null : node;
  }
  const keptChildren = [];
  const keptSizes = [];
  let changed = false;
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (!child) continue;
    const updated = removeLeafAndCollapse(child, targetGroupId);
    if (updated !== child) changed = true;
    if (updated !== null) {
      keptChildren.push(updated);
      keptSizes.push(node.sizes[i] ?? 100 / node.children.length);
    }
  }
  if (!changed) return node;
  if (keptChildren.length === 0) return null;
  if (keptChildren.length === 1) return keptChildren[0] ?? null;
  return {
    ...node,
    children: keptChildren,
    sizes: normalizeSizes(keptSizes, keptChildren.length)
  };
}
function collapseEmptySplitLeaves(root) {
  const leaves = listGroupLeaves(root);
  if (leaves.length <= 1) return root;
  let current = root;
  for (const leaf of leaves) {
    const remaining = listGroupLeaves(current);
    if (remaining.length <= 1) break;
    if (leaf.tabs.length === 0) {
      const next = removeLeafAndCollapse(current, leaf.id);
      if (next) current = next;
    }
  }
  return current;
}
function resolveValidActiveGroupId(root, preferredGroupId, previousLeaves, removedGroupId) {
  if (findGroupLeaf(root, preferredGroupId)) return preferredGroupId;
  const remaining = listGroupLeaves(root);
  if (previousLeaves && removedGroupId) {
    const oldIdx = previousLeaves.findIndex((l) => l.id === removedGroupId);
    if (oldIdx >= 0) {
      const candidate = remaining[Math.min(oldIdx, remaining.length - 1)] ?? remaining[remaining.length - 1];
      if (candidate) return candidate.id;
    }
  }
  return remaining[0]?.id ?? DEFAULT_GROUP_ID;
}
function appendRecentlyClosed(existing, additions) {
  if (additions.length === 0) return existing;
  const next = existing ? existing.slice() : [];
  for (const entry of additions) {
    const prevIdx = next.findIndex((item) => item.path === entry.path);
    if (prevIdx >= 0) next.splice(prevIdx, 1);
    next.push(entry);
  }
  return next.length > MAX_RECENTLY_CLOSED_TABS ? next.slice(next.length - MAX_RECENTLY_CLOSED_TABS) : next;
}
function removePathFromRecentlyClosed(existing, filePath) {
  if (!existing || existing.length === 0) return existing;
  if (!existing.some((item) => item.path === filePath)) return existing;
  const filtered = existing.filter((item) => item.path !== filePath);
  return filtered.length > 0 ? filtered : void 0;
}
function buildRevealTarget(filePath, revealLine, revealColumn, range) {
  const normalizedLine = typeof revealLine === "number" && Number.isFinite(revealLine) && revealLine > 0 ? Math.trunc(revealLine) : void 0;
  if (!normalizedLine) return void 0;
  const normalizedCol = typeof revealColumn === "number" && Number.isFinite(revealColumn) && revealColumn > 0 ? Math.trunc(revealColumn) : 1;
  const normalizedEndLine = typeof range?.endLine === "number" && Number.isFinite(range.endLine) && range.endLine > 0 ? Math.max(normalizedLine, Math.trunc(range.endLine)) : void 0;
  const normalizedEndCol = typeof range?.endColumn === "number" && Number.isFinite(range.endColumn) && range.endColumn > 0 ? Math.trunc(range.endColumn) : void 0;
  return {
    path: filePath,
    line: normalizedLine,
    column: normalizedCol,
    ...normalizedEndLine !== void 0 ? { endLine: normalizedEndLine } : {},
    ...normalizedEndCol !== void 0 ? { endColumn: normalizedEndCol } : {},
    requestId: nextGroupRevealRequestId()
  };
}
function focusGroup(state, groupId) {
  if (state.activeGroupId === groupId) return state;
  if (!findGroupLeaf(state.root, groupId)) return state;
  return { ...state, activeGroupId: groupId };
}
function focusAdjacentGroup(state, direction) {
  const leaves = listGroupLeaves(state.root);
  if (leaves.length <= 1) return state;
  const currentIdx = leaves.findIndex((l) => l.id === state.activeGroupId);
  const nextIdx = currentIdx < 0 ? 0 : (currentIdx + (direction === "next" ? 1 : -1) + leaves.length) % leaves.length;
  const target = leaves[nextIdx];
  return target ? focusGroup(state, target.id) : state;
}
function openFileInGroup(state, filePath, options) {
  if (!filePath) return state;
  const targetGroupId = options?.groupId ?? state.activeGroupId;
  const targetLeaf = findGroupLeaf(state.root, targetGroupId) ?? getActiveGroup(state);
  const revealTarget = buildRevealTarget(
    filePath,
    options?.revealLine,
    options?.revealColumn,
    options?.range
  );
  const nextRecentlyClosed = removePathFromRecentlyClosed(state.recentlyClosed, filePath);
  const nextBuffers = ensureBuffer(state.buffers, filePath);
  const nextRoot = updateLeafById(state.root, targetLeaf.id, (leaf) => {
    const exists = leaf.tabs.includes(filePath);
    let nextTabs = leaf.tabs.slice();
    if (!exists) {
      if (nextTabs.length >= MAX_OPEN_EDITOR_TABS) {
        const evictIdx = nextTabs.findIndex(
          (p) => p !== leaf.activePath && !nextBuffers[p]?.isDirty
        );
        if (evictIdx >= 0) nextTabs.splice(evictIdx, 1);
      }
      nextTabs = [...nextTabs, filePath];
    }
    const nextRevealByPath = revealTarget ? { ...leaf.revealByPath ?? {}, [filePath]: revealTarget } : leaf.revealByPath;
    if (exists && leaf.activePath === filePath && !revealTarget && leaf.revealByPath === nextRevealByPath) {
      return leaf;
    }
    return {
      ...leaf,
      tabs: nextTabs,
      activePath: filePath,
      ...nextRevealByPath ? { revealByPath: nextRevealByPath } : {}
    };
  });
  const prunedBuffers = pruneUnusedBuffers(nextRoot, nextBuffers);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: targetLeaf.id,
    buffers: prunedBuffers,
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function insertSplitLeaf(node, sourceGroupId, orientation, newLeaf, newBranchId) {
  if (node.kind === "leaf") {
    if (node.id !== sourceGroupId) {
      return { node, usedNewBranch: false, inserted: false };
    }
    return {
      node: {
        kind: "branch",
        id: newBranchId,
        orientation,
        sizes: [50, 50],
        children: [node, newLeaf]
      },
      usedNewBranch: true,
      inserted: true
    };
  }
  const directIdx = node.children.findIndex(
    (child) => child.kind === "leaf" && child.id === sourceGroupId
  );
  if (directIdx >= 0 && node.orientation === orientation) {
    const nextChildren = node.children.slice();
    nextChildren.splice(directIdx + 1, 0, newLeaf);
    const nextSizes = node.sizes.slice();
    const sourceSize = nextSizes[directIdx] ?? 100 / node.children.length;
    const half = Math.round(sourceSize / 2 * 100) / 100;
    nextSizes.splice(directIdx, 1, half, Math.round((sourceSize - half) * 100) / 100);
    return {
      node: {
        ...node,
        children: nextChildren,
        sizes: normalizeSizes(nextSizes, nextChildren.length)
      },
      usedNewBranch: false,
      inserted: true
    };
  }
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (!child) continue;
    const res = insertSplitLeaf(child, sourceGroupId, orientation, newLeaf, newBranchId);
    if (res.inserted) {
      const nextChildren = node.children.slice();
      nextChildren[i] = res.node;
      return {
        node: { ...node, children: nextChildren },
        usedNewBranch: res.usedNewBranch,
        inserted: true
      };
    }
  }
  return { node, usedNewBranch: false, inserted: false };
}
function splitGroup(state, sourceGroupId, orientation, filePath) {
  const leaves = listGroupLeaves(state.root);
  if (leaves.length >= MAX_EDITOR_GROUPS) return state;
  const sourceLeaf = findGroupLeaf(state.root, sourceGroupId);
  if (!sourceLeaf) return state;
  const targetPath = filePath ?? sourceLeaf.activePath;
  if (!targetPath) return state;
  const newGroupId = `group-${state.nextGroupSeq}`;
  const newBranchId = `branch-${state.nextBranchSeq}`;
  const newLeaf = {
    kind: "leaf",
    id: newGroupId,
    tabs: [targetPath],
    activePath: targetPath
  };
  const result = insertSplitLeaf(state.root, sourceGroupId, orientation, newLeaf, newBranchId);
  if (!result.inserted) return state;
  const nextBuffers = ensureBuffer(state.buffers, targetPath);
  const nextRecentlyClosed = removePathFromRecentlyClosed(state.recentlyClosed, targetPath);
  return {
    ...state,
    root: result.node,
    activeGroupId: newGroupId,
    buffers: nextBuffers,
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 },
    nextGroupSeq: state.nextGroupSeq + 1,
    nextBranchSeq: result.usedNewBranch ? state.nextBranchSeq + 1 : state.nextBranchSeq
  };
}
function closeGroup(state, groupId) {
  const prevLeaves = listGroupLeaves(state.root);
  if (prevLeaves.length <= 1) return state;
  const nextRoot = removeLeafAndCollapse(state.root, groupId);
  if (!nextRoot) return state;
  const nextActiveGroupId = resolveValidActiveGroupId(
    nextRoot,
    state.activeGroupId,
    prevLeaves,
    groupId
  );
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers)
  };
}
function closeTabInGroup(state, groupId, filePath, cursor) {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const idx = leaf.tabs.indexOf(filePath);
  if (idx < 0) return state;
  const prevLeaves = listGroupLeaves(state.root);
  const nextTabs = leaf.tabs.filter((p) => p !== filePath);
  let nextActivePath = leaf.activePath;
  if (leaf.activePath === filePath) {
    nextActivePath = nextTabs[idx] ?? nextTabs[idx - 1] ?? null;
  }
  let nextRoot = updateLeafById(state.root, groupId, (current) => {
    let nextReveal = current.revealByPath;
    if (nextReveal && filePath in nextReveal) {
      const copy = { ...nextReveal };
      delete copy[filePath];
      nextReveal = Object.keys(copy).length > 0 ? copy : void 0;
    }
    return {
      ...current,
      tabs: nextTabs,
      activePath: nextActivePath,
      ...nextReveal ? { revealByPath: nextReveal } : { revealByPath: void 0 }
    };
  });
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(
    nextRoot,
    state.activeGroupId,
    prevLeaves,
    groupId
  );
  const buf = state.buffers[filePath];
  const closedEntry = !isTransientExternalTabPath(filePath) && buf?.externalChange !== "deleted" ? {
    path: filePath,
    ...cursor && cursor.line > 0 ? { line: Math.trunc(cursor.line) } : {},
    ...cursor && cursor.line > 0 && cursor.column > 0 ? { column: Math.trunc(cursor.column) } : {}
  } : null;
  const nextRecentlyClosed = closedEntry ? appendRecentlyClosed(state.recentlyClosed, [closedEntry]) : state.recentlyClosed;
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function closeOtherTabsInGroup(state, groupId, keepPath) {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const closed = [];
  const nextTabs = leaf.tabs.filter((p) => {
    if (p === keepPath || state.buffers[p]?.isDirty) return true;
    if (!isTransientExternalTabPath(p)) closed.push({ path: p });
    return false;
  });
  if (nextTabs.length === leaf.tabs.length) return state;
  const nextActivePath = nextTabs.includes(keepPath) ? keepPath : nextTabs[nextTabs.length - 1] ?? null;
  const nextRoot = updateLeafById(state.root, groupId, (current) => ({
    ...current,
    tabs: nextTabs,
    activePath: nextActivePath
  }));
  const nextRecentlyClosed = appendRecentlyClosed(state.recentlyClosed, closed);
  return {
    ...state,
    root: nextRoot,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function closeTabsToRightInGroup(state, groupId, anchorPath) {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const anchorIdx = leaf.tabs.indexOf(anchorPath);
  if (anchorIdx < 0 || anchorIdx >= leaf.tabs.length - 1) return state;
  const closed = [];
  const nextTabs = leaf.tabs.filter((p, idx) => {
    if (idx <= anchorIdx || state.buffers[p]?.isDirty) return true;
    if (!isTransientExternalTabPath(p)) closed.push({ path: p });
    return false;
  });
  if (nextTabs.length === leaf.tabs.length) return state;
  const nextActivePath = leaf.activePath && nextTabs.includes(leaf.activePath) ? leaf.activePath : anchorPath;
  const nextRoot = updateLeafById(state.root, groupId, (current) => ({
    ...current,
    tabs: nextTabs,
    activePath: nextActivePath
  }));
  const nextRecentlyClosed = appendRecentlyClosed(state.recentlyClosed, closed);
  return {
    ...state,
    root: nextRoot,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function closeCleanTabsInGroup(state, groupId) {
  const leaf = findGroupLeaf(state.root, groupId);
  if (!leaf) return state;
  const prevLeaves = listGroupLeaves(state.root);
  const closed = [];
  const nextTabs = leaf.tabs.filter((p) => {
    if (state.buffers[p]?.isDirty) return true;
    if (!isTransientExternalTabPath(p)) closed.push({ path: p });
    return false;
  });
  if (nextTabs.length === leaf.tabs.length) return state;
  const nextActivePath = leaf.activePath && nextTabs.includes(leaf.activePath) ? leaf.activePath : nextTabs[nextTabs.length - 1] ?? null;
  let nextRoot = updateLeafById(state.root, groupId, (current) => ({
    ...current,
    tabs: nextTabs,
    activePath: nextActivePath
  }));
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(
    nextRoot,
    state.activeGroupId,
    prevLeaves,
    groupId
  );
  const nextRecentlyClosed = appendRecentlyClosed(state.recentlyClosed, closed);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function moveTabBetweenGroups(state, fromGroupId, toGroupId, filePath, targetIndex) {
  const fromLeaf = findGroupLeaf(state.root, fromGroupId);
  const toLeaf = findGroupLeaf(state.root, toGroupId);
  if (!fromLeaf || !toLeaf || !fromLeaf.tabs.includes(filePath)) return state;
  if (fromGroupId === toGroupId) {
    const currentIdx = fromLeaf.tabs.indexOf(filePath);
    const without = fromLeaf.tabs.filter((p) => p !== filePath);
    const adjustedIndex = targetIndex === void 0 ? without.length : currentIdx >= 0 && currentIdx < targetIndex ? targetIndex - 1 : targetIndex;
    const boundedIdx2 = Math.max(0, Math.min(without.length, adjustedIndex));
    if (boundedIdx2 === currentIdx) return state;
    without.splice(boundedIdx2, 0, filePath);
    const nextRoot2 = updateLeafById(state.root, fromGroupId, (leaf) => ({
      ...leaf,
      tabs: without,
      activePath: filePath
    }));
    return { ...state, root: nextRoot2, activeGroupId: fromGroupId };
  }
  const prevLeaves = listGroupLeaves(state.root);
  const fromIdx = fromLeaf.tabs.indexOf(filePath);
  const nextFromTabs = fromLeaf.tabs.filter((p) => p !== filePath);
  const nextFromActive = fromLeaf.activePath === filePath ? nextFromTabs[fromIdx] ?? nextFromTabs[fromIdx - 1] ?? null : fromLeaf.activePath;
  const toWithout = toLeaf.tabs.filter((p) => p !== filePath);
  const boundedIdx = targetIndex === void 0 ? toWithout.length : Math.max(0, Math.min(toWithout.length, targetIndex));
  toWithout.splice(boundedIdx, 0, filePath);
  let nextRoot = updateLeafById(state.root, fromGroupId, (leaf) => ({
    ...leaf,
    tabs: nextFromTabs,
    activePath: nextFromActive
  }));
  nextRoot = updateLeafById(nextRoot, toGroupId, (leaf) => ({
    ...leaf,
    tabs: toWithout,
    activePath: filePath
  }));
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(nextRoot, toGroupId, prevLeaves, fromGroupId);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers)
  };
}
function updateBranchSizes(node, branchId, sizes) {
  if (node.kind === "leaf") return node;
  if (node.id === branchId) {
    return { ...node, sizes: normalizeSizes(sizes, node.children.length) };
  }
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const updated = updateBranchSizes(child, branchId, sizes);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...node, children: nextChildren } : node;
}
function resizeBranch(state, branchId, sizes) {
  const nextRoot = updateBranchSizes(state.root, branchId, sizes);
  return nextRoot === state.root ? state : { ...state, root: nextRoot };
}
function markBufferLoaded(state, filePath, content, options) {
  const existing = state.buffers[filePath];
  if (!existing) return state;
  const shouldOverwriteDraft = options?.forceReload || !existing.isDirty;
  const nextDraft = shouldOverwriteDraft ? content : existing.draftContent;
  const nextDirty = nextDraft !== content;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        savedContent: content,
        draftContent: nextDraft,
        mtimeMs: options?.mtimeMs ?? existing.mtimeMs,
        fileSize: options?.fileSize ?? existing.fileSize,
        loaded: true,
        isDirty: nextDirty,
        externalChange: void 0
      }
    }
  };
}
function updateBufferStat(state, filePath, options) {
  const existing = state.buffers[filePath];
  if (!existing) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        mtimeMs: options.mtimeMs ?? existing.mtimeMs,
        fileSize: options.fileSize ?? existing.fileSize
      }
    }
  };
}
function updateBufferDraft(state, filePath, nextDraft) {
  const existing = state.buffers[filePath];
  if (!existing || existing.draftContent === nextDraft) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        draftContent: nextDraft,
        isDirty: nextDraft !== existing.savedContent
      }
    }
  };
}
function markBufferSaved(state, filePath, savedContent, options) {
  const existing = state.buffers[filePath];
  if (!existing) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: {
        ...existing,
        savedContent,
        draftContent: savedContent,
        mtimeMs: options?.mtimeMs ?? existing.mtimeMs,
        fileSize: options?.fileSize ?? existing.fileSize,
        loaded: true,
        isDirty: false,
        externalChange: void 0
      }
    }
  };
}
function markBufferExternalChange(state, filePath, kind) {
  const existing = state.buffers[filePath];
  if (!existing || existing.externalChange === kind) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: { ...existing, externalChange: kind }
    }
  };
}
function clearBufferExternalChange(state, filePath) {
  const existing = state.buffers[filePath];
  if (!existing || existing.externalChange === void 0) return state;
  return {
    ...state,
    buffers: {
      ...state.buffers,
      [filePath]: { ...existing, externalChange: void 0 }
    }
  };
}
function findDirtyBuffersByPrefix(state, targetPath) {
  return Object.values(state.buffers).filter(
    (buf) => buf.isDirty && matchesPathOrPrefix2(buf.path, targetPath)
  );
}
function normalizePathSlashes(raw) {
  return raw.replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "");
}
function renamePathAcrossGroups(state, fromPath, toPath) {
  const normFrom = normalizePathSlashes(fromPath);
  const normTo = normalizePathSlashes(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return state;
  const prefix = `${normFrom}/`;
  const remap = (p) => {
    const norm = normalizePathSlashes(p);
    if (norm === normFrom) return normTo;
    if (norm.startsWith(prefix)) return `${normTo}/${norm.slice(prefix.length)}`;
    return p;
  };
  let changed = false;
  const nextRoot = mapLeaves(state.root, (leaf) => {
    let leafChanged = false;
    const seen = /* @__PURE__ */ new Set();
    const nextTabs = [];
    for (const p of leaf.tabs) {
      const nextPath = remap(p);
      if (nextPath !== p) leafChanged = true;
      if (!seen.has(nextPath)) {
        seen.add(nextPath);
        nextTabs.push(nextPath);
      }
    }
    const nextActive = leaf.activePath ? remap(leaf.activePath) : null;
    if (nextActive !== leaf.activePath) leafChanged = true;
    if (!leafChanged) return leaf;
    changed = true;
    return { ...leaf, tabs: nextTabs, activePath: nextActive };
  });
  const nextBuffers = {};
  for (const [key, buf] of Object.entries(state.buffers)) {
    const nextKey = remap(key);
    if (nextKey !== key) changed = true;
    if (!nextBuffers[nextKey]) {
      nextBuffers[nextKey] = nextKey === key ? buf : { ...buf, path: nextKey };
    }
  }
  let nextRecentlyClosed = state.recentlyClosed;
  if (state.recentlyClosed && state.recentlyClosed.length > 0) {
    const remappedClosed = [];
    for (const item of state.recentlyClosed) {
      const nextPath = remap(item.path);
      if (nextPath !== item.path) changed = true;
      const prevIdx = remappedClosed.findIndex((existing) => existing.path === nextPath);
      if (prevIdx >= 0) remappedClosed.splice(prevIdx, 1);
      remappedClosed.push(nextPath === item.path ? item : { ...item, path: nextPath });
    }
    nextRecentlyClosed = remappedClosed;
  }
  if (!changed) return state;
  return {
    ...state,
    root: nextRoot,
    buffers: nextBuffers,
    ...nextRecentlyClosed ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function closePathsByPrefixAcrossGroups(state, targetPath) {
  const normTarget = normalizePathSlashes(targetPath);
  if (!normTarget) return state;
  const prevLeaves = listGroupLeaves(state.root);
  let changed = false;
  let nextRoot = mapLeaves(state.root, (leaf) => {
    const firstClosedIdx = leaf.tabs.findIndex((p) => matchesPathOrPrefix2(p, normTarget));
    if (firstClosedIdx < 0) return leaf;
    changed = true;
    const nextTabs = leaf.tabs.filter((p) => !matchesPathOrPrefix2(p, normTarget));
    let nextActive = leaf.activePath;
    if (nextActive && matchesPathOrPrefix2(nextActive, normTarget)) {
      nextActive = nextTabs[firstClosedIdx] ?? nextTabs[firstClosedIdx - 1] ?? null;
    }
    return { ...leaf, tabs: nextTabs, activePath: nextActive };
  });
  const nextRecentlyClosed = state.recentlyClosed ? state.recentlyClosed.filter((item) => !matchesPathOrPrefix2(item.path, normTarget)) : void 0;
  const closedPruned = Boolean(state.recentlyClosed) && nextRecentlyClosed !== void 0 && nextRecentlyClosed.length !== state.recentlyClosed?.length;
  if (!changed && !closedPruned) return state;
  nextRoot = collapseEmptySplitLeaves(nextRoot);
  const nextActiveGroupId = resolveValidActiveGroupId(nextRoot, state.activeGroupId, prevLeaves);
  return {
    ...state,
    root: nextRoot,
    activeGroupId: nextActiveGroupId,
    buffers: pruneUnusedBuffers(nextRoot, state.buffers),
    ...nextRecentlyClosed && nextRecentlyClosed.length > 0 ? { recentlyClosed: nextRecentlyClosed } : { recentlyClosed: void 0 }
  };
}
function reopenLastClosedTabInActiveGroup(state) {
  const stack = state.recentlyClosed;
  if (!stack || stack.length === 0) {
    return { state, reopenedPath: null };
  }
  const activeGroup = getActiveGroup(state);
  const activeOpenSet = new Set(activeGroup.tabs);
  const remaining = stack.slice();
  while (remaining.length > 0) {
    const entry = remaining.pop();
    if (!entry || activeOpenSet.has(entry.path)) continue;
    const baseState = {
      ...state,
      recentlyClosed: remaining.length > 0 ? remaining : void 0
    };
    const nextState = openFileInGroup(baseState, entry.path, {
      groupId: activeGroup.id,
      revealLine: entry.line,
      revealColumn: entry.column
    });
    return { state: nextState, reopenedPath: entry.path };
  }
  return { state: { ...state, recentlyClosed: void 0 }, reopenedPath: null };
}
function cycleTabInActiveGroup(state, direction) {
  const activeGroup = getActiveGroup(state);
  if (activeGroup.tabs.length <= 1) return state;
  const activeIdx = activeGroup.activePath ? activeGroup.tabs.indexOf(activeGroup.activePath) : -1;
  const nextIdx = activeIdx < 0 ? direction === "next" ? 0 : activeGroup.tabs.length - 1 : (activeIdx + (direction === "next" ? 1 : -1) + activeGroup.tabs.length) % activeGroup.tabs.length;
  const target = activeGroup.tabs[nextIdx];
  if (!target || target === activeGroup.activePath) return state;
  return openFileInGroup(state, target, { groupId: activeGroup.id });
}
function activateTabByIndexInActiveGroup(state, oneBasedIndex) {
  if (!Number.isInteger(oneBasedIndex) || oneBasedIndex < 1) return state;
  const activeGroup = getActiveGroup(state);
  const target = activeGroup.tabs[oneBasedIndex - 1];
  if (!target || target === activeGroup.activePath) return state;
  return openFileInGroup(state, target, { groupId: activeGroup.id });
}
function serializeNode(node) {
  if (node.kind === "leaf") {
    const tabs = node.tabs.filter((p) => !isTransientExternalTabPath(p)).slice(0, MAX_OPEN_EDITOR_TABS);
    const activePath = node.activePath && tabs.includes(node.activePath) ? node.activePath : tabs[tabs.length - 1] ?? null;
    return { kind: "leaf", id: node.id, tabs, activePath };
  }
  return {
    kind: "branch",
    id: node.id,
    orientation: node.orientation,
    sizes: normalizeSizes(node.sizes, node.children.length),
    children: node.children.map(serializeNode)
  };
}
function serializeEditorGroups(state) {
  return {
    version: 2,
    root: serializeNode(state.root),
    activeGroupId: state.activeGroupId
  };
}
function editorGroupsPersistenceKey(state) {
  return JSON.stringify(serializeEditorGroups(state));
}
function parsePersistedNode(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  if (obj.kind === "leaf") {
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : DEFAULT_GROUP_ID;
    const rawTabs = Array.isArray(obj.tabs) ? obj.tabs : [];
    const tabs = [];
    const seen = /* @__PURE__ */ new Set();
    for (const item of rawTabs) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed || isTransientExternalTabPath(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      tabs.push(trimmed);
      if (tabs.length >= MAX_OPEN_EDITOR_TABS) break;
    }
    const rawActive = typeof obj.activePath === "string" ? obj.activePath.trim() : "";
    const activePath = rawActive && tabs.includes(rawActive) ? rawActive : tabs[tabs.length - 1] ?? null;
    return { kind: "leaf", id, tabs, activePath };
  }
  if (obj.kind === "branch") {
    const orientation = obj.orientation === "vertical" ? "vertical" : "horizontal";
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "branch-1";
    const rawChildren = Array.isArray(obj.children) ? obj.children : [];
    const children = [];
    for (const child of rawChildren) {
      const parsed = parsePersistedNode(child);
      if (parsed) children.push(parsed);
    }
    if (children.length === 0) return null;
    if (children.length === 1) return children[0] ?? null;
    const rawSizes = Array.isArray(obj.sizes) ? obj.sizes.filter((n) => typeof n === "number" && Number.isFinite(n)) : [];
    return {
      kind: "branch",
      id,
      orientation,
      sizes: normalizeSizes(rawSizes, children.length),
      children
    };
  }
  return null;
}
function parsePersistedEditorGroups(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  if (obj.version === 2) {
    const parsedRoot = parsePersistedNode(obj.root);
    if (!parsedRoot) return null;
    const leaves = listGroupLeaves(parsedRoot);
    const rawActiveGroupId = typeof obj.activeGroupId === "string" ? obj.activeGroupId.trim() : "";
    const activeGroupId = rawActiveGroupId && leaves.some((l) => l.id === rawActiveGroupId) ? rawActiveGroupId : leaves[0]?.id ?? DEFAULT_GROUP_ID;
    return { version: 2, root: parsedRoot, activeGroupId };
  }
  const legacy = parsePersistedEditorTabs(raw);
  if (!legacy) return null;
  return {
    version: 2,
    root: {
      kind: "leaf",
      id: DEFAULT_GROUP_ID,
      tabs: legacy.paths,
      activePath: legacy.activePath
    },
    activeGroupId: DEFAULT_GROUP_ID
  };
}
function maxNumericSuffix(ids, prefix) {
  let max = 0;
  for (const id of ids) {
    if (id.startsWith(prefix)) {
      const n = Number.parseInt(id.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max;
}
function collectBranchIds(node, out = []) {
  if (node.kind === "branch") {
    out.push(node.id);
    for (const child of node.children) collectBranchIds(child, out);
  }
  return out;
}
function hydrateEditorGroups(current, persisted) {
  const currentOpenPaths = getAllOpenPaths(current);
  if (currentOpenPaths.length > 0) {
    return current;
  }
  const leaves = listGroupLeaves(persisted.root);
  const buffers = {};
  for (const leaf of leaves) {
    for (const p of leaf.tabs) {
      if (!buffers[p]) buffers[p] = createEmptyBuffer(p);
    }
  }
  const maxGroup = maxNumericSuffix(
    leaves.map((l) => l.id),
    "group-"
  );
  const maxBranch = maxNumericSuffix(collectBranchIds(persisted.root), "branch-");
  return {
    root: persisted.root,
    activeGroupId: resolveValidActiveGroupId(persisted.root, persisted.activeGroupId),
    buffers,
    nextGroupSeq: Math.max(2, maxGroup + 1),
    nextBranchSeq: Math.max(1, maxBranch + 1)
  };
}

// examples/plugins/code-explorer-ide/src/client/SplitLeafPane.tsx
import { Fragment as Fragment2, jsx as jsx4, jsxs as jsxs3 } from "react/jsx-runtime";
function isDependencyReadOnlyPath(filePath) {
  if (filePath.startsWith("@external/")) return true;
  return /(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu, "/"));
}
function SplitLeafPane({
  group,
  groupsState,
  isActiveGroup,
  isSplit,
  projectId,
  sdk,
  editorTabs,
  CodeEditor,
  CodeViewer,
  diagnosticsByFile,
  lspDiagnostics,
  pinnedPaths,
  wrapLines,
  onToggleWrap,
  onTogglePin,
  onRevealInExplorer,
  onRevealInFileManager,
  onCopyRelativePath,
  onCopyName,
  onRequestCloseTab,
  onSplitGroup,
  onCloseGroup,
  onSaveTab,
  onMoveTab,
  onOpenLocation,
  onCursorChange,
  onSelectionChange,
  onFindReferences,
  onMarkersChange,
  onVimCommand,
  editorActionRequest
}) {
  const { t } = usePluginI18n();
  const [loading, setLoading] = useState3(false);
  const [saving, setSaving] = useState3(false);
  const [loadError, setLoadError] = useState3("");
  const loadGenRef = useRef2(0);
  const tabEntries = useMemo4(() => getGroupTabEntries(groupsState, group), [groupsState, group]);
  const activePath = group.activePath ?? "";
  const activeBuffer = activePath ? groupsState.buffers[activePath] : void 0;
  const content = activeBuffer?.draftContent ?? "";
  const isDirty = activeBuffer?.isDirty ?? false;
  const isLoaded = activeBuffer?.loaded ?? false;
  const isReadOnly = Boolean(activePath && isDependencyReadOnlyPath(activePath));
  const revealTarget = activePath ? group.revealByPath?.[activePath] : void 0;
  const fileLspDiagnostics = useMemo4(
    () => activePath ? lspDiagnostics.filter((d) => d.path === activePath) : [],
    [activePath, lspDiagnostics]
  );
  useEffect3(() => {
    if (!activePath || isLoaded) {
      setLoadError("");
      setLoading(false);
      return;
    }
    const gen = loadGenRef.current + 1;
    loadGenRef.current = gen;
    setLoading(true);
    setLoadError("");
    void (async () => {
      try {
        const [st, readRes] = await Promise.all([
          sdk.worker.call("fs.stat", { path: activePath }, { projectId }).catch(() => null),
          sdk.worker.call("fs.readFile", { path: activePath }, { projectId })
        ]);
        if (loadGenRef.current !== gen) return;
        const text = String(readRes?.content ?? "");
        const mtimeMs = typeof st?.mtimeMs === "number" && Number.isFinite(st.mtimeMs) ? st.mtimeMs : void 0;
        const fileSize = st?.size !== void 0 ? Number(st.size) || 0 : text.length;
        editorTabs.markLoaded(activePath, text, { mtimeMs, fileSize, forceReload: false });
      } catch (err) {
        if (loadGenRef.current !== gen) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      } finally {
        if (loadGenRef.current === gen) {
          setLoading(false);
        }
      }
    })();
  }, [activePath, editorTabs, isLoaded, projectId, sdk]);
  const handleSave = useCallback2(
    async (nextContent) => {
      if (!activePath || isReadOnly || saving) return;
      setSaving(true);
      try {
        if (onSaveTab) {
          const ok = await onSaveTab(activePath, nextContent);
          if (!ok) {
            throw new Error(`Failed to save ${activePath}`);
          }
          return;
        }
        const res = await sdk.worker.call(
          "fs.writeFile",
          {
            path: activePath,
            content: nextContent,
            ...activeBuffer?.mtimeMs !== void 0 ? { expectedMtimeMs: activeBuffer.mtimeMs } : {}
          },
          { projectId }
        );
        editorTabs.markSaved(activePath, nextContent, {
          mtimeMs: typeof res?.mtimeMs === "number" ? res.mtimeMs : void 0,
          fileSize: typeof res?.size === "number" ? res.size : nextContent.length
        });
      } catch (err) {
        if (!onSaveTab) {
          sdk.ui.toast({
            message: err instanceof Error ? err.message : String(err),
            tone: "warning",
            durationMs: 3200
          });
        }
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [activeBuffer?.mtimeMs, activePath, editorTabs, isReadOnly, onSaveTab, projectId, saving, sdk]
  );
  const handleFocusPane = useCallback2(() => {
    editorTabs.focusGroup(group.id);
  }, [editorTabs, group.id]);
  return /* @__PURE__ */ jsxs3(
    "div",
    {
      className: "ce-split-pane",
      "data-group-id": group.id,
      "data-active-group": isActiveGroup ? "true" : "false",
      onMouseDown: handleFocusPane,
      children: [
        /* @__PURE__ */ jsx4(
          EditorTabBar,
          {
            groupId: group.id,
            isSplit,
            isActiveGroup,
            tabs: tabEntries,
            activePath: group.activePath,
            diagnosticsByFile,
            pinnedPaths,
            onSelectTab: (filePath) => editorTabs.openTabInGroup(group.id, filePath),
            onRequestCloseTab: (filePath) => onRequestCloseTab(group.id, filePath),
            onCloseOtherTabs: (keepPath) => editorTabs.closeOtherTabsInGroup(group.id, keepPath),
            onCloseTabsToRight: (anchorPath) => editorTabs.closeTabsToRightInGroup(group.id, anchorPath),
            onCloseCleanTabs: () => editorTabs.closeCleanTabsInGroup(group.id),
            onTogglePin,
            onRevealInExplorer,
            onRevealInFileManager,
            onCopyRelativePath,
            onCopyName,
            onSplitRight: (filePath) => onSplitGroup(group.id, "horizontal", filePath),
            onSplitDown: (filePath) => onSplitGroup(group.id, "vertical", filePath),
            onCloseGroup: isSplit ? () => onCloseGroup(group.id) : void 0,
            onMoveTab: (fromGroupId, filePath, targetIndex) => onMoveTab(fromGroupId, group.id, filePath, targetIndex)
          }
        ),
        activePath ? /* @__PURE__ */ jsxs3(Fragment2, { children: [
          /* @__PURE__ */ jsxs3("div", { className: "ce-split-pane-header", children: [
            /* @__PURE__ */ jsx4("span", { className: "ce-split-pane-path", title: activePath, children: activePath }),
            /* @__PURE__ */ jsxs3("div", { className: "ce-split-pane-actions", children: [
              !isReadOnly ? /* @__PURE__ */ jsx4(
                "button",
                {
                  type: "button",
                  className: isDirty ? "ce-btn ce-btn-primary ce-split-save-btn" : "ce-icon-btn",
                  disabled: !isDirty || saving,
                  title: isDirty ? t("editor.saveDirtyTitle") : t("editor.saveCleanTitle"),
                  onClick: () => void handleSave(content).catch(() => void 0),
                  children: isDirty ? /* @__PURE__ */ jsxs3(Fragment2, { children: [
                    /* @__PURE__ */ jsx4(Save, { size: 12, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx4("span", { children: saving ? t("editor.saving") : t("editor.save") })
                  ] }) : /* @__PURE__ */ jsx4(Check, { size: 12, "aria-hidden": "true" })
                }
              ) : null,
              /* @__PURE__ */ jsx4(
                "button",
                {
                  type: "button",
                  className: "ce-icon-btn",
                  "aria-pressed": wrapLines,
                  title: t("editor.wrapTitle"),
                  onClick: onToggleWrap,
                  children: /* @__PURE__ */ jsx4(TextWrap, { size: 12, "aria-hidden": "true" })
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ jsx4("div", { className: "ce-editor-shell", children: loadError ? /* @__PURE__ */ jsx4("div", { className: "ce-error-box", children: loadError }) : CodeEditor ? /* @__PURE__ */ jsx4(
            CodeEditor,
            {
              value: content,
              filePath: activePath,
              projectId,
              readOnly: loading || isReadOnly,
              wrapLines,
              minimap: false,
              height: "100%",
              keepCurrentModel: true,
              viewStateKey: `${group.id}::${activePath}`,
              contentReady: isLoaded,
              revealTarget,
              revealLine: revealTarget?.line,
              revealColumn: revealTarget?.column,
              revealSeq: revealTarget?.requestId,
              editorActionRequest: isActiveGroup ? editorActionRequest : void 0,
              diagnostics: fileLspDiagnostics,
              onFocus: handleFocusPane,
              onChange: (nextValue) => editorTabs.updateDraft(activePath, nextValue),
              onSave: (nextValue) => handleSave(nextValue),
              onOpenLocation,
              onCursorChange: isActiveGroup ? onCursorChange : void 0,
              onSelectionChange: isActiveGroup ? onSelectionChange : void 0,
              onFindReferences,
              onMarkersChange: onMarkersChange ? (markers) => onMarkersChange(activePath, markers) : void 0,
              onVimCommand: isActiveGroup ? onVimCommand : void 0
            }
          ) : /* @__PURE__ */ jsx4(
            CodeViewer,
            {
              code: content,
              language: inferLanguage(activePath),
              filePath: activePath,
              showLineNumbers: true,
              wrapLines,
              maxHeightClassName: "max-h-full"
            }
          ) })
        ] }) : /* @__PURE__ */ jsx4("div", { className: "ce-empty-state", children: /* @__PURE__ */ jsx4("span", { children: t("editor.splitEmptyPane") }) })
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/LspProgressIndicator.tsx
import { useEffect as useEffect4, useMemo as useMemo5, useRef as useRef3, useState as useState4 } from "react";
import { jsx as jsx5, jsxs as jsxs4 } from "react/jsx-runtime";
var MIN_VISIBLE_MS = 450;
var READY_HOLD_MS = 1200;
var SERVER_DISPLAY_NAMES = {
  typescript: "TypeScript",
  pyright: "Pyright",
  ruff: "Ruff",
  "rust-analyzer": "Rust",
  gopls: "Go",
  clangd: "C/C++",
  tailwindcss: "Tailwind",
  eslint: "ESLint",
  biome: "Biome",
  vue: "Vue",
  svelte: "Svelte",
  json: "JSON",
  css: "CSS",
  html: "HTML",
  yaml: "YAML"
};
function formatLspServerDisplayName(serverId) {
  const mapped = SERVER_DISPLAY_NAMES[serverId.toLowerCase()];
  if (mapped) return mapped;
  if (!serverId) return "LSP";
  return serverId.charAt(0).toUpperCase() + serverId.slice(1);
}
function applyLspProgressEvent(prev, event, now = Date.now()) {
  const next = new Map(prev);
  const key = `${event.serverId}\0${event.token}`;
  if (event.phase === "begin") {
    next.set(key, {
      serverId: event.serverId,
      token: event.token,
      kind: event.kind,
      title: event.title,
      ...event.message !== void 0 ? { message: event.message } : {},
      ...event.percentage !== void 0 ? { percentage: event.percentage } : {},
      startedAt: now
    });
  } else if (event.phase === "report") {
    const existing = next.get(key);
    next.set(key, {
      serverId: event.serverId,
      token: event.token,
      kind: existing?.kind ?? event.kind,
      title: event.title || existing?.title || "Indexing",
      ...event.message !== void 0 ? { message: event.message } : existing?.message !== void 0 ? { message: existing.message } : {},
      ...event.percentage !== void 0 ? { percentage: event.percentage } : existing?.percentage !== void 0 ? { percentage: existing.percentage } : {},
      startedAt: existing?.startedAt ?? now
    });
  } else {
    next.delete(key);
  }
  return next;
}
var KIND_PRIORITY = {
  indexing: 0,
  starting: 1,
  querying: 2
};
function selectPrimaryLspProgress(items) {
  if (items.length === 0) return null;
  let best = items[0];
  for (let i = 1; i < items.length; i += 1) {
    const candidate = items[i];
    if (KIND_PRIORITY[candidate.kind] < KIND_PRIORITY[best.kind]) {
      best = candidate;
    }
  }
  return best;
}
function useLspProgressState(sdk, projectId) {
  const [itemsMap, setItemsMap] = useState4(() => /* @__PURE__ */ new Map());
  const [displayItems, setDisplayItems] = useState4([]);
  const [showReady, setShowReady] = useState4(false);
  const shownAtRef = useRef3(null);
  const minHoldTimerRef = useRef3(null);
  const readyTimerRef = useRef3(null);
  useEffect4(() => {
    setItemsMap(/* @__PURE__ */ new Map());
    setDisplayItems([]);
    setShowReady(false);
    shownAtRef.current = null;
    if (minHoldTimerRef.current) {
      clearTimeout(minHoldTimerRef.current);
      minHoldTimerRef.current = null;
    }
    if (readyTimerRef.current) {
      clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }
    if (!projectId) return;
    const diagApi = sdk.workbench?.diagnostics;
    if (!diagApi) return;
    let cancelled = false;
    if (typeof diagApi.getStatus === "function") {
      void diagApi.getStatus({ projectId }).then((res) => {
        if (cancelled || !res.ok) return;
        const initial = res.data.activeProgress;
        if (!initial || initial.length === 0) return;
        setItemsMap((prev) => {
          const next = new Map(prev);
          for (const item of initial) {
            const key = `${item.serverId}\0${item.token}`;
            if (!next.has(key)) {
              next.set(key, item);
            }
          }
          return next;
        });
      }).catch(() => void 0);
    }
    const unsubscribe = typeof diagApi.onProgress === "function" ? diagApi.onProgress(
      (event) => {
        if (cancelled) return;
        setItemsMap((prev) => applyLspProgressEvent(prev, event));
      },
      { projectId }
    ) : void 0;
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [sdk, projectId]);
  const rawItems = useMemo5(() => [...itemsMap.values()], [itemsMap]);
  useEffect4(() => {
    if (rawItems.length > 0) {
      if (minHoldTimerRef.current) {
        clearTimeout(minHoldTimerRef.current);
        minHoldTimerRef.current = null;
      }
      if (readyTimerRef.current) {
        clearTimeout(readyTimerRef.current);
        readyTimerRef.current = null;
      }
      if (shownAtRef.current === null) {
        shownAtRef.current = Date.now();
      }
      setShowReady(false);
      setDisplayItems(rawItems);
      return;
    }
    if (shownAtRef.current === null) {
      setDisplayItems([]);
      return;
    }
    const elapsed = Date.now() - shownAtRef.current;
    const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);
    const transitionToReady = () => {
      minHoldTimerRef.current = null;
      shownAtRef.current = null;
      setDisplayItems([]);
      setShowReady(true);
      readyTimerRef.current = setTimeout(() => {
        readyTimerRef.current = null;
        setShowReady(false);
      }, READY_HOLD_MS);
    };
    if (remaining > 0) {
      minHoldTimerRef.current = setTimeout(transitionToReady, remaining);
    } else {
      transitionToReady();
    }
  }, [rawItems]);
  useEffect4(
    () => () => {
      if (minHoldTimerRef.current) clearTimeout(minHoldTimerRef.current);
      if (readyTimerRef.current) clearTimeout(readyTimerRef.current);
    },
    []
  );
  return {
    items: displayItems,
    isActive: displayItems.length > 0,
    showReady
  };
}
function LspProgressBar({ active }) {
  if (!active) return null;
  return /* @__PURE__ */ jsx5("div", { className: "ce-lsp-topbar", "aria-hidden": "true", children: /* @__PURE__ */ jsx5("div", { className: "ce-lsp-topbar-track" }) });
}
function LspProgressPill({
  items,
  showReady,
  t
}) {
  if (items.length === 0) {
    if (!showReady) return null;
    return /* @__PURE__ */ jsxs4("span", { className: "ce-lsp-progress ce-lsp-progress--ready", role: "status", "aria-live": "polite", children: [
      /* @__PURE__ */ jsx5(
        "svg",
        {
          className: "ce-lsp-check",
          viewBox: "0 0 16 16",
          width: "11",
          height: "11",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: "2",
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          children: /* @__PURE__ */ jsx5("path", { d: "M3.5 8.5l3 3 6-6.5" })
        }
      ),
      /* @__PURE__ */ jsx5("span", { children: t("editor.lspProgressReady") })
    ] });
  }
  const primary = selectPrimaryLspProgress(items);
  const server = formatLspServerDisplayName(primary.serverId);
  let label;
  if (primary.kind === "starting") {
    label = t("editor.lspProgressStarting", { server });
  } else if (primary.kind === "querying") {
    label = t("editor.lspProgressQuerying", { server });
  } else {
    label = t("editor.lspProgressIndexing", { server });
  }
  const pct = typeof primary.percentage === "number" && Number.isFinite(primary.percentage) ? `${Math.max(0, Math.min(100, Math.round(primary.percentage)))}%` : null;
  const tooltip = items.map((item) => {
    const name = formatLspServerDisplayName(item.serverId);
    const detail = item.message ? `${item.title} \u2014 ${item.message}` : item.title;
    const itemPct = typeof item.percentage === "number" && Number.isFinite(item.percentage) ? ` (${Math.max(0, Math.min(100, Math.round(item.percentage)))}%)` : "";
    return `${name}: ${detail}${itemPct}`;
  }).join("\n");
  return /* @__PURE__ */ jsxs4(
    "span",
    {
      className: "ce-lsp-progress ce-lsp-progress--active",
      role: "status",
      "aria-live": "polite",
      title: tooltip,
      children: [
        /* @__PURE__ */ jsxs4(
          "svg",
          {
            className: "ce-lsp-spinner",
            viewBox: "0 0 16 16",
            width: "11",
            height: "11",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "1.8",
            strokeLinecap: "round",
            "aria-hidden": "true",
            children: [
              /* @__PURE__ */ jsx5("circle", { cx: "8", cy: "8", r: "5.5", opacity: "0.22" }),
              /* @__PURE__ */ jsx5("path", { d: "M13.5 8a5.5 5.5 0 0 0-5.5-5.5" })
            ]
          }
        ),
        /* @__PURE__ */ jsx5("span", { className: "ce-lsp-progress-label", children: label }),
        pct ? /* @__PURE__ */ jsx5("span", { className: "ce-lsp-progress-pct", children: pct }) : null,
        items.length > 1 ? /* @__PURE__ */ jsxs4("span", { className: "ce-lsp-progress-extra", children: [
          "+",
          items.length - 1
        ] }) : null
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/VimCheatsheetModal.tsx
import { useEffect as useEffect5, useMemo as useMemo6, useRef as useRef4, useState as useState5 } from "react";

// shared/editor-extensions/catalog-vim.ts
var BUILTIN_VIM_EXTENSIONS = [
  {
    id: "builtin.vim-relative-numbers",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimRelativeNumbers.name",
    descriptionKey: "editorExtensions.items.vimRelativeNumbers.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-folding",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimFolding.name",
    descriptionKey: "editorExtensions.items.vimFolding.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-comment",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimComment.name",
    descriptionKey: "editorExtensions.items.vimComment.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-clipboard",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimClipboard.name",
    descriptionKey: "editorExtensions.items.vimClipboard.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false,
    settingsSchema: [
      {
        key: "unnamedplus",
        type: "boolean",
        labelKey: "editorExtensions.settings.vimClipboardUnnamedplus.label",
        descriptionKey: "editorExtensions.settings.vimClipboardUnnamedplus.description",
        defaultValue: false
      }
    ]
  },
  {
    id: "builtin.vim-tab-navigation",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimTabNavigation.name",
    descriptionKey: "editorExtensions.items.vimTabNavigation.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-escape-clear-search",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimEscapeClearSearch.name",
    descriptionKey: "editorExtensions.items.vimEscapeClearSearch.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-insert-escape",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimInsertEscape.name",
    descriptionKey: "editorExtensions.items.vimInsertEscape.description",
    languages: ["*"],
    defaultEnabled: false,
    installable: false,
    settingsSchema: [
      {
        key: "sequence",
        type: "enum",
        labelKey: "editorExtensions.settings.vimInsertEscapeSequence.label",
        descriptionKey: "editorExtensions.settings.vimInsertEscapeSequence.description",
        defaultValue: "jk",
        enumValues: ["jk", "jj"]
      }
    ]
  },
  {
    id: "builtin.vim-center-on-search",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimCenterOnSearch.name",
    descriptionKey: "editorExtensions.items.vimCenterOnSearch.description",
    languages: ["*"],
    defaultEnabled: false,
    installable: false
  },
  {
    id: "builtin.vim-move-and-indent",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimMoveAndIndent.name",
    descriptionKey: "editorExtensions.items.vimMoveAndIndent.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-diagnostic-nav",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimDiagnosticNav.name",
    descriptionKey: "editorExtensions.items.vimDiagnosticNav.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  },
  {
    id: "builtin.vim-cheatsheet",
    kind: "vim-extension",
    nameKey: "editorExtensions.items.vimCheatsheet.name",
    descriptionKey: "editorExtensions.items.vimCheatsheet.description",
    languages: ["*"],
    defaultEnabled: true,
    installable: false
  }
];

// shared/editor-extensions/vim-cheatsheet.ts
var VIM_CHEATSHEET_CATEGORIES = [
  { id: "workbench", label: { zh: "\u6587\u4EF6\u4E0E\u5DE5\u4F5C\u53F0", en: "Files & Workbench" } },
  { id: "navigation", label: { zh: "\u4EE3\u7801\u5BFC\u822A\u4E0E LSP", en: "Navigation & LSP" } },
  { id: "viewport-folding", label: { zh: "\u89C6\u53E3\u4E0E\u4EE3\u7801\u6298\u53E0", en: "Viewport & Folding" } },
  { id: "editing", label: { zh: "\u7F16\u8F91\u4E0E\u526A\u8D34\u677F", en: "Editing & Clipboard" } }
];
var CORE_NAME = { zh: "Vim \u6838\u5FC3\u5185\u7F6E", en: "Vim Core" };
var STATIC_SEEDS = [
  // 1. 文件与工作台
  {
    id: "core.ex.save",
    category: "workbench",
    keys: [":w", ":wa"],
    mode: "Ex",
    title: { zh: "\u4FDD\u5B58\u5F53\u524D\u6587\u4EF6 / \u4FDD\u5B58\u5168\u90E8", en: "Save file / Save all" },
    description: { zh: "\u89E6\u53D1\u5F53\u524D\u7F16\u8F91\u5668\u4FDD\u5B58\u6216\u4FDD\u5B58\u6240\u6709\u5DF2\u4FEE\u6539\u6807\u7B7E\u9875", en: "Save active buffer or all dirty tabs" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "core.ex.quit",
    category: "workbench",
    keys: [":q", ":wq"],
    mode: "Ex",
    title: { zh: "\u5173\u95ED\u6807\u7B7E / \u4FDD\u5B58\u5E76\u5173\u95ED", en: "Close tab / Save & close" },
    description: { zh: "\u5173\u95ED\u5F53\u524D\u7F16\u8F91\u5668\u6807\u7B7E\u9875\uFF0C:wq \u4F1A\u5148\u7B49\u5F85\u4FDD\u5B58\u5B8C\u6210", en: "Close active tab; :wq waits for save first" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "core.leader.files",
    category: "workbench",
    keys: ["<Space>ff", "<Space>fg", "<Space>e"],
    mode: "Normal",
    title: { zh: "\u5FEB\u901F\u6253\u5F00 / \u5168\u5C40\u641C\u7D22 / \u6587\u4EF6\u6811", en: "Quick Open / Workspace Search / Explorer" },
    description: { zh: "Neovim Leader \u952E\u5FEB\u901F\u5524\u8D77\u5DE5\u4F5C\u53F0\u6587\u4EF6\u8DF3\u8F6C\u3001\u5168\u6587\u68C0\u7D22\u4E0E\u4FA7\u680F\u6587\u4EF6\u6811", en: "Leader shortcuts for Quick Open, global search, and file tree focus" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "ext.tabNavigation",
    category: "workbench",
    keys: ["gt", "gT"],
    mode: "Normal",
    title: { zh: "\u5207\u6362\u4E0B\u4E00\u4E2A / \u4E0A\u4E00\u4E2A\u6807\u7B7E\u9875", en: "Next / Previous tab" },
    description: { zh: "\u5728\u5F53\u524D\u5DE5\u4F5C\u53F0\u5DF2\u6253\u5F00\u7684\u6587\u4EF6\u6807\u7B7E\u95F4\u5FAA\u73AF\u5207\u6362", en: "Cycle forward or backward across open editor tabs" },
    extensionId: "builtin.vim-tab-navigation",
    extensionName: { zh: "\u6807\u7B7E\u9875\u5207\u6362", en: "Tab Navigation" }
  },
  {
    id: "ext.cheatsheet",
    category: "workbench",
    keys: ["g?", "<Space>?"],
    mode: "Normal",
    title: { zh: "\u6253\u5F00 Vim \u5FEB\u6377\u952E\u5E2E\u52A9\u9762\u677F", en: "Open Vim keymap cheatsheet" },
    description: { zh: "\u67E5\u770B\u5F53\u524D\u5DF2\u542F\u7528 Vim \u6269\u5C55\u7684\u5206\u7C7B\u5FEB\u6377\u952E\u8BF4\u660E\u4E0E\u5B9E\u65F6\u641C\u7D22", en: "Inspect and search active Vim extension shortcuts by category" },
    extensionId: "builtin.vim-cheatsheet",
    extensionName: { zh: "Vim \u5FEB\u6377\u952E\u5E2E\u52A9\u9762\u677F", en: "Vim Cheatsheet" }
  },
  // 2. 代码导航与 LSP
  {
    id: "core.lsp.goto",
    category: "navigation",
    keys: ["gd", "gI", "gy", "gr"],
    mode: "Normal",
    title: { zh: "\u5B9A\u4E49 / \u5B9E\u73B0 / \u7C7B\u578B\u5B9A\u4E49 / \u5F15\u7528", en: "Definition / Implementation / Type / References" },
    description: { zh: "\u4F7F\u7528 LSP \u8DF3\u8F6C\u5230\u7B26\u53F7\u5B9A\u4E49\u3001\u63A5\u53E3\u5B9E\u73B0\u3001\u7C7B\u578B\u5B9A\u4E49\u6216\u67E5\u627E\u5168\u90E8\u5F15\u7528", en: "Jump via LSP to definition, implementation, type definition, or references" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "core.lsp.hover",
    category: "navigation",
    keys: ["K"],
    mode: "Normal",
    title: { zh: "\u67E5\u770B\u7B26\u53F7\u60AC\u505C\u6587\u6863", en: "Show symbol hover" },
    description: { zh: "\u5728\u5149\u6807\u5904\u5F39\u51FA\u7C7B\u578B\u7B7E\u540D\u4E0E\u6587\u6863\u8BF4\u660E", en: "Show hover signature and documentation at cursor" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "core.history",
    category: "navigation",
    keys: ["<C-o>", "<C-i>"],
    mode: "Normal",
    title: { zh: "\u8DE8\u6587\u4EF6\u8DF3\u8F6C\u540E\u9000 / \u524D\u8FDB", en: "Jump back / forward" },
    description: { zh: "\u5728\u4EE3\u7801\u8DF3\u8F6C\u5386\u53F2\u4E2D\u56DE\u5230\u4E0A\u4E00\u4F4D\u7F6E\u6216\u524D\u8FDB\u5230\u4E0B\u4E00\u4F4D\u7F6E", en: "Navigate backward or forward across jump history" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "ext.diagnosticNav",
    category: "navigation",
    keys: ["[d", "]d"],
    mode: "Normal",
    title: { zh: "\u4E0A\u4E00\u6761 / \u4E0B\u4E00\u6761\u8BCA\u65AD\u95EE\u9898", en: "Previous / Next diagnostic" },
    description: { zh: "\u5728\u5F53\u524D\u6587\u4EF6\u7684\u9519\u8BEF\u4E0E\u8B66\u544A\u6807\u8BB0\u95F4\u5FEB\u901F\u8DF3\u8F6C", en: "Jump to previous or next error/warning marker" },
    extensionId: "builtin.vim-diagnostic-nav",
    extensionName: { zh: "\u8BCA\u65AD\u8DF3\u8F6C", en: "Diagnostic Nav" }
  },
  // 3. 视口与代码折叠
  {
    id: "core.viewport",
    category: "viewport-folding",
    keys: ["zz", "zt", "zb"],
    mode: "Normal",
    title: { zh: "\u5149\u6807\u884C\u5C45\u4E2D / \u7F6E\u9876 / \u7F6E\u5E95", en: "Center / Top / Bottom cursor line" },
    description: { zh: "\u6EDA\u52A8\u89C6\u53E3\u5C06\u5F53\u524D\u5149\u6807\u6240\u5728\u884C\u5BF9\u9F50\u5230\u5C4F\u5E55\u4E2D\u592E\u3001\u9876\u90E8\u6216\u5E95\u90E8", en: "Scroll viewport to align current line to center, top, or bottom" },
    extensionId: null,
    extensionName: CORE_NAME
  },
  {
    id: "ext.folding.toggle",
    category: "viewport-folding",
    keys: ["za", "zc", "zo"],
    mode: "Normal",
    title: { zh: "\u5207\u6362 / \u6298\u53E0 / \u5C55\u5F00\u5F53\u524D\u4EE3\u7801\u5757", en: "Toggle / Fold / Unfold block" },
    description: { zh: "\u63A7\u5236\u5149\u6807\u6240\u5728\u4EE3\u7801\u5757\u6216\u4F5C\u7528\u57DF\u7684\u6298\u53E0\u72B6\u6001", en: "Toggle, collapse, or expand the current code block" },
    extensionId: "builtin.vim-folding",
    extensionName: { zh: "\u4EE3\u7801\u6298\u53E0", en: "Code Folding" }
  },
  {
    id: "ext.folding.all",
    category: "viewport-folding",
    keys: ["zC", "zO", "zM", "zR"],
    mode: "Normal",
    title: { zh: "\u9012\u5F52\u6298\u53E0\u5C55\u5F00 / \u5168\u6587\u4EF6\u6298\u53E0\u5C55\u5F00", en: "Recursive / All fold & unfold" },
    description: { zh: "zC/zO \u9012\u5F52\u64CD\u4F5C\u5F53\u524D\u5757\u53CA\u5B50\u5757\uFF0CzM/zR \u6298\u53E0\u6216\u5C55\u5F00\u6574\u4E2A\u6587\u4EF6", en: "zC/zO act recursively; zM/zR fold or unfold the entire file" },
    extensionId: "builtin.vim-folding",
    extensionName: { zh: "\u4EE3\u7801\u6298\u53E0", en: "Code Folding" }
  },
  {
    id: "ext.relativeNumbers",
    category: "viewport-folding",
    keys: ["5j", "8k"],
    mode: "Normal",
    title: { zh: "\u6DF7\u5408\u76F8\u5BF9\u884C\u53F7\u8DF3\u8F6C\u8F85\u52A9", en: "Hybrid relative line numbers" },
    description: { zh: "\u5DE6\u4FA7\u884C\u53F7\u69FD\u663E\u793A\u5F53\u524D\u884C\u7EDD\u5BF9\u884C\u53F7\u4E0E\u4E0A\u4E0B\u884C\u76F8\u5BF9\u8DDD\u79BB\uFF0C\u914D\u5408\u6570\u5B57+j/k \u7CBE\u51C6\u8DF3\u8F6C", en: "Shows absolute line number on cursor line and relative distances elsewhere" },
    extensionId: "builtin.vim-relative-numbers",
    extensionName: { zh: "\u6DF7\u5408\u76F8\u5BF9\u884C\u53F7", en: "Relative Line Numbers" }
  },
  {
    id: "ext.centerOnSearch",
    category: "viewport-folding",
    keys: ["n", "N"],
    mode: "Normal",
    title: { zh: "\u641C\u7D22\u8DF3\u8F6C\u540E\u81EA\u52A8\u5C45\u4E2D", en: "Center viewport on search" },
    description: { zh: "\u6309 n / N \u8DF3\u8F6C\u5230\u4E0B\u4E00\u4E2A\u6216\u4E0A\u4E00\u4E2A\u641C\u7D22\u7ED3\u679C\u540E\u81EA\u52A8\u5C06\u5149\u6807\u884C\u5C45\u4E2D", en: "Automatically centers the cursor line after jumping with n or N" },
    extensionId: "builtin.vim-center-on-search",
    extensionName: { zh: "\u641C\u7D22\u8DF3\u8F6C\u81EA\u52A8\u5C45\u4E2D", en: "Center on Search" }
  },
  // 4. 编辑与剪贴板
  {
    id: "ext.comment",
    category: "editing",
    keys: ["gcc", "gc"],
    mode: "Normal",
    title: { zh: "\u5207\u6362\u884C\u6CE8\u91CA / \u9009\u533A\u6CE8\u91CA", en: "Toggle line / selection comment" },
    description: { zh: "Normal \u6A21\u5F0F\u6309 gcc \u6CE8\u91CA\u5F53\u524D\u884C\uFF0CVisual \u6A21\u5F0F\u9009\u4E2D\u540E\u6309 gc \u6279\u91CF\u6CE8\u91CA", en: "gcc toggles current line comment in Normal mode; gc comments selection in Visual mode" },
    extensionId: "builtin.vim-comment",
    extensionName: { zh: "\u4EE3\u7801\u6CE8\u91CA\u64CD\u4F5C\u7B26", en: "Comment Operator" }
  },
  {
    id: "ext.moveAndIndent",
    category: "editing",
    keys: ["J", "K", ">", "<"],
    mode: "Visual",
    title: { zh: "\u79FB\u52A8\u9009\u4E2D\u884C / \u8C03\u6574\u7F29\u8FDB", en: "Move selected lines / Indent" },
    description: { zh: "Visual \u6A21\u5F0F\u4E0B J/K \u5411\u4E0B\u6216\u5411\u4E0A\u79FB\u52A8\u9009\u4E2D\u884C\uFF0C>/< \u589E\u52A0\u6216\u51CF\u5C11\u7F29\u8FDB", en: "Move selected lines down/up with J/K and indent/outdent with >/< in Visual mode" },
    extensionId: "builtin.vim-move-and-indent",
    extensionName: { zh: "Visual \u79FB\u52A8\u884C\u4E0E\u7F29\u8FDB", en: "Visual Move & Indent" }
  },
  {
    id: "ext.escapeClearSearch",
    category: "editing",
    keys: ["<Esc>"],
    mode: "Normal",
    title: { zh: "\u6E05\u9664\u641C\u7D22\u9AD8\u4EAE", en: "Clear search highlights" },
    description: { zh: "Normal \u6A21\u5F0F\u4E0B\u6309 Esc \u81EA\u52A8\u6267\u884C :nohlsearch \u6E05\u9664\u9AD8\u4EAE", en: "Pressing Esc in Normal mode clears active search highlights" },
    extensionId: "builtin.vim-escape-clear-search",
    extensionName: { zh: "Esc \u6E05\u9664\u641C\u7D22\u9AD8\u4EAE", en: "Esc Clears Search" }
  }
];
function buildActiveVimCheatsheet(snapshot, options) {
  const includeDisabled = Boolean(options?.includeDisabled);
  const byId = new Map((snapshot?.items ?? []).map((item) => [item.manifest.id, item]));
  const manifestById = new Map(BUILTIN_VIM_EXTENSIONS.map((m) => [m.id, m]));
  const isExtensionEnabled = (id) => {
    const runtime = byId.get(id);
    if (runtime) return runtime.effectiveEnabled;
    return manifestById.get(id)?.defaultEnabled ?? true;
  };
  const getSetting = (id, key) => byId.get(id)?.effectiveSettings?.[key];
  const entries = STATIC_SEEDS.map((seed) => ({
    ...seed,
    enabled: seed.extensionId ? isExtensionEnabled(seed.extensionId) : true
  }));
  const clipboardEnabled = isExtensionEnabled("builtin.vim-clipboard");
  const unnamedplus = clipboardEnabled && Boolean(getSetting("builtin.vim-clipboard", "unnamedplus"));
  entries.push({
    id: "ext.clipboard",
    category: "editing",
    keys: unnamedplus ? ['"+y', '"+p', "y / p"] : ['"+y', '"+p', '"*y'],
    mode: "Normal",
    title: { zh: "\u7CFB\u7EDF\u526A\u8D34\u677F\u590D\u5236 / \u7C98\u8D34", en: "System clipboard yank / paste" },
    description: unnamedplus ? {
      zh: '\u5DF2\u542F\u7528 unnamedplus\uFF1A\u5E38\u89C4 y/p \u4E0E "+ \u5BC4\u5B58\u5668\u5747\u76F4\u901A\u7CFB\u7EDF\u526A\u8D34\u677F',
      en: 'unnamedplus active: standard y/p and "+ register sync directly with OS clipboard'
    } : {
      zh: '\u901A\u8FC7 "+ \u6216 "* \u5BC4\u5B58\u5668\u8BFB\u5199\u7CFB\u7EDF\u526A\u8D34\u677F\uFF08\u53EF\u5728\u6269\u5C55\u8BBE\u7F6E\u5F00\u542F unnamedplus\uFF09',
      en: 'Read/write OS clipboard via "+ or "* registers (enable unnamedplus in settings)'
    },
    extensionId: "builtin.vim-clipboard",
    extensionName: { zh: "\u7CFB\u7EDF\u526A\u8D34\u677F\u5BC4\u5B58\u5668", en: "System Clipboard" },
    enabled: clipboardEnabled
  });
  const insertEscapeEnabled = isExtensionEnabled("builtin.vim-insert-escape");
  const rawSeq = getSetting("builtin.vim-insert-escape", "sequence");
  const seq = rawSeq === "jj" ? "jj" : "jk";
  entries.push({
    id: "ext.insertEscape",
    category: "editing",
    keys: [seq],
    mode: "Insert",
    title: { zh: "\u63D2\u5165\u6A21\u5F0F\u53CC\u952E\u9000\u51FA", en: "Two-key Insert mode escape" },
    description: {
      zh: `\u5728 Insert \u6A21\u5F0F\u4E0B\u5FEB\u901F\u8FDE\u6309 ${seq} \u8FD4\u56DE Normal \u6A21\u5F0F`,
      en: `Press ${seq} quickly in Insert mode to return to Normal mode`
    },
    extensionId: "builtin.vim-insert-escape",
    extensionName: { zh: "\u63D2\u5165\u6A21\u5F0F\u53CC\u952E\u9000\u51FA", en: "Insert Escape Sequence" },
    enabled: insertEscapeEnabled
  });
  const totalExtensionCount = BUILTIN_VIM_EXTENSIONS.length;
  const enabledExtensionCount = BUILTIN_VIM_EXTENSIONS.filter(
    (ext) => isExtensionEnabled(ext.id)
  ).length;
  return {
    categories: VIM_CHEATSHEET_CATEGORIES,
    entries: includeDisabled ? entries : entries.filter((entry) => entry.enabled),
    enabledExtensionCount,
    totalExtensionCount
  };
}
function filterVimCheatsheetEntries(entries, filter) {
  const category = filter.category ?? "all";
  const q = (filter.query ?? "").trim().toLowerCase();
  return entries.filter((entry) => {
    if (category !== "all" && entry.category !== category) return false;
    if (!q) return true;
    const haystack = [
      ...entry.keys,
      entry.mode,
      entry.title.zh,
      entry.title.en,
      entry.description.zh,
      entry.description.en,
      entry.extensionName.zh,
      entry.extensionName.en
    ].join(" ").toLowerCase();
    return haystack.includes(q);
  });
}

// examples/plugins/code-explorer-ide/src/client/VimCheatsheetModal.tsx
import { jsx as jsx6, jsxs as jsxs5 } from "react/jsx-runtime";
function VimCheatsheetModal({
  snapshot,
  onClose,
  onOpenVimExtensions
}) {
  const { locale, t } = usePluginI18n();
  const lang = locale === "zh" ? "zh" : "en";
  const [query, setQuery] = useState5("");
  const [category, setCategory] = useState5("all");
  const [showDisabled, setShowDisabled] = useState5(false);
  const searchInputRef = useRef4(null);
  useEffect5(() => {
    searchInputRef.current?.focus();
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);
  const cheatsheet = useMemo6(
    () => buildActiveVimCheatsheet(snapshot, { includeDisabled: showDisabled }),
    [snapshot, showDisabled]
  );
  const filtered = useMemo6(
    () => filterVimCheatsheetEntries(cheatsheet.entries, { category, query, locale: lang }),
    [cheatsheet.entries, category, query, lang]
  );
  const grouped = useMemo6(() => {
    return cheatsheet.categories.map((cat) => ({
      category: cat,
      items: filtered.filter((item) => item.category === cat.id)
    })).filter((group) => group.items.length > 0);
  }, [cheatsheet.categories, filtered]);
  return /* @__PURE__ */ jsx6(
    "div",
    {
      className: "ce-vim-sheet-backdrop",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("vimCheatsheet.title"),
      onClick: (ev) => {
        if (ev.target === ev.currentTarget) onClose();
      },
      children: /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-modal", children: [
        /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-header", children: [
          /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-title-wrap", children: [
            /* @__PURE__ */ jsx6(Keyboard, { size: 15, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6("h3", { className: "ce-vim-sheet-title", children: t("vimCheatsheet.title") }),
            /* @__PURE__ */ jsx6("span", { className: "ce-vim-sheet-badge", children: t("vimCheatsheet.activeCount", {
              enabled: cheatsheet.enabledExtensionCount,
              total: cheatsheet.totalExtensionCount
            }) })
          ] }),
          /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-header-actions", children: [
            onOpenVimExtensions && /* @__PURE__ */ jsx6(
              "button",
              {
                type: "button",
                className: "ce-btn ce-btn-outline ce-vim-sheet-manage-btn",
                onClick: () => {
                  onClose();
                  onOpenVimExtensions();
                },
                children: t("vimCheatsheet.manageExtensions")
              }
            ),
            /* @__PURE__ */ jsx6(
              "button",
              {
                type: "button",
                className: "ce-icon-btn",
                "aria-label": t("vimCheatsheet.close"),
                title: t("vimCheatsheet.close"),
                onClick: onClose,
                children: /* @__PURE__ */ jsx6(X, { size: 14, "aria-hidden": "true" })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-toolbar", children: [
          /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-search-wrap", children: [
            /* @__PURE__ */ jsx6(Search, { size: 13, className: "ce-vim-sheet-search-icon", "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6(
              "input",
              {
                ref: searchInputRef,
                type: "text",
                className: "ce-input ce-vim-sheet-search",
                value: query,
                onChange: (ev) => setQuery(ev.target.value),
                placeholder: t("vimCheatsheet.searchPlaceholder"),
                "aria-label": t("vimCheatsheet.searchPlaceholder")
              }
            )
          ] }),
          /* @__PURE__ */ jsxs5("label", { className: "ce-vim-sheet-toggle-disabled", children: [
            /* @__PURE__ */ jsx6(
              "input",
              {
                type: "checkbox",
                checked: showDisabled,
                onChange: (ev) => setShowDisabled(ev.target.checked)
              }
            ),
            /* @__PURE__ */ jsx6("span", { children: t("vimCheatsheet.showDisabled") })
          ] })
        ] }),
        /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-tabs", role: "tablist", "aria-label": t("vimCheatsheet.categoriesAria"), children: [
          /* @__PURE__ */ jsx6(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": category === "all",
              className: "ce-ext-tab",
              "data-active": category === "all",
              onClick: () => setCategory("all"),
              children: t("vimCheatsheet.categoryAll")
            }
          ),
          cheatsheet.categories.map((cat) => /* @__PURE__ */ jsx6(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": category === cat.id,
              className: "ce-ext-tab",
              "data-active": category === cat.id,
              onClick: () => setCategory(cat.id),
              children: cat.label[lang]
            },
            cat.id
          ))
        ] }),
        /* @__PURE__ */ jsx6("div", { className: "ce-vim-sheet-body", children: grouped.length === 0 ? /* @__PURE__ */ jsx6("div", { className: "ce-vim-sheet-empty", children: t("vimCheatsheet.empty") }) : grouped.map(({ category: cat, items }) => /* @__PURE__ */ jsxs5("section", { className: "ce-vim-sheet-section", children: [
          /* @__PURE__ */ jsx6("h4", { className: "ce-vim-sheet-section-title", children: cat.label[lang] }),
          /* @__PURE__ */ jsx6("div", { className: "ce-vim-sheet-list", children: items.map((item) => /* @__PURE__ */ jsxs5(
            "div",
            {
              className: "ce-vim-sheet-row",
              "data-disabled": !item.enabled,
              children: [
                /* @__PURE__ */ jsx6("div", { className: "ce-vim-sheet-keys", children: item.keys.map((k) => /* @__PURE__ */ jsx6("kbd", { className: "ce-vim-kbd", children: k }, k)) }),
                /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-info", children: [
                  /* @__PURE__ */ jsxs5("div", { className: "ce-vim-sheet-row-top", children: [
                    /* @__PURE__ */ jsx6("span", { className: "ce-vim-sheet-row-title", children: item.title[lang] }),
                    /* @__PURE__ */ jsx6("span", { className: "ce-vim-sheet-mode", "data-mode": item.mode.toLowerCase(), children: item.mode }),
                    /* @__PURE__ */ jsxs5("span", { className: "ce-vim-sheet-ext-tag", children: [
                      item.extensionName[lang],
                      !item.enabled ? ` \xB7 ${t("vimCheatsheet.disabledTag")}` : ""
                    ] })
                  ] }),
                  /* @__PURE__ */ jsx6("p", { className: "ce-vim-sheet-row-desc", children: item.description[lang] })
                ] })
              ]
            },
            item.id
          )) })
        ] }, cat.id)) })
      ] })
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/media-preview-utils.ts
var BUILTIN_VIEWER_MEDIA = "builtin.media-preview";
var BUILTIN_VIEWER_MARKDOWN = "builtin.markdown-preview";
var BUILTIN_VIEWER_CODE = "builtin.code-editor";
var MAX_INLINE_MEDIA_PREVIEW_BYTES = 500 * 1024 * 1024;
var MEDIA_EXTENSION_MAP = Object.freeze({
  png: {
    kind: "image",
    mimeType: "image/png",
    label: "PNG",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  jpg: {
    kind: "image",
    mimeType: "image/jpeg",
    label: "JPEG",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  jpeg: {
    kind: "image",
    mimeType: "image/jpeg",
    label: "JPEG",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  gif: {
    kind: "image",
    mimeType: "image/gif",
    label: "GIF",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  webp: {
    kind: "image",
    mimeType: "image/webp",
    label: "WebP",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  bmp: {
    kind: "image",
    mimeType: "image/bmp",
    label: "BMP",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  ico: {
    kind: "image",
    mimeType: "image/x-icon",
    label: "ICO",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  avif: {
    kind: "image",
    mimeType: "image/avif",
    label: "AVIF",
    previewFileType: "image",
    supportsSourceToggle: false
  },
  svg: {
    kind: "svg",
    mimeType: "image/svg+xml",
    label: "SVG",
    previewFileType: "image",
    supportsSourceToggle: true
  },
  mp4: {
    kind: "video",
    mimeType: "video/mp4",
    label: "MP4",
    previewFileType: "video",
    supportsSourceToggle: false
  },
  webm: {
    kind: "video",
    mimeType: "video/webm",
    label: "WebM",
    previewFileType: "video",
    supportsSourceToggle: false
  },
  mov: {
    kind: "video",
    mimeType: "video/quicktime",
    label: "MOV",
    previewFileType: "video",
    supportsSourceToggle: false
  },
  mp3: {
    kind: "audio",
    mimeType: "audio/mpeg",
    label: "MP3",
    previewFileType: "audio",
    supportsSourceToggle: false
  },
  wav: {
    kind: "audio",
    mimeType: "audio/wav",
    label: "WAV",
    previewFileType: "audio",
    supportsSourceToggle: false
  },
  ogg: {
    kind: "audio",
    mimeType: "audio/ogg",
    label: "OGG",
    previewFileType: "audio",
    supportsSourceToggle: false
  },
  m4a: {
    kind: "audio",
    mimeType: "audio/mp4",
    label: "M4A",
    previewFileType: "audio",
    supportsSourceToggle: false
  },
  flac: {
    kind: "audio",
    mimeType: "audio/flac",
    label: "FLAC",
    previewFileType: "audio",
    supportsSourceToggle: false
  },
  pdf: {
    kind: "pdf",
    mimeType: "application/pdf",
    label: "PDF",
    previewFileType: "pdf",
    supportsSourceToggle: false
  },
  docx: {
    kind: "docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    label: "DOCX",
    previewFileType: "docx",
    supportsSourceToggle: false
  },
  xlsx: {
    kind: "spreadsheet",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    label: "XLSX",
    previewFileType: "xlsx",
    supportsSourceToggle: false
  },
  xls: {
    kind: "spreadsheet",
    mimeType: "application/vnd.ms-excel",
    label: "XLS",
    previewFileType: "xls",
    supportsSourceToggle: false
  },
  xlsm: {
    kind: "spreadsheet",
    mimeType: "application/vnd.ms-excel.sheet.macroEnabled.12",
    label: "XLSM",
    previewFileType: "xlsx",
    supportsSourceToggle: false
  },
  ods: {
    kind: "spreadsheet",
    mimeType: "application/vnd.oasis.opendocument.spreadsheet",
    label: "ODS",
    previewFileType: "xlsx",
    supportsSourceToggle: false
  },
  csv: {
    kind: "csv",
    mimeType: "text/csv",
    label: "CSV",
    previewFileType: "csv",
    supportsSourceToggle: true
  },
  tsv: {
    kind: "csv",
    mimeType: "text/tab-separated-values",
    label: "TSV",
    previewFileType: "xlsx",
    supportsSourceToggle: true
  },
  pptx: {
    kind: "pptx",
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    label: "PPTX",
    previewFileType: "pptx",
    supportsSourceToggle: false,
    exemptFromSizeLimit: true
  },
  rtf: {
    kind: "docx",
    mimeType: "application/rtf",
    label: "RTF",
    previewFileType: "rtf",
    supportsSourceToggle: false
  },
  epub: {
    kind: "pdf",
    mimeType: "application/epub+zip",
    label: "EPUB",
    previewFileType: "epub",
    supportsSourceToggle: false
  },
  zip: {
    kind: "archive",
    mimeType: "application/zip",
    label: "ZIP",
    previewFileType: "zip",
    supportsSourceToggle: false,
    exemptFromSizeLimit: true
  },
  "tar.gz": {
    kind: "archive",
    mimeType: "application/gzip",
    label: "TAR.GZ",
    previewFileType: "zip",
    supportsSourceToggle: false,
    exemptFromSizeLimit: true
  },
  tgz: {
    kind: "archive",
    mimeType: "application/gzip",
    label: "TGZ",
    previewFileType: "zip",
    supportsSourceToggle: false,
    exemptFromSizeLimit: true
  },
  tar: {
    kind: "archive",
    mimeType: "application/x-tar",
    label: "TAR",
    previewFileType: "zip",
    supportsSourceToggle: false,
    exemptFromSizeLimit: true
  }
});
var BINARY_FALLBACK_EXTENSIONS = /* @__PURE__ */ new Set([
  "ppt",
  "doc",
  "rar",
  "7z",
  "gz",
  "bz2",
  "xz",
  "dmg",
  "pkg",
  "exe",
  "msi",
  "dll",
  "so",
  "dylib",
  "bin",
  "iso",
  "img",
  "apk",
  "ipa",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "sqlite",
  "db",
  "wasm",
  "pyc",
  "class",
  "jar",
  "o",
  "a"
]);
function extractFileExtension(filePath) {
  const normalized = filePath.replace(/\\/gu, "/");
  const name = normalized.slice(normalized.lastIndexOf("/") + 1);
  if (name.toLowerCase().endsWith(".tar.gz") && name.length > 7) {
    return "tar.gz";
  }
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}
function classifyEditorFile(filePath) {
  const ext = extractFileExtension(filePath);
  const descriptor = ext ? MEDIA_EXTENSION_MAP[ext] : void 0;
  if (!descriptor) {
    if (ext && BINARY_FALLBACK_EXTENSIONS.has(ext)) {
      return {
        kind: "binary",
        isMedia: true,
        isMarkdown: false,
        supportsSourceToggle: false,
        exemptFromSizeLimit: true,
        mimeType: "application/octet-stream",
        label: ext.toUpperCase()
      };
    }
    const isMarkdown = ext === "md" || ext === "markdown";
    return {
      kind: "code",
      isMedia: false,
      isMarkdown,
      supportsSourceToggle: false,
      exemptFromSizeLimit: false,
      mimeType: isMarkdown ? "text/markdown" : "text/plain",
      label: ext ? ext.toUpperCase() : "TEXT"
    };
  }
  return {
    kind: descriptor.kind,
    isMedia: true,
    isMarkdown: false,
    supportsSourceToggle: descriptor.supportsSourceToggle,
    exemptFromSizeLimit: Boolean(descriptor.exemptFromSizeLimit),
    mimeType: descriptor.mimeType,
    label: descriptor.label,
    previewFileType: descriptor.previewFileType
  };
}
function resolveAvailableViewers(filePath, customViewers) {
  const info = classifyEditorFile(filePath);
  const customOptions = customViewers.map((viewer) => ({
    id: viewer.id,
    kind: "custom",
    customLabel: viewer.label,
    customViewer: viewer
  }));
  if (info.supportsSourceToggle) {
    return [
      { id: BUILTIN_VIEWER_MEDIA, kind: "media" },
      ...customOptions,
      { id: BUILTIN_VIEWER_CODE, kind: "code" }
    ];
  }
  if (info.isMedia) {
    return [{ id: BUILTIN_VIEWER_MEDIA, kind: "media" }, ...customOptions];
  }
  if (info.isMarkdown) {
    return [
      { id: BUILTIN_VIEWER_CODE, kind: "code" },
      { id: BUILTIN_VIEWER_MARKDOWN, kind: "markdown" },
      ...customOptions
    ];
  }
  return [{ id: BUILTIN_VIEWER_CODE, kind: "code" }, ...customOptions];
}
function resolveActiveViewerId(params) {
  const { availableViewers, tabOverrideId, preferredViewerId } = params;
  if (tabOverrideId && availableViewers.some((viewer) => viewer.id === tabOverrideId)) {
    return tabOverrideId;
  }
  if (preferredViewerId && availableViewers.some((viewer) => viewer.id === preferredViewerId)) {
    return preferredViewerId;
  }
  return availableViewers[0]?.id ?? BUILTIN_VIEWER_CODE;
}
function buildRawProjectFileUrl(projectId, filePath, reloadNonce = 0) {
  const trimmedPath = filePath.trim();
  if (!projectId || !trimmedPath || trimmedPath.startsWith("@external/")) {
    return null;
  }
  const params = new URLSearchParams({ path: trimmedPath });
  if (reloadNonce > 0) {
    params.set("v", String(reloadNonce));
  }
  return `/api/projects/${encodeURIComponent(projectId)}/files/raw?${params.toString()}`;
}
function isOversizedMediaFile(sizeBytes) {
  return Number.isFinite(sizeBytes) && sizeBytes > MAX_INLINE_MEDIA_PREVIEW_BYTES;
}

// examples/plugins/code-explorer-ide/src/client/code-viewer/EditorMediaPreview.tsx
import { jsx as jsx7, jsxs as jsxs6 } from "react/jsx-runtime";
function EditorMediaPreview({
  mode,
  projectId,
  filePath,
  fileMeta,
  fileSize,
  content,
  error,
  isDirty,
  reloadNonce,
  mediaOversized,
  mediaError,
  mediaLoading,
  rawMediaUrl,
  dirtyInlineBytes,
  FilePreview,
  onOpenExternal,
  onSwitchToSource,
  onRetryMedia,
  onMediaError,
  t
}) {
  if (mode === "markdown") {
    if (error) {
      return /* @__PURE__ */ jsx7("div", { className: "ce-error-box", children: error });
    }
    if (!FilePreview) {
      return /* @__PURE__ */ jsx7("div", { className: "ce-media-state-wrap", children: /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-card", role: "status", children: [
        /* @__PURE__ */ jsx7(TriangleExclamationPoint, { size: 22, className: "ce-media-state-icon", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx7("p", { className: "ce-media-state-desc", children: t("editor.mediaUnavailable") })
      ] }) });
    }
    return /* @__PURE__ */ jsx7("div", { className: "ce-media-preview-shell", children: /* @__PURE__ */ jsx7(
      FilePreview,
      {
        id: `md:${projectId ?? "none"}:${filePath}:${reloadNonce}`,
        name: basename(filePath),
        text: content,
        fileType: "markdown",
        className: "ce-media-preview-host"
      },
      `md:${projectId ?? "none"}:${filePath}:${reloadNonce}`
    ) });
  }
  if (mediaOversized) {
    return /* @__PURE__ */ jsx7("div", { className: "ce-media-state-wrap", children: /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-card", role: "alert", children: [
      /* @__PURE__ */ jsx7(TriangleExclamationPoint, { size: 22, className: "ce-media-state-icon", "aria-hidden": "true" }),
      /* @__PURE__ */ jsx7("h3", { className: "ce-media-state-title", children: basename(filePath) }),
      /* @__PURE__ */ jsx7("p", { className: "ce-media-state-desc", children: t("editor.mediaOversized", {
        size: fileSize === 0 && mediaLoading ? "\u2014" : formatBytes(fileSize),
        limit: formatBytes(MAX_INLINE_MEDIA_PREVIEW_BYTES)
      }) }),
      /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-actions", children: [
        /* @__PURE__ */ jsx7("button", { type: "button", className: "ce-btn", onClick: onOpenExternal, children: t("editor.mediaOpenExternal") }),
        fileMeta.supportsSourceToggle && /* @__PURE__ */ jsx7("button", { type: "button", className: "ce-btn", onClick: onSwitchToSource, children: t("editor.mediaOpenSource") })
      ] })
    ] }) });
  }
  if (mediaError) {
    return /* @__PURE__ */ jsx7("div", { className: "ce-media-state-wrap", children: /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-card", role: "alert", children: [
      /* @__PURE__ */ jsx7(CircleExclamationPoint, { size: 22, className: "ce-media-state-icon", "aria-hidden": "true" }),
      /* @__PURE__ */ jsx7("h3", { className: "ce-media-state-title", children: t("editor.mediaLoadFailed") }),
      /* @__PURE__ */ jsx7("p", { className: "ce-media-state-desc", children: mediaError }),
      /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-actions", children: [
        /* @__PURE__ */ jsx7("button", { type: "button", className: "ce-btn ce-btn-primary", onClick: onRetryMedia, children: t("editor.mediaRetry") }),
        fileMeta.supportsSourceToggle && /* @__PURE__ */ jsx7("button", { type: "button", className: "ce-btn", onClick: onSwitchToSource, children: t("editor.mediaOpenSource") })
      ] })
    ] }) });
  }
  if (fileMeta.kind === "binary") {
    return /* @__PURE__ */ jsx7("div", { className: "ce-media-state-wrap", children: /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-card", role: "status", children: [
      /* @__PURE__ */ jsx7(TriangleExclamationPoint, { size: 22, className: "ce-media-state-icon", "aria-hidden": "true" }),
      /* @__PURE__ */ jsx7("h3", { className: "ce-media-state-title", children: t("editor.binaryUnsupportedTitle") }),
      /* @__PURE__ */ jsx7("p", { className: "ce-media-state-desc", children: t("editor.binaryUnsupportedDesc", {
        type: fileMeta.label,
        size: fileSize === 0 && mediaLoading ? "\u2014" : formatBytes(fileSize)
      }) }),
      /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-actions", children: [
        rawMediaUrl ? /* @__PURE__ */ jsx7("a", { href: rawMediaUrl, download: basename(filePath), className: "ce-btn ce-btn-primary", children: t("editor.binaryDownload") }) : null,
        /* @__PURE__ */ jsx7("button", { type: "button", className: "ce-btn", onClick: onOpenExternal, children: t("editor.mediaOpenExternal") })
      ] })
    ] }) });
  }
  if (!FilePreview) {
    return /* @__PURE__ */ jsx7("div", { className: "ce-media-state-wrap", children: /* @__PURE__ */ jsxs6("div", { className: "ce-media-state-card", role: "status", children: [
      /* @__PURE__ */ jsx7(TriangleExclamationPoint, { size: 22, className: "ce-media-state-icon", "aria-hidden": "true" }),
      /* @__PURE__ */ jsx7("p", { className: "ce-media-state-desc", children: t("editor.mediaUnavailable") }),
      /* @__PURE__ */ jsx7("div", { className: "ce-media-state-actions", children: /* @__PURE__ */ jsx7("button", { type: "button", className: "ce-btn", onClick: onOpenExternal, children: t("editor.mediaOpenExternal") }) })
    ] }) });
  }
  if (mediaLoading) {
    return /* @__PURE__ */ jsx7("div", { className: "ce-media-state-wrap", children: /* @__PURE__ */ jsx7("div", { className: "ce-media-state-card", role: "status", children: /* @__PURE__ */ jsx7("p", { className: "ce-media-state-desc", children: t("editor.mediaLoading") }) }) });
  }
  return /* @__PURE__ */ jsx7("div", { className: "ce-media-preview-shell", children: /* @__PURE__ */ jsx7(
    FilePreview,
    {
      id: `${projectId ?? "none"}:${filePath}:${reloadNonce}`,
      name: basename(filePath),
      ...dirtyInlineBytes ? { bytes: dirtyInlineBytes } : { url: rawMediaUrl ?? void 0 },
      size: fileSize,
      mimeType: fileMeta.mimeType,
      fileType: fileMeta.previewFileType,
      className: "ce-media-preview-host",
      onError: (previewErr) => {
        onMediaError(previewErr.message || t("editor.mediaLoadFailed"));
      }
    },
    `${projectId ?? "none"}:${filePath}:${reloadNonce}:${isDirty ? "dirty" : "clean"}`
  ) });
}

// examples/plugins/code-explorer-ide/src/client/LanguagePickerPopover.tsx
import { useEffect as useEffect6, useMemo as useMemo7, useRef as useRef5, useState as useState6 } from "react";
import { jsx as jsx8, jsxs as jsxs7 } from "react/jsx-runtime";
function deriveAssociationPattern(filePath) {
  if (!filePath) return null;
  const normalized = filePath.replace(/\\/gu, "/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1).trim();
  if (!base) return null;
  const dot = base.lastIndexOf(".");
  if (dot > 0 && dot < base.length - 1) {
    return `*${base.slice(dot).toLowerCase()}`;
  }
  return base.toLowerCase();
}
function LanguagePickerPopover({
  currentLanguage,
  isOverridden,
  filePath,
  fileAssociations,
  dynamicRules,
  onSelect,
  onSetFileAssociation
}) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState6(false);
  const [query, setQuery] = useState6("");
  const [highlight, setHighlight] = useState6(0);
  const [savingAssoc, setSavingAssoc] = useState6(false);
  const wrapRef = useRef5(null);
  const triggerRef = useRef5(null);
  const inputRef = useRef5(null);
  const allLanguages = useMemo7(() => listAvailableLanguageIds(dynamicRules), [dynamicRules]);
  const associationPattern = useMemo7(() => deriveAssociationPattern(filePath), [filePath]);
  const currentAssociatedLang = useMemo7(() => {
    if (!associationPattern || !fileAssociations) return null;
    return fileAssociations[associationPattern] ?? null;
  }, [associationPattern, fileAssociations]);
  const filtered = useMemo7(() => {
    const q = query.trim().toLowerCase();
    const list = q ? allLanguages.filter((lang) => lang.includes(q)) : allLanguages;
    return list;
  }, [allLanguages, query]);
  useEffect6(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onMouseDown = (ev) => {
      const target = ev.target;
      if (target && wrapRef.current && !wrapRef.current.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);
  const closeAndRestore = () => {
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  };
  const handleKeyDown = (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeAndRestore();
    } else if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setHighlight((prev) => filtered.length === 0 ? 0 : (prev + 1) % filtered.length);
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setHighlight(
        (prev) => filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length
      );
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const target = filtered[highlight];
      if (target) {
        onSelect(target);
        closeAndRestore();
      }
    }
  };
  return /* @__PURE__ */ jsxs7("div", { className: "ce-lang-picker", ref: wrapRef, children: [
    /* @__PURE__ */ jsxs7(
      "button",
      {
        ref: triggerRef,
        type: "button",
        className: "ce-meta-trigger ce-lang-picker-trigger",
        "aria-haspopup": "listbox",
        "aria-expanded": open,
        title: t("editor.languageModeTitle"),
        onClick: () => {
          setOpen((prev) => !prev);
          setQuery("");
          setHighlight(0);
        },
        children: [
          /* @__PURE__ */ jsx8("span", { children: currentLanguage || "plaintext" }),
          isOverridden && /* @__PURE__ */ jsx8("span", { className: "ce-lang-picker-dot", "aria-hidden": "true" })
        ]
      }
    ),
    open && /* @__PURE__ */ jsxs7(
      "div",
      {
        className: "ce-lang-picker-popover",
        role: "dialog",
        "aria-label": t("editor.languageModeTitle"),
        children: [
          /* @__PURE__ */ jsx8(
            "input",
            {
              ref: inputRef,
              type: "text",
              className: "ce-input ce-lang-picker-search",
              placeholder: t("editor.languageSearchPlaceholder"),
              "aria-label": t("editor.languageSearchPlaceholder"),
              spellCheck: false,
              value: query,
              onChange: (ev) => {
                setQuery(ev.target.value);
                setHighlight(0);
              },
              onKeyDown: handleKeyDown
            }
          ),
          isOverridden && /* @__PURE__ */ jsx8(
            "button",
            {
              type: "button",
              className: "ce-lang-picker-auto",
              onClick: () => {
                onSelect(null);
                closeAndRestore();
              },
              children: t("editor.languageAutoDetect")
            }
          ),
          /* @__PURE__ */ jsx8("div", { className: "ce-lang-picker-list", role: "listbox", children: filtered.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "ce-preset-empty", children: t("customLsp.presetNoMatch") }) : filtered.map((lang, idx) => {
            const selected = lang === currentLanguage;
            return /* @__PURE__ */ jsxs7(
              "button",
              {
                type: "button",
                role: "option",
                "aria-selected": selected,
                className: "ce-lang-picker-option",
                "data-active": idx === highlight,
                "data-selected": selected,
                onMouseEnter: () => setHighlight(idx),
                onClick: () => {
                  onSelect(lang);
                  closeAndRestore();
                },
                children: [
                  /* @__PURE__ */ jsx8("span", { children: lang }),
                  selected && /* @__PURE__ */ jsx8("span", { "aria-hidden": "true", children: "\u2713" })
                ]
              },
              lang
            );
          }) }),
          associationPattern && onSetFileAssociation && /* @__PURE__ */ jsxs7("div", { className: "ce-lang-picker-footer", children: [
            currentLanguage && currentLanguage !== currentAssociatedLang && /* @__PURE__ */ jsx8(
              "button",
              {
                type: "button",
                className: "ce-lang-picker-assoc",
                disabled: savingAssoc,
                onClick: async () => {
                  setSavingAssoc(true);
                  try {
                    await onSetFileAssociation(associationPattern, currentLanguage);
                    closeAndRestore();
                  } finally {
                    setSavingAssoc(false);
                  }
                },
                children: t("editor.languageAssociatePattern", {
                  pattern: associationPattern,
                  lang: currentLanguage
                })
              }
            ),
            currentAssociatedLang && /* @__PURE__ */ jsx8(
              "button",
              {
                type: "button",
                className: "ce-lang-picker-assoc",
                disabled: savingAssoc,
                onClick: async () => {
                  setSavingAssoc(true);
                  try {
                    await onSetFileAssociation(associationPattern, null);
                    closeAndRestore();
                  } finally {
                    setSavingAssoc(false);
                  }
                },
                children: t("editor.languageClearAssociation", {
                  pattern: associationPattern,
                  lang: currentAssociatedLang
                })
              }
            )
          ] })
        ]
      }
    )
  ] });
}

// examples/plugins/code-explorer-ide/src/client/code-viewer/EditorMetaFooter.tsx
import { Fragment as Fragment3, jsx as jsx9, jsxs as jsxs8 } from "react/jsx-runtime";
function EditorMetaFooter({
  filePath,
  fileMeta,
  fileSize,
  language,
  isLanguageOverridden,
  isMediaPreviewActive,
  isDirty,
  mtimeMs,
  cursor,
  lineCount,
  fileDiagnosticsCount,
  totalErrors,
  totalWarnings,
  referencesCount,
  shortcutPrefs,
  editorExtSnapshot,
  lspProgress,
  fileAssociations,
  dynamicRules,
  onFocusProblems,
  onFocusReferences,
  onToggleVimMode,
  onOpenVimCheatsheet,
  onSelectLanguage,
  onSetFileAssociation,
  t
}) {
  const isVimMode = (shortcutPrefs?.editorKeymapMode ?? "default") === "vim";
  const showVimHelp = isVimMode && (editorExtSnapshot?.items.find((it) => it.manifest.id === "builtin.vim-cheatsheet")?.effectiveEnabled ?? true);
  return /* @__PURE__ */ jsxs8("div", { className: "ce-meta-row", children: [
    /* @__PURE__ */ jsxs8("div", { className: "ce-meta-group", children: [
      /* @__PURE__ */ jsxs8(
        "button",
        {
          type: "button",
          className: "ce-meta-trigger",
          onClick: onFocusProblems,
          title: t("editor.openProblemsPanel", { count: fileDiagnosticsCount }),
          children: [
            /* @__PURE__ */ jsx9(
              CircleExclamationPoint,
              {
                size: 11,
                className: totalErrors > 0 ? "ce-problems-icon--error" : void 0,
                "aria-hidden": "true"
              }
            ),
            /* @__PURE__ */ jsx9("span", { className: totalErrors > 0 ? "ce-diag-count--error" : void 0, children: totalErrors }),
            /* @__PURE__ */ jsx9(
              TriangleExclamationPoint,
              {
                size: 11,
                className: totalWarnings > 0 ? "ce-problems-icon--warning" : void 0,
                "aria-hidden": "true"
              }
            ),
            /* @__PURE__ */ jsx9("span", { className: totalWarnings > 0 ? "ce-diag-count--warning" : void 0, children: totalWarnings })
          ]
        }
      ),
      referencesCount !== null && /* @__PURE__ */ jsxs8(
        "button",
        {
          type: "button",
          className: "ce-meta-trigger",
          onClick: onFocusReferences,
          title: t("editor.openReferencesPanel"),
          children: [
            /* @__PURE__ */ jsx9(Crosshair, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx9("span", { children: t("editor.refsCount", { count: referencesCount }) })
          ]
        }
      ),
      isMediaPreviewActive ? /* @__PURE__ */ jsxs8(Fragment3, { children: [
        /* @__PURE__ */ jsx9("span", { children: t("editor.mediaTypeMeta", { type: fileMeta.label, mime: fileMeta.mimeType }) }),
        /* @__PURE__ */ jsx9("span", { children: formatBytes(fileSize) })
      ] }) : /* @__PURE__ */ jsxs8(Fragment3, { children: [
        /* @__PURE__ */ jsx9("span", { children: t("editor.cursorPosition", { line: cursor.line, column: cursor.column }) }),
        /* @__PURE__ */ jsx9("span", { children: t("editor.lineCount", { count: lineCount }) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs8("div", { className: "ce-meta-group", children: [
      /* @__PURE__ */ jsx9(
        "button",
        {
          type: "button",
          className: "ce-meta-trigger ce-vim-toggle",
          "data-active": isVimMode,
          "aria-pressed": isVimMode,
          title: t("editor.vimModeToggleTitle"),
          onClick: onToggleVimMode,
          children: t(isVimMode ? "editor.vimModeOn" : "editor.vimModeOff")
        }
      ),
      showVimHelp && /* @__PURE__ */ jsx9(
        "button",
        {
          type: "button",
          className: "ce-meta-trigger ce-vim-help-btn",
          title: t("editor.vimCheatsheetTriggerTitle"),
          "aria-label": t("editor.vimCheatsheetTriggerTitle"),
          onClick: onOpenVimCheatsheet,
          children: "?"
        }
      ),
      /* @__PURE__ */ jsx9(LspProgressPill, { items: lspProgress.items, showReady: lspProgress.showReady, t }),
      filePath && /* @__PURE__ */ jsx9(
        LanguagePickerPopover,
        {
          currentLanguage: language,
          isOverridden: isLanguageOverridden,
          filePath,
          fileAssociations,
          dynamicRules,
          onSelect: onSelectLanguage,
          onSetFileAssociation
        }
      ),
      mtimeMs ? /* @__PURE__ */ jsx9("span", { children: t("editor.updatedAt", { time: new Date(mtimeMs).toLocaleTimeString() }) }) : null,
      /* @__PURE__ */ jsx9("span", { className: isDirty ? "ce-meta-sync--dirty" : "ce-meta-sync", children: isDirty ? t("editor.unsavedStatus") : t("editor.syncedStatus") })
    ] })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/code-viewer/EditorStatusBanners.tsx
import { Fragment as Fragment4, jsx as jsx10, jsxs as jsxs9 } from "react/jsx-runtime";
function EditorStatusBanners({
  pendingCloseTabPath,
  closeConfirmRef,
  externalChange,
  activeConflict,
  canSave,
  saving,
  onCancelClose,
  onSaveAndClose,
  onDiscardAndClose,
  onReloadExternalChange,
  onKeepExternalDraft,
  onSaveToRestoreDeleted,
  onCloseDeletedTab,
  onReloadConflict,
  onOverwriteConflict,
  onDismissConflict,
  t
}) {
  return /* @__PURE__ */ jsxs9(Fragment4, { children: [
    pendingCloseTabPath && /* @__PURE__ */ jsxs9(
      "div",
      {
        ref: closeConfirmRef,
        tabIndex: -1,
        className: "ce-close-confirm-bar",
        role: "alertdialog",
        "aria-label": "Unsaved changes confirmation",
        onKeyDown: (e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancelClose();
          }
        },
        children: [
          /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-copy", children: [
            /* @__PURE__ */ jsx10(TriangleExclamationPoint, { size: 14, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx10("span", { children: t("editor.unsavedPrompt", { name: basename(pendingCloseTabPath) }) })
          ] }),
          /* @__PURE__ */ jsxs9("div", { className: "ce-toolbar-group", children: [
            canSave && /* @__PURE__ */ jsx10(
              "button",
              {
                type: "button",
                className: "ce-btn ce-btn-primary",
                disabled: saving,
                onClick: onSaveAndClose,
                children: t("editor.saveAndClose")
              }
            ),
            /* @__PURE__ */ jsx10(
              "button",
              {
                type: "button",
                className: "ce-btn ce-btn-danger",
                disabled: saving,
                onClick: onDiscardAndClose,
                children: t("editor.discardAndClose")
              }
            ),
            /* @__PURE__ */ jsx10("button", { type: "button", className: "ce-btn", disabled: saving, onClick: onCancelClose, children: t("explorer.cancel") })
          ] })
        ]
      }
    ),
    externalChange === "modified" && /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-banner", role: "alert", children: [
      /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-copy", children: [
        /* @__PURE__ */ jsx10(TriangleExclamationPoint, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx10("span", { children: t("editor.externalModifiedBanner") })
      ] }),
      /* @__PURE__ */ jsxs9("div", { className: "ce-toolbar-group", children: [
        /* @__PURE__ */ jsx10(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-primary",
            onClick: onReloadExternalChange,
            children: t("editor.reloadFromDisk")
          }
        ),
        /* @__PURE__ */ jsx10("button", { type: "button", className: "ce-btn", onClick: onKeepExternalDraft, children: t("editor.keepDraft") })
      ] })
    ] }),
    externalChange === "deleted" && /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-banner", role: "alert", children: [
      /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-copy", children: [
        /* @__PURE__ */ jsx10(TriangleExclamationPoint, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx10("span", { children: t("editor.externalDeletedBanner") })
      ] }),
      /* @__PURE__ */ jsxs9("div", { className: "ce-toolbar-group", children: [
        canSave && /* @__PURE__ */ jsx10(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-primary",
            disabled: saving,
            onClick: onSaveToRestoreDeleted,
            children: t("editor.saveToRestore")
          }
        ),
        /* @__PURE__ */ jsx10("button", { type: "button", className: "ce-btn", onClick: onCloseDeletedTab, children: t("editor.closeTab") })
      ] })
    ] }),
    activeConflict && /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-banner", role: "alert", children: [
      /* @__PURE__ */ jsxs9("div", { className: "ce-conflict-copy", children: [
        /* @__PURE__ */ jsx10(TriangleExclamationPoint, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx10("span", { children: activeConflict.message })
      ] }),
      /* @__PURE__ */ jsxs9("div", { className: "ce-toolbar-group", children: [
        /* @__PURE__ */ jsx10("button", { type: "button", className: "ce-btn", onClick: onReloadConflict, children: t("editor.reloadFromDisk") }),
        /* @__PURE__ */ jsx10(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-danger",
            disabled: saving,
            onClick: onOverwriteConflict,
            children: t("editor.overwriteAnyway")
          }
        ),
        /* @__PURE__ */ jsx10("button", { type: "button", className: "ce-btn", onClick: onDismissConflict, children: t("editor.dismiss") })
      ] })
    ] })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/code-viewer/EditorToolbar.tsx
import { Fragment as Fragment5 } from "react";
import { Fragment as Fragment6, jsx as jsx11, jsxs as jsxs10 } from "react/jsx-runtime";
function EditorToolbar({
  filePath,
  pathSegments,
  fileMeta,
  fileExt,
  fileSize,
  language,
  streaming,
  statPending,
  isDirty,
  saving,
  isPinned,
  copiedPath,
  wrapLines,
  canSave,
  canFindRefs,
  hasCodeEditor,
  isCodeEditorActive,
  isMediaPreviewActive,
  isMarkdownPreviewActive,
  availableViewers,
  activeViewerId,
  preferredViewerId,
  openWithOpen,
  openWithRef,
  openWithTriggerRef,
  selection,
  shortcutPrefs,
  canSetPreferredFileViewer,
  getViewerDisplayLabel,
  onSelectViewer,
  onToggleOpenWith,
  onSetPreferredViewer,
  onSave,
  onFormat,
  onAutoFixAll,
  onFindReferences,
  onFind,
  onReplace,
  onToggleWrap,
  onOpenDiff,
  onQuoteToChat,
  onTogglePin,
  onCopyPath,
  onOpenPreview,
  onReload,
  t
}) {
  return /* @__PURE__ */ jsxs10("div", { className: "ce-toolbar ce-toolbar--editor", children: [
    /* @__PURE__ */ jsxs10("div", { className: "ce-toolbar-path-group", children: [
      /* @__PURE__ */ jsx11("nav", { className: "ce-breadcrumbs", "aria-label": "File path", title: filePath, children: pathSegments.map((seg, idx) => {
        const isLast = idx === pathSegments.length - 1;
        return /* @__PURE__ */ jsxs10(Fragment5, { children: [
          idx > 0 && /* @__PURE__ */ jsx11(ChevronRight, { size: 11, className: "ce-breadcrumb-sep", "aria-hidden": "true" }),
          /* @__PURE__ */ jsx11("span", { className: isLast ? "ce-breadcrumb-current" : "ce-breadcrumb-seg", children: seg })
        ] }, `${idx}:${seg}`);
      }) }),
      /* @__PURE__ */ jsx11("span", { className: "ce-toolbar-meta", children: `${isMediaPreviewActive ? fileMeta.label : language} \xB7 ${formatBytes(fileSize)}` }),
      streaming && /* @__PURE__ */ jsx11("span", { className: "ce-pill ce-pill--info", children: t("editor.streaming") })
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "ce-toolbar-actions", children: [
      (fileMeta.supportsSourceToggle || fileMeta.isMarkdown) && /* @__PURE__ */ jsxs10(Fragment6, { children: [
        /* @__PURE__ */ jsxs10(
          "div",
          {
            className: "ce-segmented-toggle",
            role: "group",
            "aria-label": t("editor.svgViewModeAria"),
            children: [
              /* @__PURE__ */ jsxs10(
                "button",
                {
                  type: "button",
                  className: "ce-segmented-btn",
                  "data-active": fileMeta.isMarkdown ? isMarkdownPreviewActive : isMediaPreviewActive,
                  "aria-pressed": fileMeta.isMarkdown ? isMarkdownPreviewActive : isMediaPreviewActive,
                  onClick: () => onSelectViewer(
                    fileMeta.isMarkdown ? BUILTIN_VIEWER_MARKDOWN : BUILTIN_VIEWER_MEDIA
                  ),
                  children: [
                    /* @__PURE__ */ jsx11(Eye, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx11("span", { children: t("editor.svgPreviewMode") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs10(
                "button",
                {
                  type: "button",
                  className: "ce-segmented-btn",
                  "data-active": isCodeEditorActive,
                  "aria-pressed": isCodeEditorActive,
                  onClick: () => onSelectViewer(BUILTIN_VIEWER_CODE),
                  children: [
                    /* @__PURE__ */ jsx11(CodeXml, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx11("span", { children: t("editor.svgSourceMode") })
                  ]
                }
              )
            ]
          }
        ),
        /* @__PURE__ */ jsx11("span", { className: "ce-toolbar-divider", "aria-hidden": "true" })
      ] }),
      availableViewers.length >= 2 && /* @__PURE__ */ jsxs10(Fragment6, { children: [
        /* @__PURE__ */ jsxs10("div", { ref: openWithRef, className: "ce-open-with-wrap", children: [
          /* @__PURE__ */ jsxs10(
            "button",
            {
              ref: openWithTriggerRef,
              type: "button",
              className: "ce-btn",
              "aria-haspopup": "menu",
              "aria-expanded": openWithOpen,
              "aria-label": t("editor.openWithAria"),
              title: t("editor.openWithAria"),
              onClick: onToggleOpenWith,
              children: [
                /* @__PURE__ */ jsx11(Layers, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx11("span", { children: t("editor.openWith") }),
                /* @__PURE__ */ jsx11(ChevronDown, { size: 11, "aria-hidden": "true" })
              ]
            }
          ),
          openWithOpen && /* @__PURE__ */ jsxs10("div", { className: "ce-open-with-menu", role: "menu", children: [
            availableViewers.map((viewer) => {
              const isCurrent = viewer.id === activeViewerId;
              const isDefault = preferredViewerId === viewer.id;
              return /* @__PURE__ */ jsxs10(
                "button",
                {
                  type: "button",
                  role: "menuitemradio",
                  "aria-checked": isCurrent,
                  className: "ce-open-with-item",
                  "data-active": isCurrent ? "true" : "false",
                  onClick: () => onSelectViewer(viewer.id),
                  children: [
                    /* @__PURE__ */ jsxs10("span", { className: "ce-open-with-item-left", children: [
                      /* @__PURE__ */ jsx11("span", { className: "ce-open-with-check", "aria-hidden": "true", children: isCurrent ? /* @__PURE__ */ jsx11(Check, { size: 11 }) : null }),
                      /* @__PURE__ */ jsx11("span", { children: getViewerDisplayLabel(viewer) })
                    ] }),
                    isDefault && /* @__PURE__ */ jsx11("span", { className: "ce-open-with-badge", children: t("editor.viewerDefaultBadge") })
                  ]
                },
                viewer.id
              );
            }),
            fileExt && canSetPreferredFileViewer && /* @__PURE__ */ jsxs10(Fragment6, { children: [
              /* @__PURE__ */ jsx11("div", { className: "ce-open-with-sep", role: "separator" }),
              /* @__PURE__ */ jsx11(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-open-with-item",
                  onClick: () => onSetPreferredViewer(
                    fileExt,
                    preferredViewerId === activeViewerId ? null : activeViewerId
                  ),
                  children: /* @__PURE__ */ jsx11("span", { className: "ce-open-with-item-left", children: /* @__PURE__ */ jsx11("span", { children: preferredViewerId === activeViewerId ? t("editor.resetDefaultForExt", { ext: fileExt }) : t("editor.setDefaultForExt", { ext: fileExt }) }) })
                }
              )
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsx11("span", { className: "ce-toolbar-divider", "aria-hidden": "true" })
      ] }),
      isCodeEditorActive && /* @__PURE__ */ jsxs10(Fragment6, { children: [
        canSave && /* @__PURE__ */ jsxs10(
          "button",
          {
            type: "button",
            className: isDirty ? "ce-btn ce-btn-save-dirty" : "ce-btn ce-btn-save-clean",
            disabled: !isDirty || saving || streaming || statPending,
            onClick: onSave,
            title: isDirty ? t("editor.saveDirtyTitle") : t("editor.saveCleanTitle"),
            children: [
              /* @__PURE__ */ jsx11(Save, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx11("span", { children: saving ? t("editor.saving") : t("editor.save") })
            ]
          }
        ),
        hasCodeEditor && Boolean(filePath) && /* @__PURE__ */ jsxs10(Fragment6, { children: [
          /* @__PURE__ */ jsxs10(
            "button",
            {
              type: "button",
              className: "ce-btn",
              disabled: streaming || statPending,
              onClick: onFormat,
              title: t("editor.formatTitle"),
              children: [
                /* @__PURE__ */ jsx11(Sparkles, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx11("span", { children: t("editor.format") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs10(
            "button",
            {
              type: "button",
              className: "ce-btn",
              disabled: streaming || statPending,
              onClick: onAutoFixAll,
              title: t("editor.autoFixAllTitle"),
              children: [
                /* @__PURE__ */ jsx11(WandSparkles, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx11("span", { children: t("editor.autoFixAll") })
              ]
            }
          )
        ] }),
        canFindRefs && /* @__PURE__ */ jsxs10(
          "button",
          {
            type: "button",
            className: "ce-btn",
            onClick: onFindReferences,
            title: t("editor.refsTitle"),
            children: [
              /* @__PURE__ */ jsx11(Crosshair, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx11("span", { children: t("editor.refs") })
            ]
          }
        ),
        /* @__PURE__ */ jsx11("span", { className: "ce-toolbar-divider", "aria-hidden": "true" }),
        hasCodeEditor && /* @__PURE__ */ jsxs10(Fragment6, { children: [
          /* @__PURE__ */ jsx11(
            "button",
            {
              type: "button",
              className: "ce-icon-btn",
              onClick: onFind,
              title: t("editor.findTitle"),
              "aria-label": t("editor.findTitle"),
              children: /* @__PURE__ */ jsx11(Search, { size: 12, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx11(
            "button",
            {
              type: "button",
              className: "ce-icon-btn",
              disabled: streaming || statPending,
              onClick: onReplace,
              title: t("editor.replaceTitle"),
              "aria-label": t("editor.replaceTitle"),
              children: /* @__PURE__ */ jsx11(Replace, { size: 12, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx11("span", { className: "ce-toolbar-divider", "aria-hidden": "true" })
        ] }),
        /* @__PURE__ */ jsxs10(
          "button",
          {
            type: "button",
            className: "ce-btn",
            "data-active": wrapLines,
            onClick: onToggleWrap,
            title: (() => {
              const isMac = detectMacPlatform();
              const hint = formatEditorShortcutHint(
                "editor.toggleWordWrap",
                isMac,
                isMac ? "\u2325Z" : "Alt+Z",
                shortcutPrefs
              );
              return hint ? t("editor.wrapShortcut", { shortcut: hint }) : t("editor.wrapTitle");
            })(),
            "aria-pressed": wrapLines,
            children: [
              /* @__PURE__ */ jsx11(TextWrap, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx11("span", { children: t("editor.wrap") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs10(
          "button",
          {
            type: "button",
            className: "ce-btn",
            onClick: onOpenDiff,
            title: t("editor.diffTitle"),
            children: [
              /* @__PURE__ */ jsx11(FileDiff, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx11("span", { children: t("editor.diff") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs10(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-quote",
            onClick: onQuoteToChat,
            title: t("editor.quoteToChatShortcut", {
              shortcut: detectMacPlatform() ? "\u2318L" : "Ctrl+L"
            }),
            children: [
              /* @__PURE__ */ jsx11(MessageSquarePlus, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx11("span", { children: selection ? selection.endLine > selection.startLine ? t("editor.quoteRangeToChat", {
                start: selection.startLine,
                end: selection.endLine
              }) : `${t("editor.quoteToChat")} (L${selection.startLine})` : t("editor.quoteToChat") })
            ]
          }
        ),
        /* @__PURE__ */ jsx11("span", { className: "ce-toolbar-divider", "aria-hidden": "true" })
      ] }),
      /* @__PURE__ */ jsx11(
        "button",
        {
          type: "button",
          className: "ce-icon-btn",
          "data-pinned": isPinned || void 0,
          onClick: onTogglePin,
          title: isPinned ? t("editor.unpin") : t("editor.pin"),
          "aria-label": isPinned ? t("editor.unpin") : t("editor.pin"),
          "aria-pressed": isPinned,
          children: /* @__PURE__ */ jsx11(Pin, { size: 12, "aria-hidden": "true" })
        }
      ),
      /* @__PURE__ */ jsx11(
        "button",
        {
          type: "button",
          className: "ce-icon-btn",
          "data-copied": copiedPath || void 0,
          onClick: onCopyPath,
          title: copiedPath ? t("editor.copiedPath") : t("editor.copyPath"),
          "aria-label": copiedPath ? t("editor.copiedPath") : t("editor.copyPath"),
          children: copiedPath ? /* @__PURE__ */ jsx11(Check, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx11(Copy, { size: 12, "aria-hidden": "true" })
        }
      ),
      /* @__PURE__ */ jsx11(
        "button",
        {
          type: "button",
          className: "ce-icon-btn",
          onClick: onOpenPreview,
          title: t("editor.openPreview"),
          "aria-label": t("editor.openPreview"),
          children: /* @__PURE__ */ jsx11(ExternalLink, { size: 12, "aria-hidden": "true" })
        }
      ),
      /* @__PURE__ */ jsx11(
        "button",
        {
          type: "button",
          className: "ce-icon-btn",
          onClick: onReload,
          title: t("editor.reload"),
          "aria-label": t("editor.reload"),
          children: /* @__PURE__ */ jsx11(RefreshCw, { size: 12, "aria-hidden": "true" })
        }
      )
    ] })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/CodeViewerSurface.tsx
import { Fragment as Fragment7, jsx as jsx12, jsxs as jsxs11 } from "react/jsx-runtime";
function isDependencyReadOnlyPath2(filePath) {
  if (filePath.startsWith("@external/")) return true;
  return /(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu, "/"));
}
function isNotFoundFileError(message, reason) {
  if (reason === "not_found") return true;
  return /\b(?:enoent|404)\b|not\s+found|no\s+such\s+file/iu.test(message);
}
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
  const FilePreview = sdk.ui.components.FilePreview;
  const SplitPane = sdk.ui.components.SplitPane;
  const paramPath = String(
    params?.path || (resourceKey && resourceKey !== CODE_EDITOR_RESOURCE_KEY ? resourceKey : "")
  );
  const paramHighlightLine = Number(params?.highlightLine) || 0;
  const paramHighlightColumn = Number(params?.highlightColumn) || 1;
  const editorTabs = actions.useEditorTabs(projectId);
  const navHistory = actions.useNavigationHistory(projectId);
  const { diagnostics, lspDiagnostics } = actions.useProjectDiagnostics(projectId);
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const [streaming, setStreaming] = useState7(false);
  const [statPending, setStatPending] = useState7(false);
  const [readOnlyPaths, setReadOnlyPaths] = useState7(() => /* @__PURE__ */ new Set());
  const [saving, setSaving] = useState7(false);
  const [conflictsByPath, setConflictsByPath] = useState7(
    {}
  );
  const [pendingClosePath, setPendingClosePath] = useState7(null);
  const { locale, t } = usePluginI18n();
  const lspProgress = useLspProgressState(sdk, projectId);
  const [wrapLines, setWrapLines] = useState7(false);
  const [shortcutPrefs, setShortcutPrefs] = useState7(
    () => sdk.workbench.getShortcutPreferences?.()
  );
  useEffect7(() => {
    setShortcutPrefs(sdk.workbench.getShortcutPreferences?.());
    return sdk.workbench.onDidChangeShortcutPreferences?.((next) => {
      setShortcutPrefs(next);
    });
  }, [sdk]);
  const [vimCheatsheetOpen, setVimCheatsheetOpen] = useState7(false);
  const [editorExtSnapshot, setEditorExtSnapshot] = useState7(null);
  const [languageOverrides, setLanguageOverrides] = useState7({});
  const [dynamicRules, setDynamicRules] = useState7([]);
  const [fileAssociations, setFileAssociations] = useState7({});
  useEffect7(() => {
    const extApi = sdk.workbench?.editorExtensions;
    if (!extApi) {
      setEditorExtSnapshot(null);
      setDynamicRules([]);
      return;
    }
    let active = true;
    const refresh = () => {
      void extApi.list({ projectId: projectId ?? null }).then((res) => {
        if (!active || !res.ok) return;
        setEditorExtSnapshot(res.data);
        const nextRules = [];
        for (const item of res.data.items) {
          if (!item.manifest.custom || !item.effectiveEnabled) continue;
          const spec = item.manifest.launchSpec;
          const langId = item.manifest.languages[0];
          if (!langId || !spec) continue;
          nextRules.push({
            languageId: langId,
            languageIdByExtension: spec.languageIdByExtension,
            extensions: spec.extensions ?? [],
            filenames: spec.filenames ?? []
          });
        }
        setDynamicRules(nextRules);
        setFileAssociations(res.data.fileAssociations ?? {});
      }).catch(() => {
      });
    };
    refresh();
    const unsub = extApi.onDidChange?.(() => refresh(), { projectId: projectId ?? null });
    return () => {
      active = false;
      unsub?.();
    };
  }, [projectId, sdk]);
  const [selection, setSelection] = useState7(null);
  const [editorActionRequest, setEditorActionRequest] = useState7(void 0);
  const triggerEditorAction = useCallback3(
    (action) => {
      setEditorActionRequest((prev) => ({ action, seq: (prev?.seq ?? 0) + 1 }));
    },
    []
  );
  const handleFormatDocument = useCallback3(() => {
    triggerEditorAction("format");
    const activePath = editorTabs.state.activePath;
    const extApi = sdk.workbench?.editorExtensions;
    if (!activePath || !extApi) return;
    const extLang = resolveExtensionLanguageId(activePath);
    if (!extLang) return;
    const requestedPath = activePath;
    void extApi.list({ projectId: projectId ?? null }).then((res) => {
      if (!res.ok || editorTabs.state.activePath !== requestedPath) return;
      const matching = res.data.items.filter(
        (item) => item.manifest.kind === "formatter" && item.effectiveEnabled && item.manifest.languages.includes(extLang)
      );
      if (matching.length === 0) return;
      const hasInstalled = matching.some(
        (item) => item.installState === "installed" || item.installState === "workspace-local"
      );
      if (hasInstalled) return;
      const missing = matching.find((item) => item.installState === "not-installed");
      if (!missing) return;
      const dict = PLUGIN_I18N_DICTIONARIES[locale];
      const nameKey = missing.manifest.nameKey;
      const displayName = Object.prototype.hasOwnProperty.call(dict, nameKey) ? t(nameKey) : nameKey;
      if (missing.manifest.installable) {
        sdk.ui.toast({
          message: t("editor.formatMissingInstallable", { name: displayName }),
          tone: "warning",
          durationMs: 4200
        });
        return;
      }
      const cmd = resolvePlatformInstallHint(missing.manifest.installHints);
      if (cmd) {
        sdk.ui.toast({
          message: t("editor.formatMissingCli", { name: displayName, cmd }),
          tone: "warning",
          durationMs: 4800
        });
      }
    }).catch(() => void 0);
  }, [editorTabs.state.activePath, locale, projectId, sdk, t, triggerEditorAction]);
  const [copiedPath, setCopiedPath] = useState7(false);
  const [reloadNonce, setReloadNonce] = useState7(0);
  const [error, setError] = useState7("");
  const [mediaLoading, setMediaLoading] = useState7(false);
  const [mediaError, setMediaError] = useState7("");
  const [mediaOversized, setMediaOversized] = useState7(false);
  const [tabViewerOverrides, setTabViewerOverrides] = useState7(
    {}
  );
  const [viewerRegistrySeq, setViewerRegistrySeq] = useState7(0);
  const [openWithOpen, setOpenWithOpen] = useState7(false);
  const openWithRef = useRef6(null);
  const openWithTriggerRef = useRef6(null);
  useEffect7(() => {
    const unsub = sdk.ui.subscribeFileViewers?.(() => {
      setViewerRegistrySeq((n) => n + 1);
    });
    return () => {
      unsub?.();
    };
  }, [sdk]);
  useEffect7(() => {
    if (!openWithOpen) return;
    const handlePointerDown = (event) => {
      if (openWithRef.current && !openWithRef.current.contains(event.target)) {
        setOpenWithOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenWithOpen(false);
        openWithTriggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openWithOpen]);
  const [cursor, setCursor] = useState7({
    line: paramHighlightLine > 0 ? paramHighlightLine : 1,
    column: paramHighlightColumn
  });
  const cursorRef = useRef6(cursor);
  cursorRef.current = cursor;
  const activeFilePathRef = useRef6("");
  const pendingHistoryNavRef = useRef6(null);
  const handleQuoteToChat = useCallback3(async () => {
    const active = editorTabs.state.activePath;
    if (!active) return;
    const selectedSnippet = selection?.text?.replace(/\r\n?/gu, "\n").trimEnd() ?? "";
    const insertRequest = selection && selectedSnippet.trim() ? {
      quote: {
        path: active,
        startLine: selection.startLine,
        endLine: selection.endLine,
        text: selectedSnippet,
        version: "worktree"
      },
      focus: true
    } : {
      contextPaths: [active],
      focus: true
    };
    try {
      const res = await sdk.workbench.chat.insertToComposer(insertRequest);
      if (res.ok) {
        sdk.ui.toast({ message: t("editor.quoteInserted"), tone: "success", durationMs: 2e3 });
      } else {
        sdk.ui.toast({
          message: res.message || t("editor.quoteFailed"),
          tone: "warning",
          durationMs: 2600
        });
      }
    } catch {
      sdk.ui.toast({
        message: t("editor.quoteFailed"),
        tone: "warning",
        durationMs: 2600
      });
    }
  }, [editorTabs.state.activePath, sdk, selection, t]);
  const referencesPanel = actions.useReferencesPanel(projectId);
  const setDrawerTab = referencesPanel.setActiveTab;
  const referencesState = referencesPanel.referencesState;
  const setReferencesState = referencesPanel.setReferencesState;
  const copyTimerRef = useRef6(null);
  const closeConfirmRef = useRef6(null);
  const loadGenRef = useRef6(0);
  const refQueryGenRef = useRef6(0);
  const savingRef = useRef6(false);
  const savingAllRef = useRef6(false);
  const savedInCurrentLoadRef = useRef6(false);
  const lastReloadNonceRef = useRef6(0);
  const prevProjectIdRef = useRef6(projectId);
  const lastSyncedParamRef = useRef6("");
  const focusBottomPanel = useCallback3(
    (targetTab) => {
      setDrawerTab(targetTab);
      sdk.ui.focusSlot?.("ide-bottom-panel", "problems");
    },
    [sdk, setDrawerTab]
  );
  useEffect7(() => {
    const projectSwitched = prevProjectIdRef.current !== projectId;
    prevProjectIdRef.current = projectId;
    if (projectSwitched) {
      refQueryGenRef.current += 1;
      lastSyncedParamRef.current = "";
      pendingHistoryNavRef.current = null;
      setReadOnlyPaths(/* @__PURE__ */ new Set());
      setPendingClosePath(null);
      setConflictsByPath({});
      setError("");
      setMediaError("");
      setMediaLoading(false);
      setMediaOversized(false);
      setTabViewerOverrides({});
      setSelection(null);
      setStreaming(false);
      setStatPending(false);
      return;
    }
    const paramProjectId = typeof params?.projectId === "string" && params.projectId.trim() ? params.projectId.trim() : null;
    if (paramProjectId && projectId && paramProjectId !== projectId) return;
    if (!paramPath) return;
    const syncKey = `${paramPath}:${paramHighlightLine}:${paramHighlightColumn}:${refreshSeq}`;
    if (lastSyncedParamRef.current === syncKey) return;
    lastSyncedParamRef.current = syncKey;
    const currentPath = activeFilePathRef.current;
    if (currentPath && !navHistory.isRecordingSuppressed()) {
      navHistory.recordOrigin(
        { path: currentPath, line: cursorRef.current.line, column: cursorRef.current.column },
        {
          path: paramPath,
          line: paramHighlightLine > 0 ? paramHighlightLine : 1,
          column: paramHighlightColumn > 0 ? paramHighlightColumn : 1
        }
      );
    }
    pendingHistoryNavRef.current = null;
    editorTabs.openTab(
      paramPath,
      paramHighlightLine > 0 ? paramHighlightLine : void 0,
      paramHighlightColumn > 0 ? paramHighlightColumn : void 0
    );
  }, [paramPath, paramHighlightLine, paramHighlightColumn, refreshSeq, projectId]);
  useEffect7(() => {
    if (pendingClosePath) {
      closeConfirmRef.current?.focus();
    }
  }, [pendingClosePath]);
  const activeTab = getEditorTab(editorTabs.state, editorTabs.state.activePath);
  const filePath = activeTab?.path ?? "";
  activeFilePathRef.current = filePath;
  const fileMeta = useMemo8(() => classifyEditorFile(filePath), [filePath]);
  const fileExt = useMemo8(() => extractFileExtension(filePath), [filePath]);
  const customViewers = useMemo8(() => {
    void viewerRegistrySeq;
    return filePath ? sdk.ui.getFileViewers?.(filePath) ?? [] : [];
  }, [filePath, sdk, viewerRegistrySeq]);
  const availableViewers = useMemo8(
    () => resolveAvailableViewers(filePath, customViewers),
    [filePath, customViewers]
  );
  const preferredViewerId = useMemo8(() => {
    void viewerRegistrySeq;
    return fileExt ? sdk.ui.getPreferredFileViewer?.(fileExt) ?? null : null;
  }, [fileExt, sdk, viewerRegistrySeq]);
  const activeViewerId = useMemo8(
    () => resolveActiveViewerId({
      availableViewers,
      tabOverrideId: filePath ? tabViewerOverrides[filePath] : null,
      preferredViewerId
    }),
    [availableViewers, filePath, tabViewerOverrides, preferredViewerId]
  );
  const activeViewer = useMemo8(
    () => availableViewers.find((viewer) => viewer.id === activeViewerId) ?? availableViewers[0],
    [availableViewers, activeViewerId]
  );
  const isMediaPreviewActive = activeViewer?.kind === "media";
  const isMarkdownPreviewActive = activeViewer?.kind === "markdown";
  const isCustomViewerActive = activeViewer?.kind === "custom";
  const isCodeEditorActive = !activeViewer || activeViewer.kind === "code";
  const selectViewerForActiveTab = useCallback3(
    (viewerId) => {
      if (!filePath) return;
      setTabViewerOverrides((prev) => ({ ...prev, [filePath]: viewerId }));
      setOpenWithOpen(false);
    },
    [filePath]
  );
  const getViewerDisplayLabel = useCallback3(
    (viewer) => {
      if (viewer.kind === "media") return t("editor.viewerMediaPreview");
      if (viewer.kind === "markdown") return t("editor.viewerMarkdownPreview");
      if (viewer.kind === "code") return t("editor.viewerCodeEditor");
      return viewer.customLabel || viewer.id;
    },
    [t]
  );
  const rawMediaUrl = useMemo8(() => {
    if (!filePath || !isMediaPreviewActive && !isCustomViewerActive) return null;
    const fromSdk = sdk.workbench?.files?.getRawUrl?.({
      path: filePath,
      projectId,
      ...reloadNonce > 0 ? { cacheBust: reloadNonce } : {}
    });
    if (fromSdk !== void 0) return fromSdk;
    return buildRawProjectFileUrl(projectId, filePath, reloadNonce);
  }, [filePath, isMediaPreviewActive, isCustomViewerActive, projectId, reloadNonce, sdk]);
  useEffect7(() => {
    setSelection(null);
  }, [filePath]);
  const content = activeTab?.draftContent ?? "";
  const isDirty = activeTab?.isDirty ?? false;
  const mtimeMs = activeTab?.mtimeMs;
  const fileSize = activeTab?.fileSize ?? 0;
  const isLoaded = activeTab?.loaded ?? false;
  const isPinned = Boolean(filePath && pinned.includes(filePath));
  const activeConflict = filePath ? conflictsByPath[filePath] ?? null : null;
  const externalChange = !activeConflict ? activeTab?.externalChange : void 0;
  useEffect7(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  const isLoadedRef = useRef6(isLoaded);
  isLoadedRef.current = isLoaded;
  useEffect7(() => {
    const isExplicitReload = reloadNonce !== lastReloadNonceRef.current;
    lastReloadNonceRef.current = reloadNonce;
    if (!filePath) {
      setStreaming(false);
      setStatPending(false);
      setError("");
      setMediaLoading(false);
      setMediaError("");
      setMediaOversized(false);
      return;
    }
    const shouldSkipTextLoad = isMediaPreviewActive || isCustomViewerActive && fileMeta.isMedia && !fileMeta.supportsSourceToggle;
    if (shouldSkipTextLoad) {
      setStreaming(false);
      setStatPending(false);
      setError("");
      setMediaError("");
      setMediaOversized(false);
      if (fileMeta.supportsSourceToggle && isDirty) {
        setMediaLoading(false);
        return;
      }
      if (!rawMediaUrl) {
        setMediaLoading(false);
        setMediaError(t("editor.mediaLoadFailed"));
        return;
      }
      loadGenRef.current += 1;
      const currentGen2 = loadGenRef.current;
      const abortController = new AbortController();
      setMediaLoading(true);
      void fetch(rawMediaUrl, { method: "HEAD", signal: abortController.signal }).then((headRes) => {
        if (abortController.signal.aborted || loadGenRef.current !== currentGen2) return;
        if (headRes.status === 413) {
          if (!fileMeta.exemptFromSizeLimit) {
            setMediaOversized(true);
          }
          setMediaLoading(false);
          return;
        }
        if (!headRes.ok) {
          setMediaError(
            `HTTP ${headRes.status}${headRes.statusText ? ` ${headRes.statusText}` : ""}`
          );
          setMediaLoading(false);
          return;
        }
        const lenHeader = headRes.headers.get("content-length");
        const parsedSize = lenHeader ? Number.parseInt(lenHeader, 10) : NaN;
        const lastModified = headRes.headers.get("last-modified");
        const parsedMtime = lastModified ? Date.parse(lastModified) : NaN;
        if (Number.isFinite(parsedSize) && parsedSize >= 0) {
          editorTabs.updateStat(filePath, {
            fileSize: parsedSize,
            mtimeMs: Number.isFinite(parsedMtime) ? parsedMtime : void 0
          });
          if (!fileMeta.exemptFromSizeLimit && isOversizedMediaFile(parsedSize)) {
            setMediaOversized(true);
            setMediaLoading(false);
            return;
          }
        }
        if (headRes.headers.get("x-atelier-read-only") === "1") {
          setReadOnlyPaths((prev) => {
            if (prev.has(filePath)) return prev;
            const next = new Set(prev);
            next.add(filePath);
            return next;
          });
        }
        setMediaLoading(false);
      }).catch((err) => {
        if (abortController.signal.aborted || loadGenRef.current !== currentGen2) return;
        setMediaError(err instanceof Error ? err.message : String(err));
        setMediaLoading(false);
      });
      return () => {
        abortController.abort();
      };
    }
    setMediaLoading(false);
    setMediaError("");
    setMediaOversized(false);
    if (isLoadedRef.current && !isExplicitReload) {
      setStreaming(false);
      setStatPending(false);
      setError("");
      return;
    }
    loadGenRef.current += 1;
    const currentGen = loadGenRef.current;
    savedInCurrentLoadRef.current = false;
    if (!savingAllRef.current) {
      savingRef.current = false;
      setSaving(false);
    }
    let alive = true;
    let subscription = null;
    const chunks = [];
    setConflictsByPath((prev) => {
      if (!(filePath in prev)) return prev;
      const next = { ...prev };
      delete next[filePath];
      return next;
    });
    setError("");
    setStreaming(true);
    setStatPending(true);
    const directReadFn = sdk.workbench?.files?.readContent;
    const load = async () => {
      if (typeof directReadFn === "function") {
        try {
          const res = await directReadFn({ path: filePath, projectId });
          if (!alive || loadGenRef.current !== currentGen) return;
          if (res.ok && res.data) {
            const text = String(res.data.text ?? "");
            const byteSize = new TextEncoder().encode(text).byteLength;
            if (pendingHistoryNavRef.current?.path === filePath) {
              pendingHistoryNavRef.current = null;
            }
            editorTabs.markLoaded(filePath, text, { forceReload: true });
            if (!savedInCurrentLoadRef.current) {
              editorTabs.updateStat(filePath, {
                fileSize: byteSize,
                mtimeMs: typeof res.data.mtimeMs === "number" && Number.isFinite(res.data.mtimeMs) ? res.data.mtimeMs : void 0
              });
            }
            if (res.data.readOnly) {
              setReadOnlyPaths((prev) => {
                if (prev.has(filePath)) return prev;
                const next = new Set(prev);
                next.add(filePath);
                return next;
              });
            }
            setStreaming(false);
            setStatPending(false);
            return;
          }
          if (!res.ok) {
            if (res.reason === "aborted") return;
            const errMsg = res.message || "Failed to read file";
            if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg, res.reason)) {
              const pending = pendingHistoryNavRef.current;
              pendingHistoryNavRef.current = null;
              setStreaming(false);
              setStatPending(false);
              handleDeletedHistoryTargetRef.current?.(pending);
              return;
            }
            setStreaming(false);
            setStatPending(false);
            setError(errMsg);
            return;
          }
        } catch (err) {
          if (!alive || loadGenRef.current !== currentGen) return;
          const errMsg = err instanceof Error ? err.message : String(err);
          if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg)) {
            const pending = pendingHistoryNavRef.current;
            pendingHistoryNavRef.current = null;
            setStreaming(false);
            setStatPending(false);
            handleDeletedHistoryTargetRef.current?.(pending);
            return;
          }
          setStreaming(false);
          setStatPending(false);
          setError(errMsg);
          return;
        }
      }
      void sdk.worker.call("fs.stat", { path: filePath }, { projectId }).then((st) => {
        if (!alive || loadGenRef.current !== currentGen || savedInCurrentLoadRef.current) return;
        editorTabs.updateStat(filePath, {
          fileSize: st?.size !== void 0 ? Number(st.size) || 0 : void 0,
          mtimeMs: typeof st?.mtimeMs === "number" && Number.isFinite(st.mtimeMs) ? st.mtimeMs : void 0
        });
      }).catch(() => void 0).finally(() => {
        if (alive && loadGenRef.current === currentGen) setStatPending(false);
      });
      try {
        const sub = await sdk.worker.openStream(
          "stream.readFileChunks",
          { path: filePath },
          {
            onChunk: (chunk) => {
              if (!alive) return;
              chunks.push(String(chunk));
            },
            onEnd: () => {
              if (!alive) return;
              editorTabs.markLoaded(filePath, chunks.join(""), { forceReload: true });
              setStreaming(false);
            },
            onError: (err) => {
              if (alive) {
                setStreaming(false);
                setError(err?.message || "Stream error");
              }
            }
          },
          { projectId }
        );
        if (!alive) {
          sub?.cancel();
          return;
        }
        subscription = sub;
      } catch {
        if (!alive) return;
        try {
          const fallback = await sdk.worker.call(
            "fs.readFile",
            { path: filePath },
            { projectId }
          );
          if (alive) {
            editorTabs.markLoaded(filePath, String(fallback?.content ?? ""), { forceReload: true });
            setStreaming(false);
          }
        } catch (err) {
          if (alive) {
            const errMsg = err instanceof Error ? err.message : String(err);
            if (pendingHistoryNavRef.current?.path === filePath && isNotFoundFileError(errMsg)) {
              const pending = pendingHistoryNavRef.current;
              pendingHistoryNavRef.current = null;
              setStreaming(false);
              handleDeletedHistoryTargetRef.current?.(pending);
              return;
            }
            setStreaming(false);
            setError(errMsg);
          }
        }
      }
    };
    void load();
    return () => {
      alive = false;
      subscription?.cancel();
    };
  }, [
    filePath,
    isMediaPreviewActive,
    isCustomViewerActive,
    fileMeta.isMedia,
    fileMeta.supportsSourceToggle,
    rawMediaUrl,
    reloadNonce,
    projectId,
    sdk
  ]);
  const diagSummary = useMemo8(() => aggregateDiagnosticsByTreePath(diagnostics), [diagnostics]);
  const fileDiagnostics = useMemo8(
    () => filePath ? diagnostics.filter((item) => item.path === filePath) : [],
    [diagnostics, filePath]
  );
  const fileLspDiagnostics = useMemo8(
    () => filePath ? lspDiagnostics.filter((item) => item.path === filePath) : [],
    [lspDiagnostics, filePath]
  );
  const handleEditorMarkersChange = useCallback3(
    (markers) => {
      if (!filePath) return;
      actions.reportEditorDiagnostics(projectId, filePath, markers);
    },
    [actions, filePath, projectId]
  );
  const lineCount = useMemo8(() => {
    if (!content) return 0;
    let count = 1;
    for (let i = 0; i < content.length; i += 1) {
      if (content.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }, [content]);
  const saveTabContent = useCallback3(
    async (targetPath, textToSave, forceOverwrite = false, silent = false) => {
      const saveFn = sdk.workbench?.files?.saveContent;
      const targetTab = getEditorTab(editorTabsRef.current.state, targetPath);
      if (!saveFn || !targetPath || savingRef.current || isDependencyReadOnlyPath2(targetPath) || readOnlyPaths.has(targetPath))
        return false;
      if (targetPath === filePath && (streaming || statPending)) return false;
      const saveGen = loadGenRef.current;
      savingRef.current = true;
      setSaving(true);
      setConflictsByPath((prev) => {
        if (!(targetPath in prev)) return prev;
        const next = { ...prev };
        delete next[targetPath];
        return next;
      });
      try {
        const res = await saveFn({
          path: targetPath,
          content: textToSave,
          ...forceOverwrite || targetTab?.mtimeMs === void 0 ? {} : { expectedMtimeMs: targetTab.mtimeMs },
          projectId
        });
        if (targetPath === filePath && loadGenRef.current !== saveGen) return false;
        if (res.ok) {
          if (targetPath === filePath) savedInCurrentLoadRef.current = true;
          editorTabs.markSaved(targetPath, textToSave, {
            mtimeMs: res.data.mtimeMs,
            fileSize: res.data.bytesWritten
          });
          if (!silent) {
            sdk.ui.toast({
              message: `Saved ${basename(targetPath)}`,
              tone: "info",
              durationMs: 1800
            });
          }
          return true;
        }
        if (res.reason === "conflict") {
          setConflictsByPath((prev) => ({
            ...prev,
            [targetPath]: {
              path: targetPath,
              message: res.message || "File was modified on disk (for example by an Agent or external tool).",
              currentMtimeMs: typeof res.details?.currentMtimeMs === "number" ? res.details.currentMtimeMs : void 0
            }
          }));
          return false;
        }
        sdk.ui.toast({
          message: res.message || `Failed to save ${basename(targetPath)}`,
          tone: "error",
          durationMs: 3200
        });
        return false;
      } catch (err) {
        if (targetPath === filePath && loadGenRef.current !== saveGen) return false;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : "Failed to save file",
          tone: "error",
          durationMs: 3200
        });
        return false;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [editorTabs, filePath, projectId, readOnlyPaths, sdk, statPending, streaming]
  );
  const handleSave = useCallback3(
    async (textToSave, forceOverwrite = false) => {
      if (!filePath) return;
      await saveTabContent(filePath, textToSave, forceOverwrite);
    },
    [filePath, saveTabContent]
  );
  const handleSaveAllDirtyTabs = useCallback3(async () => {
    if (savingAllRef.current || savingRef.current) return;
    const dirtyPaths = editorTabsRef.current.state.tabs.filter(
      (tab) => tab.isDirty && !isDependencyReadOnlyPath2(tab.path) && !readOnlyPaths.has(tab.path)
    ).map((tab) => tab.path);
    if (dirtyPaths.length === 0) {
      sdk.ui.toast({
        message: t("editor.noDirtyTabsToSave"),
        tone: "info",
        durationMs: 1800
      });
      return;
    }
    const startProjectId = projectId;
    savingAllRef.current = true;
    let result;
    try {
      result = await runSaveAllDirtyTabs({
        dirtyPaths,
        startProjectId,
        getCurrentProjectId: () => prevProjectIdRef.current,
        getLatestTab: (targetPath) => getEditorTab(editorTabsRef.current.state, targetPath),
        isReadOnlyPath: (targetPath) => isDependencyReadOnlyPath2(targetPath) || readOnlyPaths.has(targetPath),
        saveTab: (targetPath, draftContent) => saveTabContent(targetPath, draftContent, false, true)
      });
    } finally {
      savingAllRef.current = false;
    }
    if (result.abortedByProjectSwitch) return;
    if (result.failedCount === 0 && result.savedCount > 0) {
      sdk.ui.toast({
        message: t("editor.savedAllCount", { count: result.savedCount }),
        tone: "info",
        durationMs: 2e3
      });
    } else if (result.failedCount > 0) {
      if (result.firstFailedPath && result.firstFailedPath !== activeFilePathRef.current) {
        editorTabsRef.current.setActiveTab(result.firstFailedPath);
      }
      sdk.ui.toast({
        message: t("editor.savedAllPartial", {
          saved: result.savedCount,
          failed: result.failedCount
        }),
        tone: "warning",
        durationMs: 3200
      });
    }
  }, [projectId, readOnlyPaths, saveTabContent, sdk, t]);
  const handleRequestCloseTab = useCallback3(
    (targetPath) => {
      const targetTab = getEditorTab(editorTabs.state, targetPath);
      if (targetTab?.isDirty) {
        setPendingClosePath(targetPath);
        if (targetPath !== filePath) {
          editorTabs.setActiveTab(targetPath);
        }
        return;
      }
      if (pendingClosePath === targetPath) setPendingClosePath(null);
      editorTabs.closeTab(targetPath, targetPath === filePath ? cursorRef.current : void 0);
    },
    [editorTabs, filePath, pendingClosePath]
  );
  const handleSaveAndClose = useCallback3(async () => {
    if (!pendingClosePath) return;
    const targetTab = getEditorTab(editorTabs.state, pendingClosePath);
    if (!targetTab) {
      setPendingClosePath(null);
      return;
    }
    const ok = await saveTabContent(pendingClosePath, targetTab.draftContent, false);
    if (ok) {
      editorTabs.closeTab(
        pendingClosePath,
        pendingClosePath === filePath ? cursorRef.current : void 0
      );
      setPendingClosePath(null);
    }
  }, [editorTabs, filePath, pendingClosePath, saveTabContent]);
  const handleDiscardAndClose = useCallback3(() => {
    if (!pendingClosePath) return;
    editorTabs.closeTab(
      pendingClosePath,
      pendingClosePath === filePath ? cursorRef.current : void 0
    );
    setPendingClosePath(null);
  }, [editorTabs, filePath, pendingClosePath]);
  const handleCopyPath = async () => {
    if (!filePath) return false;
    try {
      await copyText(filePath);
      setCopiedPath(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1600);
      return true;
    } catch {
      return false;
    }
  };
  const handleOpenLocation = useCallback3(
    (location, meta) => {
      if (!location.path) return;
      const origin = meta?.origin ?? (activeFilePathRef.current ? {
        path: activeFilePathRef.current,
        line: cursorRef.current.line,
        column: cursorRef.current.column
      } : null);
      if (origin) {
        navHistory.recordOrigin(origin, {
          path: location.path,
          line: location.line,
          column: location.column
        });
      }
      pendingHistoryNavRef.current = null;
      editorTabs.openTab(location.path, location.line, location.column, {
        endLine: location.endLine,
        endColumn: location.endColumn
      });
      setCursor({ line: location.line, column: location.column });
    },
    [editorTabs, navHistory]
  );
  const handleNavigationJump = useCallback3(
    (origin, target) => {
      navHistory.recordOrigin(origin, target);
    },
    [navHistory]
  );
  const executeHistoryNavigation = useCallback3(
    (direction, continueContext) => {
      const previousPath = continueContext?.previousPath ?? activeFilePathRef.current;
      let remaining = continueContext?.remainingSteps ?? 50;
      const currentEntry = !continueContext && activeFilePathRef.current ? {
        path: activeFilePathRef.current,
        line: cursorRef.current.line,
        column: cursorRef.current.column
      } : null;
      let stepCurrent = currentEntry;
      while (remaining > 0) {
        remaining -= 1;
        const target = direction === "back" ? navHistory.goBack(stepCurrent) : navHistory.goForward(stepCurrent);
        stepCurrent = null;
        if (!target) {
          if (previousPath) {
            navHistory.rollbackOrigin(direction, previousPath);
          }
          if (continueContext?.previousPath && getEditorTab(editorTabs.state, continueContext.previousPath)) {
            navHistory.runWithoutRecording(() => {
              editorTabs.setActiveTab(continueContext.previousPath);
            });
          }
          return;
        }
        const existingTab = getEditorTab(editorTabs.state, target.path);
        if (existingTab?.externalChange === "deleted" && !existingTab.isDirty) {
          navHistory.prunePath(target.path);
          sdk.ui.toast({
            message: t("editor.navTargetDeleted", { name: basename(target.path) }),
            tone: "info",
            durationMs: 2400
          });
          continue;
        }
        navHistory.runWithoutRecording(() => {
          pendingHistoryNavRef.current = existingTab?.loaded ? null : {
            direction,
            path: target.path,
            previousPath,
            remainingSteps: remaining
          };
          editorTabs.openTab(target.path, target.line, target.column);
          setCursor({ line: target.line, column: target.column });
        });
        return;
      }
    },
    [editorTabs, navHistory, sdk, t]
  );
  const handleDeletedHistoryTargetRef = useRef6(null);
  handleDeletedHistoryTargetRef.current = (pending) => {
    editorTabs.closeByPrefix(pending.path);
    navHistory.prunePath(pending.path);
    sdk.ui.toast({
      message: t("editor.navTargetDeleted", { name: basename(pending.path) }),
      tone: "info",
      durationMs: 2400
    });
    executeHistoryNavigation(pending.direction, {
      previousPath: pending.previousPath,
      remainingSteps: pending.remainingSteps
    });
  };
  const pendingClosePathRef = useRef6(pendingClosePath);
  pendingClosePathRef.current = pendingClosePath;
  const handleRequestCloseTabRef = useRef6(handleRequestCloseTab);
  handleRequestCloseTabRef.current = handleRequestCloseTab;
  const handleSaveAllDirtyTabsRef = useRef6(handleSaveAllDirtyTabs);
  handleSaveAllDirtyTabsRef.current = handleSaveAllDirtyTabs;
  const handleQuoteToChatRef = useRef6(handleQuoteToChat);
  handleQuoteToChatRef.current = handleQuoteToChat;
  const editorTabsRef = useRef6(editorTabs);
  editorTabsRef.current = editorTabs;
  const handleCopyPathRef = useRef6(handleCopyPath);
  handleCopyPathRef.current = handleCopyPath;
  const revealPathInExplorerRef = useRef6(actions.revealPathInExplorer);
  revealPathInExplorerRef.current = actions.revealPathInExplorer;
  const sdkRef = useRef6(sdk);
  sdkRef.current = sdk;
  const tRef = useRef6(t);
  tRef.current = t;
  useEffect7(() => {
    const onKeyDown = (event) => {
      if (!isWorkbenchVisibleInDom()) return;
      const currentShortcutPrefs = sdkRef.current.workbench.getShortcutPreferences?.();
      const dir = matchHistoryNavigationShortcut(event, void 0, currentShortcutPrefs);
      if (dir) {
        if (isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        executeHistoryNavigation(dir);
        return;
      }
      const tabAction = matchEditorTabShortcut(event, void 0, currentShortcutPrefs);
      if (!tabAction) return;
      if (pendingClosePathRef.current || isModalDialogOpenInDom()) return;
      if (tabAction.type === "save-all-tabs") {
        if (isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void handleSaveAllDirtyTabsRef.current();
        return;
      }
      if (tabAction.type === "quote-to-chat") {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void handleQuoteToChatRef.current();
        return;
      }
      if (tabAction.type === "close-active-tab") {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        handleRequestCloseTabRef.current(activeFilePathRef.current);
        return;
      }
      if (tabAction.type === "reopen-closed-tab") {
        if (isNonEditorEditableTarget(event)) return;
        const reopened = editorTabsRef.current.reopenLastClosedTab();
        if (!reopened) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (tabAction.type === "cycle-tab") {
        if (isNonEditorEditableTarget(event) || editorTabsRef.current.state.tabs.length <= 1)
          return;
        event.preventDefault();
        event.stopPropagation();
        editorTabsRef.current.cycleTab(tabAction.direction);
        return;
      }
      if (tabAction.type === "activate-tab-index") {
        if (isNonEditorEditableTarget(event)) return;
        if (tabAction.index > editorTabsRef.current.state.tabs.length) return;
        event.preventDefault();
        event.stopPropagation();
        editorTabsRef.current.activateTabByIndex(tabAction.index);
        return;
      }
      if (tabAction.type === "toggle-word-wrap") {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setWrapLines((v) => !v);
        return;
      }
      if (tabAction.type === "reveal-in-explorer") {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        revealPathInExplorerRef.current(activeFilePathRef.current);
        return;
      }
      if (tabAction.type === "copy-relative-path") {
        if (!activeFilePathRef.current || isNonEditorEditableTarget(event)) return;
        event.preventDefault();
        event.stopPropagation();
        void copyPathWithToast(
          () => handleCopyPathRef.current(),
          () => {
            sdkRef.current.ui.toast({
              message: tRef.current("explorer.menuCopiedRelativePath"),
              tone: "info",
              durationMs: 1600
            });
          }
        );
      }
    };
    const onMouseDown = (event) => {
      if (!isWorkbenchVisibleInDom()) return;
      const dir = matchHistoryNavigationMouseButton(event.button);
      if (!dir) return;
      event.preventDefault();
    };
    const onMouseUp = (event) => {
      if (!isWorkbenchVisibleInDom()) return;
      const dir = matchHistoryNavigationMouseButton(event.button);
      if (!dir) return;
      event.preventDefault();
      event.stopPropagation();
      executeHistoryNavigation(dir);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", onMouseUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", onMouseUp, true);
    };
  }, [executeHistoryNavigation]);
  const handleFindReferences = useCallback3(
    async (request) => {
      const diagApi = sdk.workbench?.diagnostics;
      if (!diagApi || !projectId || !request.path) return;
      refQueryGenRef.current += 1;
      const queryGen = refQueryGenRef.current;
      focusBottomPanel("references");
      setReferencesState({
        path: request.path,
        line: request.line,
        column: request.column,
        loading: true,
        locations: []
      });
      try {
        const res = await diagApi.getReferences({
          path: request.path,
          line: request.line,
          column: request.column,
          includeDeclaration: true,
          projectId
        });
        if (refQueryGenRef.current !== queryGen) return;
        if (res.ok) {
          setReferencesState({
            path: request.path,
            line: request.line,
            column: request.column,
            loading: false,
            locations: res.data
          });
        } else {
          setReferencesState({
            path: request.path,
            line: request.line,
            column: request.column,
            loading: false,
            error: res.message || "Language server unavailable for references.",
            locations: []
          });
        }
      } catch (err) {
        if (refQueryGenRef.current !== queryGen) return;
        setReferencesState({
          path: request.path,
          line: request.line,
          column: request.column,
          loading: false,
          error: err instanceof Error ? err.message : "Failed to fetch references.",
          locations: []
        });
      }
    },
    [focusBottomPanel, projectId, sdk, setReferencesState]
  );
  const isReadOnlyFile = Boolean(
    filePath && (isDependencyReadOnlyPath2(filePath) || readOnlyPaths.has(filePath))
  );
  const canSave = Boolean(
    !isReadOnlyFile && typeof sdk.workbench?.files?.saveContent === "function" && CodeEditor && filePath
  );
  const canFindRefs = Boolean(
    sdk.workbench?.diagnostics && projectId && filePath && !filePath.startsWith("@external/")
  );
  const inferredLanguage = filePath ? resolveMonacoLanguageId(filePath, void 0, { dynamicRules, fileAssociations }) : inferLanguage(filePath);
  const langOverrideKey = filePath ? `${projectId ?? ""}:${filePath}` : "";
  const explicitLanguageOverride = langOverrideKey ? languageOverrides[langOverrideKey] : void 0;
  const language = explicitLanguageOverride ?? inferredLanguage;
  const dirtyInlineBytes = useMemo8(() => {
    if (!isMediaPreviewActive || !fileMeta.supportsSourceToggle || !isDirty) return void 0;
    const encoded = new TextEncoder().encode(content);
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  }, [content, fileMeta.supportsSourceToggle, isDirty, isMediaPreviewActive]);
  const pendingCloseTab = pendingClosePath ? getEditorTab(editorTabs.state, pendingClosePath) : void 0;
  const pathSegments = useMemo8(() => {
    if (filePath.startsWith("@external/")) {
      const rest = filePath.slice("@external/".length).replace(/\\/gu, "/").split("/").filter(Boolean);
      const compact = rest.length > 4 ? ["\u2026", ...rest.slice(-4)] : rest;
      return [t("editor.externalReadOnly"), ...compact];
    }
    return filePath.replace(/\\/gu, "/").split("/").filter(Boolean);
  }, [filePath, t]);
  const isSplit = isSplitLayout(editorTabs.groupsState);
  const activeGroupId = editorTabs.groupsState.activeGroupId;
  const handleRequestCloseTabInSplit = useCallback3(
    (groupId, targetPath) => {
      const leaves = listGroupLeaves(editorTabs.groupsState.root);
      const openGroupCount = leaves.filter((l) => l.tabs.includes(targetPath)).length;
      const buf = editorTabs.groupsState.buffers[targetPath];
      if (!buf?.isDirty || openGroupCount > 1) {
        editorTabs.closeTabInGroup(groupId, targetPath);
        return;
      }
      editorTabs.focusGroup(groupId);
      editorTabs.openTabInGroup(groupId, targetPath);
      setPendingClosePath(targetPath);
    },
    [editorTabs]
  );
  if (isSplit) {
    return /* @__PURE__ */ jsxs11("div", { className: "ce-surface ce-surface--editor ce-surface--split", "data-plugin-id": PLUGIN_ID, children: [
      pendingClosePath ? /* @__PURE__ */ jsxs11(
        "div",
        {
          ref: closeConfirmRef,
          tabIndex: -1,
          className: "ce-banner ce-banner--warning",
          role: "alertdialog",
          "aria-label": t("editor.unsavedPrompt", { name: basename(pendingClosePath) }),
          children: [
            /* @__PURE__ */ jsx12("span", { children: t("editor.unsavedPrompt", { name: basename(pendingClosePath) }) }),
            /* @__PURE__ */ jsxs11("div", { className: "ce-banner-actions", children: [
              /* @__PURE__ */ jsx12(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-primary",
                  onClick: async () => {
                    const target = pendingClosePath;
                    setPendingClosePath(null);
                    const buf = editorTabs.groupsState.buffers[target];
                    if (buf) {
                      const ok = await saveTabContent(target, buf.draftContent, false);
                      if (ok) editorTabs.closeTabInGroup(activeGroupId, target);
                    }
                  },
                  children: t("editor.saveAndClose")
                }
              ),
              /* @__PURE__ */ jsx12(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-danger",
                  onClick: () => {
                    const target = pendingClosePath;
                    setPendingClosePath(null);
                    editorTabs.closeTabInGroup(activeGroupId, target);
                  },
                  children: t("editor.discardAndClose")
                }
              ),
              /* @__PURE__ */ jsx12("button", { type: "button", className: "ce-btn", onClick: () => setPendingClosePath(null), children: t("explorer.cancel") })
            ] })
          ]
        }
      ) : null,
      /* @__PURE__ */ jsx12(
        EditorGroupGrid,
        {
          root: editorTabs.groupsState.root,
          activeGroupId,
          SplitPane,
          onResizeBranch: (branchId, sizes) => editorTabs.resizeBranch(branchId, sizes),
          renderLeaf: (leaf, { isActiveGroup, isSplit: leafIsSplit }) => /* @__PURE__ */ jsx12(
            SplitLeafPane,
            {
              group: leaf,
              groupsState: editorTabs.groupsState,
              isActiveGroup,
              isSplit: leafIsSplit,
              projectId,
              sdk,
              editorTabs,
              CodeEditor,
              CodeViewer,
              diagnosticsByFile: diagSummary.byFile,
              lspDiagnostics,
              pinnedPaths: pinned,
              wrapLines,
              onToggleWrap: () => setWrapLines((v) => !v),
              onTogglePin: togglePin,
              onRevealInExplorer: (p) => actions.revealPathInExplorer(p),
              onRevealInFileManager: (p) => {
                void sdk.worker.call("fs.revealInFileManager", { path: p }, { projectId });
              },
              onCopyRelativePath: (p) => void copyPathWithToast(
                () => copyText(p).then(
                  () => true,
                  () => false
                ),
                () => sdk.ui.toast({
                  message: t("explorer.menuCopiedRelativePath"),
                  tone: "info",
                  durationMs: 1600
                })
              ),
              onCopyName: (p) => void copyPathWithToast(
                () => copyText(basename(p)).then(
                  () => true,
                  () => false
                ),
                () => sdk.ui.toast({
                  message: t("explorer.toastCopied", { name: basename(p) }),
                  tone: "info",
                  durationMs: 1600
                })
              ),
              onRequestCloseTab: handleRequestCloseTabInSplit,
              onSplitGroup: (groupId, orientation, targetPath) => editorTabs.splitGroup(groupId, orientation, targetPath),
              onCloseGroup: (groupId) => editorTabs.closeGroup(groupId),
              onSaveTab: (targetPath, nextContent) => saveTabContent(targetPath, nextContent, false),
              onMoveTab: (fromGroupId, toGroupId, targetPath, targetIndex) => editorTabs.moveTabBetweenGroups(fromGroupId, toGroupId, targetPath, targetIndex),
              onOpenLocation: handleOpenLocation,
              onCursorChange: setCursor,
              onSelectionChange: setSelection,
              onFindReferences: (req) => void handleFindReferences(req),
              onMarkersChange: (targetPath, markers) => {
                actions.reportEditorDiagnostics(projectId, targetPath, markers);
              },
              onVimCommand: (command) => {
                if (command === "save-all") {
                  void handleSaveAllDirtyTabsRef.current();
                } else if (command === "close-tab") {
                  if (activeFilePathRef.current) {
                    handleRequestCloseTabInSplit(activeGroupId, activeFilePathRef.current);
                  }
                } else if (command === "nav-back") {
                  executeHistoryNavigation("back");
                } else if (command === "nav-forward") {
                  executeHistoryNavigation("forward");
                } else if (command === "quick-open") {
                  void sdkRef.current.commands.execute(`${PLUGIN_ID}:quick-open`);
                } else if (command === "workspace-search") {
                  void sdkRef.current.commands.execute(`${PLUGIN_ID}:open-search`);
                } else if (command === "focus-explorer") {
                  sdkRef.current.ui.focusSlot?.("ide-sidebar", "file-tree");
                } else if (command === "next-tab") {
                  editorTabsRef.current.cycleTab("next");
                } else if (command === "prev-tab") {
                  editorTabsRef.current.cycleTab("prev");
                } else if (command === "open-vim-cheatsheet") {
                  setVimCheatsheetOpen(true);
                }
              },
              editorActionRequest: isActiveGroup ? editorActionRequest : void 0
            },
            leaf.id
          )
        }
      ),
      /* @__PURE__ */ jsxs11("div", { className: "ce-meta-row", children: [
        /* @__PURE__ */ jsxs11("div", { className: "ce-meta-group", children: [
          /* @__PURE__ */ jsxs11(
            "button",
            {
              type: "button",
              className: "ce-meta-trigger",
              onClick: () => focusBottomPanel("problems"),
              title: t("editor.openProblemsPanel", { count: fileDiagnostics.length }),
              children: [
                /* @__PURE__ */ jsx12(
                  CircleExclamationPoint,
                  {
                    size: 11,
                    className: diagSummary.totalErrors > 0 ? "ce-problems-icon--error" : void 0,
                    "aria-hidden": "true"
                  }
                ),
                /* @__PURE__ */ jsx12("span", { className: diagSummary.totalErrors > 0 ? "ce-diag-count--error" : void 0, children: diagSummary.totalErrors }),
                /* @__PURE__ */ jsx12(
                  TriangleExclamationPoint,
                  {
                    size: 11,
                    className: diagSummary.totalWarnings > 0 ? "ce-problems-icon--warning" : void 0,
                    "aria-hidden": "true"
                  }
                ),
                /* @__PURE__ */ jsx12(
                  "span",
                  {
                    className: diagSummary.totalWarnings > 0 ? "ce-diag-count--warning" : void 0,
                    children: diagSummary.totalWarnings
                  }
                )
              ]
            }
          ),
          /* @__PURE__ */ jsx12("span", { children: t("editor.cursorPosition", { line: cursor.line, column: cursor.column }) })
        ] }),
        /* @__PURE__ */ jsxs11("div", { className: "ce-meta-group", children: [
          /* @__PURE__ */ jsx12(LspProgressPill, { items: lspProgress.items, showReady: lspProgress.showReady, t }),
          /* @__PURE__ */ jsx12("span", { className: isDirty ? "ce-meta-sync--dirty" : "ce-meta-sync", children: isDirty ? t("editor.unsavedStatus") : t("editor.syncedStatus") })
        ] })
      ] })
    ] });
  }
  return /* @__PURE__ */ jsxs11("div", { className: "ce-surface ce-surface--editor", "data-plugin-id": PLUGIN_ID, children: [
    /* @__PURE__ */ jsx12(
      EditorTabBar,
      {
        groupId: activeGroupId,
        isSplit: false,
        isActiveGroup: true,
        tabs: editorTabs.state.tabs,
        activePath: editorTabs.state.activePath,
        onSplitRight: (targetPath) => editorTabs.splitGroup(activeGroupId, "horizontal", targetPath),
        onSplitDown: (targetPath) => editorTabs.splitGroup(activeGroupId, "vertical", targetPath),
        onMoveTab: (fromGroupId, targetPath, targetIndex) => editorTabs.moveTabBetweenGroups(fromGroupId, activeGroupId, targetPath, targetIndex),
        diagnosticsByFile: diagSummary.byFile,
        backTarget: navHistory.backTarget,
        forwardTarget: navHistory.forwardTarget,
        onNavigateBack: () => executeHistoryNavigation("back"),
        onNavigateForward: () => executeHistoryNavigation("forward"),
        onSelectTab: (targetPath) => {
          setPendingClosePath(null);
          if (filePath && targetPath !== filePath) {
            navHistory.recordOrigin(
              { path: filePath, line: cursorRef.current.line, column: cursorRef.current.column },
              { path: targetPath, line: 1, column: 1 }
            );
          }
          pendingHistoryNavRef.current = null;
          editorTabs.setActiveTab(targetPath);
        },
        onRequestCloseTab: handleRequestCloseTab,
        onCloseOtherTabs: (keepPath) => {
          setPendingClosePath(null);
          editorTabs.closeOtherTabs(keepPath);
        },
        onCloseCleanTabs: () => {
          setPendingClosePath(null);
          editorTabs.closeCleanTabs();
        },
        recentlyClosedCount: editorTabs.state.recentlyClosed?.length ?? 0,
        onReopenLastClosedTab: () => {
          editorTabs.reopenLastClosedTab();
        },
        dirtyCount: editorTabs.state.tabs.filter((tab) => tab.isDirty).length,
        onSaveAllDirtyTabs: () => {
          void handleSaveAllDirtyTabs();
        }
      }
    ),
    !filePath ? /* @__PURE__ */ jsx12("div", { className: "ce-empty-editor", children: t("editor.empty") }) : /* @__PURE__ */ jsxs11(Fragment7, { children: [
      /* @__PURE__ */ jsx12(
        EditorToolbar,
        {
          filePath,
          pathSegments,
          fileMeta,
          fileExt,
          fileSize,
          language,
          streaming,
          statPending,
          isDirty,
          saving,
          isPinned,
          copiedPath,
          wrapLines,
          canSave,
          canFindRefs,
          hasCodeEditor: Boolean(CodeEditor),
          isCodeEditorActive,
          isMediaPreviewActive,
          isMarkdownPreviewActive,
          availableViewers,
          activeViewerId,
          preferredViewerId,
          openWithOpen,
          openWithRef,
          openWithTriggerRef,
          selection,
          shortcutPrefs,
          canSetPreferredFileViewer: Boolean(sdk.ui.setPreferredFileViewer),
          getViewerDisplayLabel,
          onSelectViewer: selectViewerForActiveTab,
          onToggleOpenWith: () => setOpenWithOpen((prev) => !prev),
          onSetPreferredViewer: (ext, viewerId) => {
            sdk.ui.setPreferredFileViewer?.(ext, viewerId);
            setOpenWithOpen(false);
          },
          onSave: () => {
            if (CodeEditor) {
              triggerEditorAction("save");
            } else {
              void handleSave(content, false);
            }
          },
          onFormat: handleFormatDocument,
          onAutoFixAll: () => triggerEditorAction("autoFixAll"),
          onFindReferences: () => void handleFindReferences({
            path: filePath,
            line: cursor.line,
            column: cursor.column
          }),
          onFind: () => triggerEditorAction("find"),
          onReplace: () => triggerEditorAction("replace"),
          onToggleWrap: () => setWrapLines((v) => !v),
          onOpenDiff: () => actions.openDiffSurface(filePath),
          onQuoteToChat: () => void handleQuoteToChat(),
          onTogglePin: () => togglePin(filePath),
          onCopyPath: handleCopyPath,
          onOpenPreview: () => void sdk.workbench.files.openPreview({
            path: filePath,
            line: cursor.line
          }),
          onReload: () => setReloadNonce((n) => n + 1),
          t
        }
      ),
      /* @__PURE__ */ jsx12(
        EditorStatusBanners,
        {
          pendingCloseTabPath: pendingCloseTab?.path ?? null,
          closeConfirmRef,
          externalChange,
          activeConflict,
          canSave,
          saving,
          onCancelClose: () => setPendingClosePath(null),
          onSaveAndClose: () => void handleSaveAndClose(),
          onDiscardAndClose: handleDiscardAndClose,
          onReloadExternalChange: () => {
            editorTabs.clearExternalChange(filePath);
            setReloadNonce((n) => n + 1);
          },
          onKeepExternalDraft: () => editorTabs.clearExternalChange(filePath),
          onSaveToRestoreDeleted: () => void handleSave(content, true),
          onCloseDeletedTab: () => editorTabs.closeTab(filePath),
          onReloadConflict: () => {
            setConflictsByPath((prev) => {
              if (!filePath || !(filePath in prev)) return prev;
              const next = { ...prev };
              delete next[filePath];
              return next;
            });
            setReloadNonce((n) => n + 1);
          },
          onOverwriteConflict: () => void handleSave(content, true),
          onDismissConflict: () => setConflictsByPath((prev) => {
            if (!filePath || !(filePath in prev)) return prev;
            const next = { ...prev };
            delete next[filePath];
            return next;
          }),
          t
        }
      ),
      isMediaPreviewActive || isMarkdownPreviewActive ? /* @__PURE__ */ jsx12(
        EditorMediaPreview,
        {
          mode: isMediaPreviewActive ? "media" : "markdown",
          projectId,
          filePath,
          fileMeta,
          fileSize,
          content,
          error,
          isDirty,
          reloadNonce,
          mediaOversized,
          mediaError,
          mediaLoading,
          rawMediaUrl,
          dirtyInlineBytes,
          FilePreview,
          onOpenExternal: () => void sdk.workbench.files.openPreview({ path: filePath }),
          onSwitchToSource: () => selectViewerForActiveTab(BUILTIN_VIEWER_CODE),
          onRetryMedia: () => {
            setMediaError("");
            setReloadNonce((n) => n + 1);
          },
          onMediaError: setMediaError,
          t
        }
      ) : isCustomViewerActive && activeViewer?.customViewer ? /* @__PURE__ */ jsx12("div", { className: "ce-custom-viewer-shell", children: activeViewer.customViewer.render({
        filePath,
        fileName: basename(filePath),
        projectId: projectId ?? null,
        rawUrl: rawMediaUrl,
        mimeType: fileMeta.mimeType,
        sizeBytes: fileSize,
        content: fileMeta.isMedia ? void 0 : content,
        onReload: () => setReloadNonce((n) => n + 1)
      }) }) : error ? /* @__PURE__ */ jsx12("div", { className: "ce-error-box", children: error }) : /* @__PURE__ */ jsxs11("div", { className: "ce-editor-shell", children: [
        /* @__PURE__ */ jsx12(LspProgressBar, { active: lspProgress.isActive }),
        CodeEditor ? /* @__PURE__ */ jsx12(
          CodeEditor,
          {
            value: content,
            filePath,
            keepCurrentModel: true,
            viewStateKey: `${activeGroupId}::${filePath}`,
            language: explicitLanguageOverride,
            projectId,
            readOnly: streaming || statPending || isReadOnlyFile,
            wrapLines,
            minimap: false,
            height: "100%",
            revealTarget: activeTab?.revealTarget,
            contentReady: isLoaded,
            revealLine: activeTab?.revealLine,
            revealColumn: activeTab?.revealColumn,
            revealSeq: activeTab?.revealSeq,
            editorActionRequest,
            diagnostics: fileLspDiagnostics,
            onChange: (nextValue) => {
              editorTabs.updateDraft(filePath, nextValue);
              if (activeConflict && filePath) {
                setConflictsByPath((prev) => {
                  if (!(filePath in prev)) return prev;
                  const next = { ...prev };
                  delete next[filePath];
                  return next;
                });
              }
            },
            onSave: (nextValue) => handleSave(nextValue, false),
            onOpenLocation: handleOpenLocation,
            onNavigationJump: handleNavigationJump,
            onCursorChange: setCursor,
            onSelectionChange: setSelection,
            onFindReferences: (req) => void handleFindReferences(req),
            onMarkersChange: handleEditorMarkersChange,
            onVimCommand: (command) => {
              if (command === "save-all") {
                void handleSaveAllDirtyTabsRef.current();
              } else if (command === "close-tab") {
                if (activeFilePathRef.current) {
                  handleRequestCloseTabRef.current(activeFilePathRef.current);
                }
              } else if (command === "nav-back") {
                executeHistoryNavigation("back");
              } else if (command === "nav-forward") {
                executeHistoryNavigation("forward");
              } else if (command === "quick-open") {
                void sdkRef.current.commands.execute(`${PLUGIN_ID}:quick-open`);
              } else if (command === "workspace-search") {
                void sdkRef.current.commands.execute(`${PLUGIN_ID}:open-search`);
              } else if (command === "focus-explorer") {
                sdkRef.current.ui.focusSlot?.("ide-sidebar", "file-tree");
              } else if (command === "next-tab") {
                editorTabsRef.current.cycleTab("next");
              } else if (command === "prev-tab") {
                editorTabsRef.current.cycleTab("prev");
              } else if (command === "open-vim-cheatsheet") {
                setVimCheatsheetOpen(true);
              }
            }
          }
        ) : /* @__PURE__ */ jsx12(
          CodeViewer,
          {
            code: content,
            language,
            filePath,
            showLineNumbers: true,
            wrapLines,
            maxHeightClassName: "max-h-full"
          }
        )
      ] }),
      /* @__PURE__ */ jsx12(
        EditorMetaFooter,
        {
          filePath,
          fileMeta,
          fileSize,
          language,
          isLanguageOverridden: Boolean(explicitLanguageOverride),
          isMediaPreviewActive,
          isDirty,
          mtimeMs,
          cursor,
          lineCount,
          fileDiagnosticsCount: fileDiagnostics.length,
          totalErrors: diagSummary.totalErrors,
          totalWarnings: diagSummary.totalWarnings,
          referencesCount: referencesState ? referencesState.locations.length : null,
          shortcutPrefs,
          editorExtSnapshot,
          lspProgress,
          fileAssociations,
          dynamicRules,
          onFocusProblems: () => focusBottomPanel("problems"),
          onFocusReferences: () => focusBottomPanel("references"),
          onToggleVimMode: () => {
            const next = (shortcutPrefs?.editorKeymapMode ?? "default") === "vim" ? "default" : "vim";
            void sdk.workbench.setEditorKeymapMode?.(next);
          },
          onOpenVimCheatsheet: () => setVimCheatsheetOpen(true),
          onSelectLanguage: (nextLang) => {
            if (!langOverrideKey) return;
            setLanguageOverrides((prev) => {
              const next = { ...prev };
              if (nextLang) {
                next[langOverrideKey] = nextLang;
              } else {
                delete next[langOverrideKey];
              }
              return next;
            });
          },
          onSetFileAssociation: async (pattern, nextLang) => {
            const extApi = sdk.workbench?.editorExtensions;
            if (!extApi?.setFileAssociation) return;
            const res = await extApi.setFileAssociation({
              pattern,
              languageId: nextLang,
              scope: "global",
              projectId: projectId ?? null
            });
            if (res.ok) {
              setFileAssociations(res.data);
              if (langOverrideKey) {
                setLanguageOverrides((prev) => {
                  const next = { ...prev };
                  delete next[langOverrideKey];
                  return next;
                });
              }
              sdk.ui.toast({
                message: nextLang ? t("editor.languageAssociationSaved", { pattern, lang: nextLang }) : t("editor.languageAssociationCleared", { pattern }),
                tone: "success",
                durationMs: 2600
              });
            }
          },
          t
        }
      )
    ] }),
    vimCheatsheetOpen && /* @__PURE__ */ jsx12(
      VimCheatsheetModal,
      {
        snapshot: editorExtSnapshot,
        onClose: () => setVimCheatsheetOpen(false),
        onOpenVimExtensions: () => {
          sdkRef.current.ui.focusSlot?.("ide-sidebar", "extensions");
        }
      }
    )
  ] });
}

// examples/plugins/code-explorer-ide/src/client/cross-plugin-diff.ts
var GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND = "community.git-release-pilot:open-diff";
async function executeOpenDiffDelegation(executeCommand, notify, filePath) {
  const normalizedPath = typeof filePath === "string" ? filePath.trim() : "";
  const args = normalizedPath ? { path: normalizedPath } : {};
  if (!executeCommand) {
    notify({
      message: "Git Diff requires the Git Release Pilot plugin to be enabled.",
      tone: "info",
      durationMs: 3200
    });
    return { ok: false, reason: "unavailable" };
  }
  try {
    const result = await executeCommand(GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND, args);
    if (result.ok) {
      return { ok: true };
    }
    if (result.reason === "unavailable") {
      notify({
        message: "Git Diff requires the Git Release Pilot plugin to be enabled.",
        tone: "info",
        durationMs: 3200
      });
      return { ok: false, reason: "unavailable" };
    }
    notify({
      message: result.message || "Unable to open Git Diff.",
      tone: "error",
      durationMs: 3200
    });
    return { ok: false, reason: "error" };
  } catch (err) {
    notify({
      message: err instanceof Error ? err.message : "Unable to open Git Diff.",
      tone: "error",
      durationMs: 3200
    });
    return { ok: false, reason: "error" };
  }
}

// examples/plugins/code-explorer-ide/src/client/file-tree-navigation.ts
function normalizeTreePath(raw) {
  return raw.replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "");
}
function getParentDir(filePath) {
  const norm = normalizeTreePath(filePath);
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(0, idx) : "";
}
function getAncestorDirs(filePath) {
  const norm = normalizeTreePath(filePath);
  if (!norm) return [""];
  const parts = norm.split("/").filter(Boolean);
  const ancestors = [""];
  for (let i = 1; i < parts.length; i += 1) {
    ancestors.push(parts.slice(0, i).join("/"));
  }
  return ancestors;
}
function validateEntryName(rawName) {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, error: "Name cannot be empty." };
  }
  if (name === "." || name === "..") {
    return { ok: false, error: 'Name cannot be "." or "..".' };
  }
  if (name.includes("/") || name.includes("\\")) {
    return { ok: false, error: 'Name cannot contain path separators ("/" or "\\").' };
  }
  if (/[\u0000-\u001f\u007f]/u.test(name)) {
    return { ok: false, error: "Name contains invalid control characters." };
  }
  return { ok: true, name };
}
function flattenVisibleTree(dirCache, expanded, filter) {
  const needle = filter.trim().toLowerCase();
  function walk(dirPath, depth) {
    const entries = dirCache[dirPath];
    if (!entries) return [];
    const out = [];
    for (const entry of entries) {
      const entryPath = dirPath ? `${dirPath}/${entry.name}` : entry.name;
      const isDir = Boolean(entry.isDirectory || entry.kind === "directory");
      const matchesFilter = !needle || entry.name.toLowerCase().includes(needle) || entryPath.toLowerCase().includes(needle);
      const isOpen = expanded.has(entryPath);
      if (isDir) {
        const children = isOpen ? walk(entryPath, depth + 1) : [];
        if (needle && !matchesFilter && children.length === 0) {
          continue;
        }
        out.push({
          path: entryPath,
          name: entry.name,
          depth,
          isDirectory: true,
          parentPath: dirPath,
          isExpanded: isOpen
        });
        out.push(...children);
      } else {
        if (!matchesFilter) continue;
        out.push({
          path: entryPath,
          name: entry.name,
          depth,
          isDirectory: false,
          parentPath: dirPath,
          isExpanded: false
        });
      }
    }
    return out;
  }
  return walk("", 0);
}
function resolveTreeKeyAction(nodes, focusedPath, key) {
  if (nodes.length === 0) return { type: "noop" };
  const currentIndex = focusedPath ? nodes.findIndex((n) => n.path === focusedPath) : -1;
  const current = currentIndex >= 0 ? nodes[currentIndex] : void 0;
  if (key === "Home") {
    const first = nodes[0];
    return first ? { type: "focus", path: first.path } : { type: "noop" };
  }
  if (key === "End") {
    const last = nodes[nodes.length - 1];
    return last ? { type: "focus", path: last.path } : { type: "noop" };
  }
  if (key === "ArrowDown") {
    const nextIdx = currentIndex < 0 ? 0 : Math.min(nodes.length - 1, currentIndex + 1);
    const target = nodes[nextIdx];
    return target ? { type: "focus", path: target.path } : { type: "noop" };
  }
  if (key === "ArrowUp") {
    const nextIdx = currentIndex < 0 ? nodes.length - 1 : Math.max(0, currentIndex - 1);
    const target = nodes[nextIdx];
    return target ? { type: "focus", path: target.path } : { type: "noop" };
  }
  if (!current) return { type: "noop" };
  if (key === "ArrowRight") {
    if (current.isDirectory) {
      if (!current.isExpanded) {
        return { type: "expand", path: current.path };
      }
      const next = nodes[currentIndex + 1];
      if (next && next.parentPath === current.path) {
        return { type: "focus", path: next.path };
      }
    }
    return { type: "noop" };
  }
  if (key === "ArrowLeft") {
    if (current.isDirectory && current.isExpanded) {
      return { type: "collapse", path: current.path };
    }
    if (current.parentPath) {
      return { type: "focus", path: current.parentPath };
    }
    return { type: "noop" };
  }
  if (key === "Enter") {
    return current.isDirectory ? { type: "toggle", path: current.path } : { type: "open", path: current.path };
  }
  if (key === "F2") {
    return { type: "rename", path: current.path };
  }
  if (key === "Delete") {
    return { type: "delete", path: current.path };
  }
  return { type: "noop" };
}
function remapPinnedPaths(pinned, fromPath, toPath) {
  const normFrom = normalizeTreePath(fromPath);
  const normTo = normalizeTreePath(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return pinned;
  const prefix = `${normFrom}/`;
  let changed = false;
  const seen = /* @__PURE__ */ new Set();
  const next = [];
  for (const item of pinned) {
    const normItem = normalizeTreePath(item);
    let mapped = item;
    if (normItem === normFrom) {
      mapped = normTo;
      changed = true;
    } else if (normItem.startsWith(prefix)) {
      mapped = `${normTo}/${normItem.slice(prefix.length)}`;
      changed = true;
    }
    if (!seen.has(mapped)) {
      seen.add(mapped);
      next.push(mapped);
    }
  }
  return changed ? next : pinned;
}
function removePinnedByPrefix(pinned, targetPath) {
  const normTarget = normalizeTreePath(targetPath);
  if (!normTarget) return pinned;
  const prefix = `${normTarget}/`;
  const next = pinned.filter((item) => {
    const normItem = normalizeTreePath(item);
    return normItem !== normTarget && !normItem.startsWith(prefix);
  });
  return next.length === pinned.length ? pinned : next;
}

// examples/plugins/code-explorer-ide/src/client/ExtensionsSidebar.tsx
import { useCallback as useCallback6, useEffect as useEffect10, useMemo as useMemo10, useRef as useRef8, useState as useState10 } from "react";

// examples/plugins/code-explorer-ide/src/client/CustomLspModal.tsx
import { useCallback as useCallback4, useEffect as useEffect8, useMemo as useMemo9, useRef as useRef7, useState as useState8 } from "react";
import { jsx as jsx13, jsxs as jsxs12 } from "react/jsx-runtime";
function parseList(raw) {
  return raw.split(/[\s,]+/u).map((s) => s.trim()).filter(Boolean);
}
function parseArgs(raw) {
  const result = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/u.test(ch)) {
      if (current.length > 0) {
        result.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) result.push(current);
  return result;
}
function normalizeExtensions(raw) {
  return parseList(raw).map((ext) => ext.startsWith(".") ? ext : `.${ext}`);
}
function buildInitialDraft(initial) {
  return {
    id: initial?.id ?? "custom.",
    name: initial?.name ?? "",
    description: initial?.description ?? "",
    languageId: initial?.languageId ?? "",
    extensions: (initial?.extensions ?? []).join(", "),
    filenames: (initial?.filenames ?? []).join(", "),
    command: initial?.command ?? "",
    args: (initial?.args ?? []).join(" "),
    rootMarkers: (initial?.rootMarkers ?? [".git"]).join(", "),
    requireRootMarker: initial?.requireRootMarker ?? false,
    enabled: initial?.enabled ?? true
  };
}
function CustomLspModal({
  initialServer,
  existingBuiltinLanguages,
  onSave,
  onTest,
  onClose
}) {
  const { t } = usePluginI18n();
  const isEditing = Boolean(initialServer);
  const [mode, setMode] = useState8("form");
  const [draft, setDraft] = useState8(() => buildInitialDraft(initialServer));
  const [jsonText, setJsonText] = useState8(
    () => initialServer ? JSON.stringify(initialServer, null, 2) : ""
  );
  const [presetOpen, setPresetOpen] = useState8(false);
  const [presetQuery, setPresetQuery] = useState8("");
  const [presetHighlight, setPresetHighlight] = useState8(0);
  const [saving, setSaving] = useState8(false);
  const [testing, setTesting] = useState8(false);
  const [formError, setFormError] = useState8("");
  const [testResult, setTestResult] = useState8(null);
  const presetWrapRef = useRef7(null);
  useEffect8(() => {
    const onKey = (ev) => {
      if (ev.key === "Escape") {
        if (presetOpen) {
          setPresetOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, presetOpen]);
  useEffect8(() => {
    if (!presetOpen) return;
    const onMouseDown = (ev) => {
      const target = ev.target;
      if (target && presetWrapRef.current && !presetWrapRef.current.contains(target)) {
        setPresetOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [presetOpen]);
  const [presetExtras, setPresetExtras] = useState8(() => ({
    ...initialServer?.languageIdByExtension ? { languageIdByExtension: initialServer.languageIdByExtension } : {},
    ...initialServer?.env ? { env: initialServer.env } : {},
    ...initialServer?.initializationOptions ? { initializationOptions: initialServer.initializationOptions } : {},
    ...initialServer?.settings ? { settings: initialServer.settings } : {},
    ...initialServer?.initializeTimeoutMs ? { initializeTimeoutMs: initialServer.initializeTimeoutMs } : {}
  }));
  const filteredPresets = useMemo9(() => {
    const q = presetQuery.trim().toLowerCase();
    if (!q) return CUSTOM_LSP_PRESETS;
    return CUSTOM_LSP_PRESETS.filter(
      (p) => p.label.toLowerCase().includes(q) || p.config.name.toLowerCase().includes(q) || p.config.languageId.toLowerCase().includes(q) || p.config.command.toLowerCase().includes(q) || p.config.extensions.some((ext) => ext.toLowerCase().includes(q))
    );
  }, [presetQuery]);
  const buildConfigFromForm = useCallback4(() => {
    const id = draft.id.trim();
    const name = draft.name.trim();
    const languageId = draft.languageId.trim().toLowerCase();
    const command = draft.command.trim();
    const extensions = normalizeExtensions(draft.extensions);
    const filenames = parseList(draft.filenames);
    const args = parseArgs(draft.args);
    const rootMarkers = parseList(draft.rootMarkers);
    if (!/^custom\.[a-z0-9][a-z0-9._-]{0,63}$/u.test(id)) {
      return { error: t("customLsp.errInvalidId") };
    }
    if (!name || !languageId || !command) {
      return { error: t("customLsp.errRequiredFields") };
    }
    if (extensions.length === 0 && filenames.length === 0) {
      return { error: t("customLsp.errExtensionsRequired") };
    }
    return {
      id,
      name,
      ...draft.description.trim() ? { description: draft.description.trim() } : {},
      enabled: draft.enabled,
      languageId,
      extensions,
      filenames,
      command,
      args,
      rootMarkers: rootMarkers.length > 0 ? rootMarkers : [".git"],
      requireRootMarker: draft.requireRootMarker,
      ...presetExtras
    };
  }, [draft, presetExtras, t]);
  const buildActiveConfig = useCallback4(() => {
    if (mode === "form") return buildConfigFromForm();
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== "object") {
        return { error: t("customLsp.errInvalidJson") };
      }
      return parsed;
    } catch {
      return { error: t("customLsp.errInvalidJson") };
    }
  }, [buildConfigFromForm, jsonText, mode, t]);
  const applyPreset = (preset) => {
    const nextConfig = {
      ...preset.config,
      description: preset.config.description || preset.installHint
    };
    setPresetExtras({
      ...nextConfig.languageIdByExtension ? { languageIdByExtension: { ...nextConfig.languageIdByExtension } } : {},
      ...nextConfig.env ? { env: { ...nextConfig.env } } : {},
      ...nextConfig.initializationOptions ? { initializationOptions: { ...nextConfig.initializationOptions } } : {},
      ...nextConfig.settings ? { settings: { ...nextConfig.settings } } : {},
      ...nextConfig.initializeTimeoutMs ? { initializeTimeoutMs: nextConfig.initializeTimeoutMs } : {}
    });
    setDraft(buildInitialDraft(nextConfig));
    setJsonText(JSON.stringify(nextConfig, null, 2));
    setPresetOpen(false);
    setPresetQuery("");
    setFormError("");
    setTestResult(null);
  };
  const handleModeSwitch = (nextMode) => {
    if (nextMode === mode) return;
    if (nextMode === "json") {
      const built = buildConfigFromForm();
      if (!("error" in built)) {
        setJsonText(JSON.stringify(built, null, 2));
      } else if (!jsonText.trim()) {
        setJsonText(
          JSON.stringify(
            {
              id: draft.id.trim() || "custom.example",
              name: draft.name.trim() || "Example LSP",
              enabled: true,
              languageId: draft.languageId.trim() || "example",
              extensions: normalizeExtensions(draft.extensions),
              filenames: parseList(draft.filenames),
              command: draft.command.trim() || "example-lsp",
              args: parseArgs(draft.args),
              rootMarkers: parseList(draft.rootMarkers),
              requireRootMarker: draft.requireRootMarker
            },
            null,
            2
          )
        );
      }
    } else {
      try {
        const parsed = JSON.parse(jsonText);
        if (parsed && typeof parsed === "object") {
          setDraft(buildInitialDraft(parsed));
          setPresetExtras({
            ...parsed.languageIdByExtension ? { languageIdByExtension: { ...parsed.languageIdByExtension } } : {},
            ...parsed.env ? { env: { ...parsed.env } } : {},
            ...parsed.initializationOptions ? { initializationOptions: { ...parsed.initializationOptions } } : {},
            ...parsed.settings ? { settings: { ...parsed.settings } } : {},
            ...parsed.initializeTimeoutMs ? { initializeTimeoutMs: parsed.initializeTimeoutMs } : {}
          });
        }
      } catch {
      }
    }
    setMode(nextMode);
    setFormError("");
  };
  const handlePresetKeyDown = (ev) => {
    if (!presetOpen && (ev.key === "ArrowDown" || ev.key === "Enter")) {
      ev.preventDefault();
      setPresetOpen(true);
      return;
    }
    if (!presetOpen) return;
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setPresetHighlight(
        (prev) => filteredPresets.length === 0 ? 0 : (prev + 1) % filteredPresets.length
      );
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setPresetHighlight(
        (prev) => filteredPresets.length === 0 ? 0 : (prev - 1 + filteredPresets.length) % filteredPresets.length
      );
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const target = filteredPresets[presetHighlight];
      if (target) applyPreset(target);
    }
  };
  const handleTest = async () => {
    if (!onTest || testing) return;
    const built = buildActiveConfig();
    if ("error" in built) {
      setFormError(built.error);
      return;
    }
    setFormError("");
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTest(built);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };
  const handleSubmit = async () => {
    if (saving) return;
    const built = buildActiveConfig();
    if ("error" in built) {
      setFormError(built.error);
      return;
    }
    setFormError("");
    setSaving(true);
    try {
      const err = await onSave(built);
      if (err) {
        setFormError(err);
      } else {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };
  const overlapsBuiltin = useMemo9(() => {
    const lang = draft.languageId.trim().toLowerCase();
    return Boolean(lang && existingBuiltinLanguages.has(lang));
  }, [draft.languageId, existingBuiltinLanguages]);
  return /* @__PURE__ */ jsx13(
    "div",
    {
      className: "ce-modal-backdrop",
      "data-plugin-id": PLUGIN_ID,
      role: "presentation",
      onMouseDown: (ev) => {
        if (ev.target === ev.currentTarget) onClose();
      },
      children: /* @__PURE__ */ jsxs12(
        "div",
        {
          className: "ce-modal-dialog",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": isEditing ? t("customLsp.editTitle") : t("customLsp.addTitle"),
          children: [
            /* @__PURE__ */ jsxs12("div", { className: "ce-modal-header", children: [
              /* @__PURE__ */ jsx13("h3", { className: "ce-modal-title", children: isEditing ? t("customLsp.editTitle") : t("customLsp.addTitle") }),
              /* @__PURE__ */ jsx13(
                "button",
                {
                  type: "button",
                  className: "ce-icon-btn",
                  "aria-label": t("extensions.cancel"),
                  onClick: onClose,
                  children: "\xD7"
                }
              )
            ] }),
            /* @__PURE__ */ jsxs12("div", { className: "ce-modal-toolbar", children: [
              /* @__PURE__ */ jsxs12("div", { className: "ce-ext-scope-bar", role: "tablist", "aria-label": t("customLsp.modeLabel"), children: [
                /* @__PURE__ */ jsx13(
                  "button",
                  {
                    type: "button",
                    role: "tab",
                    "aria-selected": mode === "form",
                    tabIndex: mode === "form" ? 0 : -1,
                    className: "ce-ext-scope-btn",
                    "data-active": mode === "form",
                    onClick: () => handleModeSwitch("form"),
                    children: t("customLsp.modeForm")
                  }
                ),
                /* @__PURE__ */ jsx13(
                  "button",
                  {
                    type: "button",
                    role: "tab",
                    "aria-selected": mode === "json",
                    tabIndex: mode === "json" ? 0 : -1,
                    className: "ce-ext-scope-btn",
                    "data-active": mode === "json",
                    onClick: () => handleModeSwitch("json"),
                    children: t("customLsp.modeJson")
                  }
                )
              ] }),
              !isEditing && /* @__PURE__ */ jsxs12("div", { className: "ce-preset-combobox", ref: presetWrapRef, children: [
                /* @__PURE__ */ jsx13(
                  "input",
                  {
                    type: "text",
                    role: "combobox",
                    "aria-expanded": presetOpen,
                    "aria-controls": "ce-custom-lsp-presets-listbox",
                    "aria-label": t("customLsp.presetPlaceholder"),
                    className: "ce-input ce-preset-input",
                    placeholder: t("customLsp.presetPlaceholder"),
                    value: presetQuery,
                    spellCheck: false,
                    onFocus: () => setPresetOpen(true),
                    onChange: (ev) => {
                      setPresetQuery(ev.target.value);
                      setPresetHighlight(0);
                      setPresetOpen(true);
                    },
                    onKeyDown: handlePresetKeyDown
                  }
                ),
                presetOpen && /* @__PURE__ */ jsx13(
                  "div",
                  {
                    id: "ce-custom-lsp-presets-listbox",
                    role: "listbox",
                    className: "ce-preset-listbox",
                    children: filteredPresets.length === 0 ? /* @__PURE__ */ jsx13("div", { className: "ce-preset-empty", children: t("customLsp.presetNoMatch") }) : filteredPresets.map((preset, idx) => /* @__PURE__ */ jsxs12(
                      "button",
                      {
                        type: "button",
                        role: "option",
                        "aria-selected": idx === presetHighlight,
                        className: "ce-preset-option",
                        "data-active": idx === presetHighlight,
                        onMouseEnter: () => setPresetHighlight(idx),
                        onClick: () => applyPreset(preset),
                        children: [
                          /* @__PURE__ */ jsx13("span", { className: "ce-preset-option-name", children: preset.label }),
                          /* @__PURE__ */ jsxs12("span", { className: "ce-preset-option-meta", children: [
                            preset.config.command,
                            " \xB7 ",
                            preset.config.extensions.join(" ")
                          ] })
                        ]
                      },
                      preset.presetId
                    ))
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ jsxs12("div", { className: "ce-modal-body", children: [
              mode === "form" ? /* @__PURE__ */ jsxs12("div", { className: "ce-modal-grid", children: [
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldId") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.id,
                      disabled: isEditing,
                      spellCheck: false,
                      placeholder: "custom.terraform",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, id: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldName") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.name,
                      placeholder: "Terraform Language Server",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, name: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldCommand") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.command,
                      spellCheck: false,
                      placeholder: "terraform-ls",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, command: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldArgs") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.args,
                      spellCheck: false,
                      placeholder: "serve",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, args: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldLanguageId") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.languageId,
                      spellCheck: false,
                      placeholder: "terraform",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, languageId: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldExtensions") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.extensions,
                      spellCheck: false,
                      placeholder: ".tf, .tfvars",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, extensions: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldFilenames") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.filenames,
                      spellCheck: false,
                      placeholder: "Justfile",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, filenames: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("label", { className: "ce-modal-field", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldRootMarkers") }),
                  /* @__PURE__ */ jsx13(
                    "input",
                    {
                      type: "text",
                      className: "ce-input",
                      value: draft.rootMarkers,
                      spellCheck: false,
                      placeholder: ".terraform, .git",
                      onChange: (ev) => setDraft((prev) => ({ ...prev, rootMarkers: ev.target.value }))
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs12("div", { className: "ce-modal-switch-row ce-modal-span-full", children: [
                  /* @__PURE__ */ jsx13("span", { className: "ce-modal-label", children: t("customLsp.fieldRequireRootMarker") }),
                  /* @__PURE__ */ jsx13(
                    "button",
                    {
                      type: "button",
                      role: "switch",
                      "aria-checked": draft.requireRootMarker,
                      className: "ce-ext-switch",
                      "data-checked": draft.requireRootMarker,
                      onClick: () => setDraft((prev) => ({ ...prev, requireRootMarker: !prev.requireRootMarker })),
                      children: /* @__PURE__ */ jsx13("span", { className: "ce-ext-switch-thumb" })
                    }
                  )
                ] })
              ] }) : /* @__PURE__ */ jsx13(
                "textarea",
                {
                  className: "ce-input ce-modal-json-area",
                  rows: 12,
                  spellCheck: false,
                  "aria-label": t("customLsp.modeJson"),
                  value: jsonText,
                  onChange: (ev) => setJsonText(ev.target.value)
                }
              ),
              overlapsBuiltin && /* @__PURE__ */ jsx13("div", { className: "ce-modal-notice", role: "note", children: t("customLsp.builtinCoexistHint") }),
              formError && /* @__PURE__ */ jsx13("div", { className: "ce-ext-error-note", role: "alert", children: formError }),
              testResult && /* @__PURE__ */ jsxs12(
                "div",
                {
                  className: "ce-modal-test-result",
                  "data-ok": testResult.ok,
                  role: "status",
                  children: [
                    /* @__PURE__ */ jsxs12("div", { className: "ce-modal-test-head", children: [
                      /* @__PURE__ */ jsx13("strong", { children: testResult.ok ? t("customLsp.testSuccess") : t("customLsp.testFailed") }),
                      /* @__PURE__ */ jsxs12("span", { className: "ce-tabular-nums", children: [
                        testResult.durationMs,
                        " ms"
                      ] })
                    ] }),
                    testResult.ok && testResult.capabilities && /* @__PURE__ */ jsxs12("div", { className: "ce-modal-test-caps", children: [
                      testResult.serverInfo?.name ? /* @__PURE__ */ jsx13("span", { className: "ce-ext-badge", children: testResult.serverInfo.name }) : null,
                      testResult.capabilities.hover && /* @__PURE__ */ jsx13("span", { className: "ce-ext-badge", children: "Hover" }),
                      testResult.capabilities.completion && /* @__PURE__ */ jsx13("span", { className: "ce-ext-badge", children: "Completion" }),
                      testResult.capabilities.definition && /* @__PURE__ */ jsx13("span", { className: "ce-ext-badge", children: "Definition" }),
                      testResult.capabilities.formatting && /* @__PURE__ */ jsx13("span", { className: "ce-ext-badge", children: "Formatting" })
                    ] }),
                    !testResult.ok && (testResult.error || testResult.stderr) && /* @__PURE__ */ jsxs12("pre", { className: "ce-modal-test-stderr", children: [
                      testResult.error ?? "",
                      testResult.stderr ? `
${testResult.stderr}` : ""
                    ] })
                  ]
                }
              )
            ] }),
            /* @__PURE__ */ jsxs12("div", { className: "ce-modal-footer", children: [
              onTest && /* @__PURE__ */ jsx13(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-outline",
                  disabled: testing || saving,
                  onClick: () => void handleTest(),
                  children: testing ? t("customLsp.testing") : t("customLsp.testBtn")
                }
              ),
              /* @__PURE__ */ jsxs12("div", { className: "ce-modal-footer-right", children: [
                /* @__PURE__ */ jsx13("button", { type: "button", className: "ce-btn ce-btn-outline", onClick: onClose, children: t("extensions.cancel") }),
                /* @__PURE__ */ jsx13(
                  "button",
                  {
                    type: "button",
                    className: "ce-btn ce-btn-primary",
                    disabled: saving,
                    onClick: () => void handleSubmit(),
                    children: saving ? t("customLsp.saving") : t("extensions.save")
                  }
                )
              ] })
            ] })
          ]
        }
      )
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/LspLogsModal.tsx
import { useCallback as useCallback5, useEffect as useEffect9, useState as useState9 } from "react";
import { jsx as jsx14, jsxs as jsxs13 } from "react/jsx-runtime";
function LspLogsModal({
  serverId,
  serverName,
  fetchLogs,
  onClose
}) {
  const { t } = usePluginI18n();
  const [logs, setLogs] = useState9([]);
  const [loading, setLoading] = useState9(true);
  const [copied, setCopied] = useState9(false);
  const load = useCallback5(async () => {
    setLoading(true);
    try {
      const next = await fetchLogs();
      setLogs(next);
    } finally {
      setLoading(false);
    }
  }, [fetchLogs]);
  useEffect9(() => {
    void load();
  }, [load]);
  useEffect9(() => {
    const onKey = (ev) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const handleCopy = () => {
    const text = logs.map((entry) => `[${entry.timestamp}] [${entry.source}] ${entry.message}`).join("\n");
    void copyText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return /* @__PURE__ */ jsx14(
    "div",
    {
      className: "ce-modal-backdrop",
      "data-plugin-id": PLUGIN_ID,
      role: "presentation",
      onMouseDown: (ev) => {
        if (ev.target === ev.currentTarget) onClose();
      },
      children: /* @__PURE__ */ jsxs13(
        "div",
        {
          className: "ce-modal-dialog ce-modal-dialog--logs",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": t("customLsp.logsTitle", { name: serverName }),
          children: [
            /* @__PURE__ */ jsxs13("div", { className: "ce-modal-header", children: [
              /* @__PURE__ */ jsxs13("div", { className: "ce-modal-title-group", children: [
                /* @__PURE__ */ jsx14("h3", { className: "ce-modal-title", children: t("customLsp.logsTitle", { name: serverName }) }),
                /* @__PURE__ */ jsx14("span", { className: "ce-ext-lang-tag", children: serverId })
              ] }),
              /* @__PURE__ */ jsx14(
                "button",
                {
                  type: "button",
                  className: "ce-icon-btn",
                  "aria-label": t("extensions.cancel"),
                  onClick: onClose,
                  children: "\xD7"
                }
              )
            ] }),
            /* @__PURE__ */ jsx14("div", { className: "ce-modal-body", children: loading && logs.length === 0 ? /* @__PURE__ */ jsx14("div", { className: "ce-ext-empty", children: t("customLsp.logsLoading") }) : logs.length === 0 ? /* @__PURE__ */ jsx14("div", { className: "ce-ext-empty", children: t("customLsp.logsEmpty") }) : /* @__PURE__ */ jsx14("div", { className: "ce-lsp-logs-list", role: "log", "aria-live": "polite", children: logs.map((entry, idx) => /* @__PURE__ */ jsxs13(
              "div",
              {
                className: "ce-lsp-log-row",
                "data-source": entry.source,
                "data-level": entry.level ?? "log",
                children: [
                  /* @__PURE__ */ jsx14("span", { className: "ce-lsp-log-time ce-tabular-nums", children: entry.timestamp.slice(11, 19) }),
                  /* @__PURE__ */ jsx14("span", { className: "ce-lsp-log-source", children: entry.source }),
                  /* @__PURE__ */ jsx14("span", { className: "ce-lsp-log-msg", children: entry.message })
                ]
              },
              `${entry.timestamp}-${idx}`
            )) }) }),
            /* @__PURE__ */ jsxs13("div", { className: "ce-modal-footer", children: [
              /* @__PURE__ */ jsx14(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-outline",
                  disabled: loading,
                  onClick: () => void load(),
                  children: t("extensions.refresh")
                }
              ),
              /* @__PURE__ */ jsxs13("div", { className: "ce-modal-footer-right", children: [
                /* @__PURE__ */ jsx14(
                  "button",
                  {
                    type: "button",
                    className: "ce-btn ce-btn-outline",
                    disabled: logs.length === 0,
                    onClick: handleCopy,
                    children: copied ? t("extensions.copied") : t("extensions.copy")
                  }
                ),
                /* @__PURE__ */ jsx14("button", { type: "button", className: "ce-btn ce-btn-primary", onClick: onClose, children: t("editor.dismiss") })
              ] })
            ] })
          ]
        }
      )
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/ExtensionsSidebar.tsx
import { Fragment as Fragment8, jsx as jsx15, jsxs as jsxs14 } from "react/jsx-runtime";
var FILTER_TABS = [
  { id: "all", labelKey: "extensions.filterAll" },
  { id: "recommended", labelKey: "extensions.filterRecommended" },
  { id: "lsp", labelKey: "extensions.filterLsp" },
  { id: "editor", labelKey: "extensions.filterEditor" },
  { id: "vim", labelKey: "extensions.filterVim" }
];
function isPluginMessageKey(key, dict) {
  return Object.prototype.hasOwnProperty.call(dict, key);
}
function getStatusTone(item, isLocallyInstalling = false) {
  if (item.installState === "installing" || isLocallyInstalling) return "installing";
  if (!item.effectiveEnabled) return "muted";
  if (item.manifest.kind === "formatter") {
    if (item.installState === "not-installed") return "warn";
    if (item.installState === "failed") return "err";
    return "ok";
  }
  if (item.manifest.kind !== "lsp-server") return "ok";
  if (item.installState === "failed") return "err";
  if (item.installState === "not-installed") return "muted";
  switch (item.runtimeState) {
    case "ready":
    case "idle":
      return "ok";
    case "starting":
      return "warn";
    case "unavailable":
    case "broken":
      return "err";
    default:
      return "muted";
  }
}
function getRuntimeLabelKey(item, isLocallyInstalling = false) {
  if (item.installState === "installing" || isLocallyInstalling) return "extensions.installing";
  if (!item.effectiveEnabled) return "extensions.statusDisabled";
  if (item.manifest.kind === "formatter") {
    if (item.installState === "not-installed") return "extensions.statusMissingBinary";
    if (item.installState === "failed") return "extensions.statusError";
    return "extensions.statusActive";
  }
  if (item.manifest.kind !== "lsp-server") return "extensions.statusActive";
  if (item.installState === "failed") return "extensions.statusError";
  if (item.installState === "not-installed") return "extensions.statusNotInstalled";
  switch (item.runtimeState) {
    case "ready":
      return "extensions.statusRunning";
    case "starting":
      return "extensions.statusStarting";
    case "idle":
      return "extensions.statusIdle";
    case "unavailable":
      return "extensions.statusMissingBinary";
    case "broken":
      return "extensions.statusError";
    default:
      return "extensions.statusDisabled";
  }
}
function getKindBadgeKey(kind) {
  switch (kind) {
    case "lsp-server":
      return "extensions.kindLsp";
    case "snippet-pack":
      return "extensions.kindSnippets";
    case "formatter":
      return "extensions.kindFormatter";
    case "schema-catalog":
      return "extensions.kindSchema";
    case "vim-extension":
      return "extensions.kindVim";
    default:
      return "extensions.kindFeature";
  }
}
function filterExtensionItems(items, query, tab, resolveText) {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (tab === "recommended" && !item.recommended) return false;
    if (tab === "lsp" && item.manifest.kind !== "lsp-server") return false;
    if (tab === "vim" && item.manifest.kind !== "vim-extension") return false;
    if (tab === "editor" && (item.manifest.kind === "lsp-server" || item.manifest.kind === "vim-extension")) return false;
    if (!normalizedQuery) return true;
    const name = resolveText(item.manifest.nameKey).toLowerCase();
    const desc = resolveText(item.manifest.descriptionKey).toLowerCase();
    const id = item.manifest.id.toLowerCase();
    const langs = item.manifest.languages.join(" ").toLowerCase();
    return name.includes(normalizedQuery) || desc.includes(normalizedQuery) || id.includes(normalizedQuery) || langs.includes(normalizedQuery);
  });
}
function resolveSettingValue(item, field) {
  const raw = item.effectiveSettings[field.key];
  return raw !== void 0 ? raw : field.defaultValue;
}
function ExtensionsSidebar({ projectId, sdk }) {
  const { locale, t } = usePluginI18n();
  const dict = PLUGIN_I18N_DICTIONARIES[locale];
  const extApi = sdk.workbench?.editorExtensions;
  const [snapshot, setSnapshot] = useState10(null);
  const [loading, setLoading] = useState10(true);
  const [error, setError] = useState10("");
  const [query, setQuery] = useState10("");
  const [filterTab, setFilterTab] = useState10("all");
  const [vimModeEnabled, setVimModeEnabled] = useState10(
    () => sdk.workbench?.getShortcutPreferences?.().editorKeymapMode === "vim"
  );
  useEffect10(() => {
    setVimModeEnabled(sdk.workbench?.getShortcutPreferences?.().editorKeymapMode === "vim");
    return sdk.workbench?.onDidChangeShortcutPreferences?.((next) => {
      setVimModeEnabled(next.editorKeymapMode === "vim");
    });
  }, [sdk]);
  const [scope, setScope] = useState10("global");
  const [busyIds, setBusyIds] = useState10(() => /* @__PURE__ */ new Set());
  const [confirmUninstallId, setConfirmUninstallId] = useState10(null);
  const [confirmDeleteCustomId, setConfirmDeleteCustomId] = useState10(null);
  const [customModalOpen, setCustomModalOpen] = useState10(false);
  const [editingCustomServer, setEditingCustomServer] = useState10(null);
  const [logsTarget, setLogsTarget] = useState10(null);
  const [expandedSettingsId, setExpandedSettingsId] = useState10(null);
  const [draftInputs, setDraftInputs] = useState10({});
  const [copiedHintId, setCopiedHintId] = useState10(null);
  const copyHintTimerRef = useRef8(null);
  const [installingSince, setInstallingSince] = useState10({});
  const [nowMs, setNowMs] = useState10(() => Date.now());
  useEffect10(() => {
    return () => {
      if (copyHintTimerRef.current) clearTimeout(copyHintTimerRef.current);
    };
  }, []);
  const resolveManifestText = useCallback6(
    (key) => isPluginMessageKey(key, dict) ? t(key) : key,
    [dict, t]
  );
  const handleCopyInstallHint = useCallback6((id, cmd) => {
    void copyText(cmd).then(() => {
      setCopiedHintId(id);
      if (copyHintTimerRef.current) clearTimeout(copyHintTimerRef.current);
      copyHintTimerRef.current = setTimeout(() => {
        copyHintTimerRef.current = null;
        setCopiedHintId((prev) => prev === id ? null : prev);
      }, 1600);
    }).catch(() => void 0);
  }, []);
  const tRef = useRef8(t);
  tRef.current = t;
  useEffect10(() => {
    if (!projectId && scope === "project") {
      setScope("global");
    }
  }, [projectId, scope]);
  useEffect10(() => {
    setSnapshot(null);
    setError("");
    setConfirmUninstallId(null);
    setExpandedSettingsId(null);
    setDraftInputs({});
  }, [projectId]);
  useEffect10(() => {
    setDraftInputs({});
  }, [scope]);
  const loadSnapshot = useCallback6(async () => {
    if (!extApi) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const res = await extApi.list({ projectId: projectId ?? null });
    if (res.ok) {
      setSnapshot(res.data);
    } else {
      setError(res.message ?? tRef.current("extensions.loadError"));
    }
    setLoading(false);
  }, [extApi, projectId]);
  useEffect10(() => {
    let alive = true;
    if (!extApi) {
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      const res = await extApi.list({ projectId: projectId ?? null });
      if (!alive) return;
      if (res.ok) {
        setSnapshot(res.data);
        setError("");
      } else {
        setError(res.message ?? tRef.current("extensions.loadError"));
      }
      setLoading(false);
    })();
    const unsubscribe = extApi.onDidChange(
      () => {
        if (!alive) return;
        void extApi.list({ projectId: projectId ?? null }).then((next) => {
          if (alive && next.ok) {
            setSnapshot(next.data);
          }
        });
      },
      { projectId: projectId ?? null }
    );
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [extApi, projectId]);
  const withBusy = useCallback6(async (extensionId, action) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      next.add(extensionId);
      return next;
    });
    try {
      await action();
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(extensionId);
        return next;
      });
    }
  }, []);
  const applyUpdatedItem = useCallback6((updated) => {
    setSnapshot(
      (prev) => prev ? {
        ...prev,
        items: prev.items.map((it) => it.manifest.id === updated.manifest.id ? updated : it)
      } : prev
    );
  }, []);
  const handleSetEnabled = useCallback6(
    (extensionId, targetScope, enabled) => {
      if (!extApi) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.setEnabled({
          extensionId,
          scope: targetScope,
          enabled,
          projectId: projectId ?? null
        });
        if (res.ok) {
          applyUpdatedItem(res.data);
        } else {
          sdk.ui.toast({
            message: res.message ?? t("extensions.actionFailed"),
            tone: "error",
            durationMs: 2600
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy]
  );
  const handleUpdateSetting = useCallback6(
    (extensionId, key, value) => {
      if (!extApi) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.updateSettings({
          extensionId,
          scope,
          projectId: projectId ?? null,
          patch: { [key]: value }
        });
        if (res.ok) {
          applyUpdatedItem(res.data);
          const draftKey = `${extensionId}:${key}`;
          setDraftInputs((prev) => {
            if (!(draftKey in prev)) return prev;
            const next = { ...prev };
            delete next[draftKey];
            return next;
          });
        } else {
          sdk.ui.toast({
            message: res.message ?? t("extensions.actionFailed"),
            tone: "error",
            durationMs: 2600
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, scope, sdk.ui, t, withBusy]
  );
  const handleInstall = useCallback6(
    (extensionId) => {
      if (!extApi) return;
      const startedAt = Date.now();
      setNowMs(startedAt);
      setInstallingSince((prev) => ({ ...prev, [extensionId]: startedAt }));
      void withBusy(extensionId, async () => {
        try {
          const res = await extApi.install({ extensionId, projectId });
          if (res.ok) {
            applyUpdatedItem(res.data);
            sdk.ui.toast({
              message: t("extensions.installedToast", {
                name: resolveManifestText(res.data.manifest.nameKey)
              }),
              tone: "success",
              durationMs: 2200
            });
          } else {
            sdk.ui.toast({
              message: res.message ?? t("extensions.actionFailed"),
              tone: "error",
              durationMs: 2600
            });
          }
        } finally {
          setInstallingSince((prev) => {
            if (!(extensionId in prev)) return prev;
            const next = { ...prev };
            delete next[extensionId];
            return next;
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, resolveManifestText, sdk.ui, t, withBusy]
  );
  const handleUninstall = useCallback6(
    (extensionId) => {
      if (!extApi) return;
      setConfirmUninstallId(null);
      void withBusy(extensionId, async () => {
        const res = await extApi.uninstall({ extensionId, projectId });
        if (res.ok) {
          applyUpdatedItem(res.data);
        } else {
          sdk.ui.toast({
            message: res.message ?? t("extensions.actionFailed"),
            tone: "error",
            durationMs: 2600
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy]
  );
  const handleRestart = useCallback6(
    (extensionId) => {
      if (!extApi || !projectId) return;
      void withBusy(extensionId, async () => {
        const res = await extApi.restart({ extensionId, projectId });
        if (res.ok) {
          applyUpdatedItem(res.data);
          sdk.ui.toast({
            message: t("extensions.restarted"),
            tone: "info",
            durationMs: 2e3
          });
        } else {
          sdk.ui.toast({
            message: res.message ?? t("extensions.actionFailed"),
            tone: "error",
            durationMs: 2600
          });
        }
      });
    },
    [applyUpdatedItem, extApi, projectId, sdk.ui, t, withBusy]
  );
  const items = snapshot?.items ?? [];
  const serverInstallingIds = useMemo10(() => {
    const ids = /* @__PURE__ */ new Set();
    for (const item of items) {
      if (item.installState === "installing") ids.add(item.manifest.id);
    }
    return ids;
  }, [items]);
  useEffect10(() => {
    setInstallingSince((prev) => {
      let changed = false;
      const next = { ...prev };
      const ts = Date.now();
      for (const id of serverInstallingIds) {
        if (!(id in next)) {
          next[id] = ts;
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (!serverInstallingIds.has(id) && !busyIds.has(id)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [busyIds, serverInstallingIds]);
  const activeInstallingIds = useMemo10(() => {
    const ids = new Set(Object.keys(installingSince));
    for (const id of serverInstallingIds) {
      ids.add(id);
    }
    return ids;
  }, [installingSince, serverInstallingIds]);
  useEffect10(() => {
    if (activeInstallingIds.size === 0) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1e3);
    return () => clearInterval(timer);
  }, [activeInstallingIds]);
  const enabledCount = useMemo10(() => items.filter((item) => item.effectiveEnabled).length, [items]);
  const filteredItems = useMemo10(
    () => filterExtensionItems(items, query, filterTab, resolveManifestText),
    [filterTab, items, query, resolveManifestText]
  );
  const handleTabKeyDown = (event, idx) => {
    let nextIdx = idx;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % FILTER_TABS.length;
    else if (event.key === "ArrowLeft")
      nextIdx = (idx - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = FILTER_TABS.length - 1;
    else return;
    event.preventDefault();
    const target = FILTER_TABS[nextIdx];
    if (target) setFilterTab(target.id);
  };
  if (!extApi) {
    return /* @__PURE__ */ jsx15("div", { className: "ce-ext-sidebar", "data-plugin-id": PLUGIN_ID, children: /* @__PURE__ */ jsx15("div", { className: "ce-ext-empty", children: t("extensions.unavailable") }) });
  }
  return /* @__PURE__ */ jsxs14("div", { className: "ce-ext-sidebar", "data-plugin-id": PLUGIN_ID, children: [
    /* @__PURE__ */ jsxs14("div", { className: "ce-ext-header", children: [
      /* @__PURE__ */ jsxs14("div", { className: "ce-ext-title-row", children: [
        /* @__PURE__ */ jsx15("span", { className: "ce-ext-title", children: t("extensions.title") }),
        /* @__PURE__ */ jsx15("span", { className: "ce-ext-count", children: t("extensions.enabledCount", { enabled: enabledCount, total: items.length }) })
      ] }),
      /* @__PURE__ */ jsxs14("div", { className: "ce-ext-header-actions", children: [
        extApi.upsertCustomLsp && /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline ce-ext-add-btn",
            title: t("extensions.addCustomLsp"),
            onClick: () => {
              setEditingCustomServer(null);
              setCustomModalOpen(true);
            },
            children: "+ LSP"
          }
        ),
        /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "ce-icon-btn",
            title: t("extensions.refresh"),
            "aria-label": t("extensions.refresh"),
            onClick: () => void loadSnapshot(),
            children: "\u21BB"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs14("div", { className: "ce-ext-controls", children: [
      /* @__PURE__ */ jsxs14("div", { className: "ce-ext-scope-bar", role: "radiogroup", "aria-label": t("extensions.scopeLabel"), children: [
        /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": scope === "global",
            className: "ce-ext-scope-btn",
            "data-active": scope === "global",
            onClick: () => setScope("global"),
            children: t("extensions.scopeGlobal")
          }
        ),
        /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": scope === "project",
            className: "ce-ext-scope-btn",
            "data-active": scope === "project",
            disabled: !projectId,
            onClick: () => setScope("project"),
            children: t("extensions.scopeProject")
          }
        )
      ] }),
      /* @__PURE__ */ jsxs14("div", { className: "ce-ext-search-wrap", children: [
        /* @__PURE__ */ jsx15(
          "input",
          {
            type: "text",
            className: "ce-input ce-ext-search-input",
            value: query,
            onChange: (e) => setQuery(e.target.value),
            placeholder: t("extensions.searchPlaceholder"),
            "aria-label": t("extensions.searchAria")
          }
        ),
        query && /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "ce-icon-btn ce-icon-btn--sm ce-ext-search-clear",
            title: t("extensions.clearFilter"),
            "aria-label": t("extensions.clearFilter"),
            onClick: () => setQuery(""),
            children: "\xD7"
          }
        )
      ] }),
      /* @__PURE__ */ jsx15("div", { className: "ce-ext-tabs", role: "tablist", "aria-label": t("extensions.filterAria"), children: FILTER_TABS.map((tab, idx) => {
        const active = filterTab === tab.id;
        return /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": active,
            tabIndex: active ? 0 : -1,
            className: "ce-ext-tab",
            "data-active": active,
            onClick: () => setFilterTab(tab.id),
            onKeyDown: (ev) => handleTabKeyDown(ev, idx),
            children: t(tab.labelKey)
          },
          tab.id
        );
      }) })
    ] }),
    /* @__PURE__ */ jsxs14("div", { className: "ce-ext-list", children: [
      filterTab === "vim" && !vimModeEnabled && /* @__PURE__ */ jsxs14("div", { className: "ce-vim-banner", role: "status", children: [
        /* @__PURE__ */ jsx15("span", { children: t("extensions.vimInactiveNotice") }),
        sdk.workbench?.setEditorKeymapMode && /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline ce-vim-banner-btn",
            onClick: () => void sdk.workbench.setEditorKeymapMode?.("vim"),
            children: t("extensions.vimEnableAction")
          }
        )
      ] }),
      loading && items.length === 0 ? /* @__PURE__ */ jsx15("div", { className: "ce-ext-empty", children: t("extensions.loading") }) : error && items.length === 0 ? /* @__PURE__ */ jsxs14("div", { className: "ce-ext-empty", children: [
        /* @__PURE__ */ jsx15("div", { children: error }),
        /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: () => void loadSnapshot(),
            children: t("extensions.retry")
          }
        )
      ] }) : filteredItems.length === 0 ? /* @__PURE__ */ jsxs14("div", { className: "ce-ext-empty", children: [
        /* @__PURE__ */ jsx15("div", { children: t("extensions.emptyFilter") }),
        (query || filterTab !== "all") && /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "ce-btn ce-btn-outline",
            onClick: () => {
              setQuery("");
              setFilterTab("all");
            },
            children: t("extensions.clearFilter")
          }
        )
      ] }) : filteredItems.map((item) => {
        const id = item.manifest.id;
        const name = resolveManifestText(item.manifest.nameKey);
        const description = resolveManifestText(item.manifest.descriptionKey);
        const busy = busyIds.has(id);
        const isInstalling = item.installState === "installing" || id in installingSince;
        const elapsedSec = isInstalling ? Math.max(0, Math.floor((nowMs - (installingSince[id] ?? nowMs)) / 1e3)) : 0;
        const tone = getStatusTone(item, isInstalling);
        const statusLabel = t(getRuntimeLabelKey(item, isInstalling));
        const isLsp = item.manifest.kind === "lsp-server";
        const schema = item.manifest.settingsSchema ?? [];
        const hasSettings = schema.length > 0;
        const settingsExpanded = expandedSettingsId === id;
        return /* @__PURE__ */ jsxs14(
          "div",
          {
            className: "ce-ext-card",
            "data-enabled": item.effectiveEnabled,
            "data-installing": isInstalling || void 0,
            children: [
              /* @__PURE__ */ jsxs14("div", { className: "ce-ext-card-top", children: [
                /* @__PURE__ */ jsxs14("div", { className: "ce-ext-card-heading", children: [
                  /* @__PURE__ */ jsx15("span", { className: "ce-ext-card-name", title: name, children: name }),
                  /* @__PURE__ */ jsxs14("div", { className: "ce-ext-badges", children: [
                    /* @__PURE__ */ jsx15("span", { className: "ce-ext-badge", children: t(getKindBadgeKey(item.manifest.kind)) }),
                    item.manifest.custom && /* @__PURE__ */ jsx15("span", { className: "ce-ext-badge ce-ext-badge--custom", children: t("extensions.customBadge") }),
                    item.recommended && /* @__PURE__ */ jsx15("span", { className: "ce-ext-badge ce-ext-badge--rec", children: t("extensions.recommendedBadge") }),
                    scope === "global" && item.projectOverride !== null && /* @__PURE__ */ jsx15("span", { className: "ce-ext-badge ce-ext-badge--override", children: t("extensions.projectOverrideBadge") })
                  ] })
                ] }),
                scope === "global" && /* @__PURE__ */ jsx15(
                  "button",
                  {
                    type: "button",
                    role: "switch",
                    "aria-checked": item.globalEnabled,
                    "aria-label": name,
                    disabled: busy,
                    className: "ce-ext-switch",
                    "data-checked": item.globalEnabled,
                    onClick: () => handleSetEnabled(id, "global", !item.globalEnabled),
                    children: /* @__PURE__ */ jsx15("span", { className: "ce-ext-switch-thumb" })
                  }
                )
              ] }),
              /* @__PURE__ */ jsx15("div", { className: "ce-ext-card-desc", children: description }),
              /* @__PURE__ */ jsxs14("div", { className: "ce-ext-card-footer", children: [
                /* @__PURE__ */ jsxs14("div", { className: "ce-ext-footer-meta", children: [
                  /* @__PURE__ */ jsxs14("div", { className: "ce-ext-status", "data-tone": tone, children: [
                    /* @__PURE__ */ jsx15("span", { className: "ce-ext-status-dot" }),
                    /* @__PURE__ */ jsx15("span", { className: "ce-ext-status-text", children: statusLabel }),
                    item.resolvedVersion && /* @__PURE__ */ jsxs14("span", { className: "ce-ext-version", children: [
                      "v",
                      item.resolvedVersion
                    ] })
                  ] }),
                  item.resolvedSource && item.resolvedSource !== "builtin" && /* @__PURE__ */ jsx15("span", { className: "ce-ext-lang-tag", children: item.resolvedSource === "workspace" ? t("extensions.sourceWorkspace") : item.resolvedSource === "managed" ? t("extensions.sourceManaged") : t("extensions.sourceSystemPath") })
                ] }),
                /* @__PURE__ */ jsxs14("div", { className: "ce-ext-footer-actions", children: [
                  item.manifest.installable && (item.installState === "not-installed" || item.installState === "failed" || isInstalling) && /* @__PURE__ */ jsxs14(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      "data-installing": isInstalling || void 0,
                      disabled: busy || isInstalling,
                      onClick: () => handleInstall(id),
                      children: [
                        isInstalling && /* @__PURE__ */ jsx15("span", { className: "ce-ext-spinner", "aria-hidden": "true" }),
                        /* @__PURE__ */ jsx15("span", { children: isInstalling ? t("extensions.installing") : t("extensions.install") })
                      ]
                    }
                  ),
                  item.manifest.installable && item.installState === "installed" && item.resolvedSource === "managed" && (confirmUninstallId === id ? /* @__PURE__ */ jsxs14(Fragment8, { children: [
                    /* @__PURE__ */ jsx15(
                      "button",
                      {
                        type: "button",
                        className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                        disabled: busy,
                        onClick: () => handleUninstall(id),
                        children: t("extensions.confirmUninstall")
                      }
                    ),
                    /* @__PURE__ */ jsx15(
                      "button",
                      {
                        type: "button",
                        className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                        disabled: busy,
                        onClick: () => setConfirmUninstallId(null),
                        children: t("extensions.cancel")
                      }
                    )
                  ] }) : /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      disabled: busy,
                      onClick: () => setConfirmUninstallId(id),
                      children: t("extensions.uninstall")
                    }
                  )),
                  hasSettings && /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      "aria-expanded": settingsExpanded,
                      onClick: () => setExpandedSettingsId(settingsExpanded ? null : id),
                      children: t("extensions.settings")
                    }
                  ),
                  item.manifest.custom && extApi.upsertCustomLsp && /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      disabled: busy,
                      onClick: () => {
                        const spec = item.manifest.launchSpec;
                        setEditingCustomServer({
                          id: item.manifest.id,
                          name: item.manifest.nameKey,
                          description: item.manifest.descriptionKey,
                          enabled: item.globalEnabled,
                          languageId: item.manifest.languages[0] ?? "plaintext",
                          extensions: [...spec?.extensions ?? []],
                          filenames: [...spec?.filenames ?? []],
                          command: spec?.binary ?? "",
                          args: [...spec?.args ?? []],
                          rootMarkers: [...spec?.rootMarkers ?? [".git"]],
                          requireRootMarker: spec?.requireRootMarker ?? false,
                          ...spec?.languageIdByExtension ? { languageIdByExtension: { ...spec.languageIdByExtension } } : {},
                          ...spec?.env ? { env: { ...spec.env } } : {},
                          ...spec?.initializeTimeoutMs ? { initializeTimeoutMs: spec.initializeTimeoutMs } : {},
                          ...spec?.initializationOptions ? { initializationOptions: { ...spec.initializationOptions } } : {},
                          ...spec?.defaultSettings ? { settings: { ...spec.defaultSettings } } : {}
                        });
                        setCustomModalOpen(true);
                      },
                      children: t("extensions.edit")
                    }
                  ),
                  item.manifest.custom && extApi.deleteCustomLsp && (confirmDeleteCustomId === id ? /* @__PURE__ */ jsxs14(Fragment8, { children: [
                    /* @__PURE__ */ jsx15(
                      "button",
                      {
                        type: "button",
                        className: "ce-btn ce-btn-danger ce-ext-restart-btn",
                        disabled: busy,
                        onClick: () => {
                          setConfirmDeleteCustomId(null);
                          void extApi.deleteCustomLsp?.({ id }).then(() => void loadSnapshot());
                        },
                        children: t("extensions.confirmDelete")
                      }
                    ),
                    /* @__PURE__ */ jsx15(
                      "button",
                      {
                        type: "button",
                        className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                        disabled: busy,
                        onClick: () => setConfirmDeleteCustomId(null),
                        children: t("extensions.cancel")
                      }
                    )
                  ] }) : /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      disabled: busy,
                      onClick: () => setConfirmDeleteCustomId(id),
                      children: t("extensions.delete")
                    }
                  )),
                  isLsp && projectId && item.effectiveEnabled && extApi.getLspLogs && /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      disabled: busy || isInstalling,
                      onClick: () => setLogsTarget({
                        id: item.manifest.lspServerId ?? id,
                        name
                      }),
                      children: t("extensions.logs")
                    }
                  ),
                  isLsp && projectId && item.effectiveEnabled && /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                      disabled: busy || isInstalling,
                      onClick: () => handleRestart(id),
                      children: t("extensions.restart")
                    }
                  )
                ] })
              ] }),
              isInstalling && /* @__PURE__ */ jsxs14(
                "div",
                {
                  className: "ce-ext-progress",
                  role: "progressbar",
                  "aria-busy": "true",
                  "aria-label": t("extensions.installingProgress"),
                  children: [
                    /* @__PURE__ */ jsxs14("div", { className: "ce-ext-progress-meta", children: [
                      /* @__PURE__ */ jsx15("span", { children: t("extensions.installingProgress") }),
                      /* @__PURE__ */ jsxs14("span", { className: "ce-ext-progress-elapsed", children: [
                        elapsedSec,
                        "s"
                      ] })
                    ] }),
                    /* @__PURE__ */ jsx15("div", { className: "ce-ext-progress-track", children: /* @__PURE__ */ jsx15("div", { className: "ce-ext-progress-bar" }) })
                  ]
                }
              ),
              !item.manifest.installable && item.effectiveEnabled && (item.installState === "not-installed" || isLsp && item.runtimeState === "unavailable") && (() => {
                const installCmd = resolvePlatformInstallHint(item.manifest.installHints);
                if (!installCmd) return null;
                const isCopied = copiedHintId === id;
                return /* @__PURE__ */ jsxs14("div", { className: "ce-ext-install-hint", children: [
                  /* @__PURE__ */ jsx15("code", { className: "ce-ext-install-cmd", title: installCmd, children: installCmd }),
                  /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-copy-btn",
                      "data-copied": isCopied || void 0,
                      title: t("extensions.copyInstallCmd"),
                      onClick: () => handleCopyInstallHint(id, installCmd),
                      children: isCopied ? t("extensions.copied") : t("extensions.copy")
                    }
                  ),
                  /* @__PURE__ */ jsx15(
                    "button",
                    {
                      type: "button",
                      className: "ce-btn ce-btn-outline ce-ext-copy-btn",
                      disabled: busy,
                      title: t("extensions.redetectTitle"),
                      onClick: () => {
                        if (isLsp && projectId) {
                          void handleRestart(id);
                        } else {
                          void loadSnapshot();
                        }
                      },
                      children: t("extensions.redetect")
                    }
                  )
                ] });
              })(),
              scope === "project" && projectId && /* @__PURE__ */ jsx15(
                "div",
                {
                  className: "ce-ext-override-bar",
                  role: "radiogroup",
                  "aria-label": t("extensions.overrideAria", { name }),
                  children: [
                    { value: null, labelKey: "extensions.overrideInherit" },
                    { value: true, labelKey: "extensions.overrideOn" },
                    { value: false, labelKey: "extensions.overrideOff" }
                  ].map((opt) => {
                    const active = item.projectOverride === opt.value;
                    return /* @__PURE__ */ jsx15(
                      "button",
                      {
                        type: "button",
                        role: "radio",
                        "aria-checked": active,
                        disabled: busy,
                        className: "ce-ext-override-btn",
                        "data-active": active,
                        onClick: () => handleSetEnabled(id, "project", opt.value),
                        children: t(opt.labelKey)
                      },
                      String(opt.value)
                    );
                  })
                }
              ),
              hasSettings && settingsExpanded && /* @__PURE__ */ jsx15("div", { className: "ce-ext-settings", children: schema.map((field) => {
                const fieldLabel = resolveManifestText(field.labelKey);
                const fieldDesc = field.descriptionKey ? resolveManifestText(field.descriptionKey) : "";
                const currentValue = resolveSettingValue(item, field);
                const draftKey = `${id}:${field.key}`;
                if (field.type === "boolean") {
                  const checked = Boolean(currentValue);
                  return /* @__PURE__ */ jsxs14("div", { className: "ce-ext-setting-field", children: [
                    /* @__PURE__ */ jsxs14("div", { className: "ce-ext-setting-row", children: [
                      /* @__PURE__ */ jsx15("span", { className: "ce-ext-setting-label", children: fieldLabel }),
                      /* @__PURE__ */ jsx15(
                        "button",
                        {
                          type: "button",
                          role: "switch",
                          "aria-checked": checked,
                          "aria-label": fieldLabel,
                          disabled: busy,
                          className: "ce-ext-switch",
                          "data-checked": checked,
                          onClick: () => handleUpdateSetting(id, field.key, !checked),
                          children: /* @__PURE__ */ jsx15("span", { className: "ce-ext-switch-thumb" })
                        }
                      )
                    ] }),
                    fieldDesc && /* @__PURE__ */ jsx15("div", { className: "ce-ext-setting-desc", children: fieldDesc })
                  ] }, field.key);
                }
                if (field.type === "enum" && field.enumValues && field.enumValues.length > 0) {
                  const activeEnum = String(currentValue ?? "");
                  return /* @__PURE__ */ jsxs14("div", { className: "ce-ext-setting-field", children: [
                    /* @__PURE__ */ jsx15("span", { className: "ce-ext-setting-label", children: fieldLabel }),
                    fieldDesc && /* @__PURE__ */ jsx15("div", { className: "ce-ext-setting-desc", children: fieldDesc }),
                    /* @__PURE__ */ jsx15(
                      "div",
                      {
                        className: "ce-ext-enum-group",
                        role: "radiogroup",
                        "aria-label": fieldLabel,
                        children: field.enumValues.map((option) => {
                          const active = activeEnum === option;
                          return /* @__PURE__ */ jsx15(
                            "button",
                            {
                              type: "button",
                              role: "radio",
                              "aria-checked": active,
                              disabled: busy,
                              className: "ce-ext-enum-btn",
                              "data-active": active,
                              onClick: () => handleUpdateSetting(id, field.key, option),
                              children: option
                            },
                            option
                          );
                        })
                      }
                    )
                  ] }, field.key);
                }
                const currentText = String(currentValue ?? "");
                const draftText = draftInputs[draftKey] !== void 0 ? draftInputs[draftKey] : currentText;
                return /* @__PURE__ */ jsxs14("div", { className: "ce-ext-setting-field", children: [
                  /* @__PURE__ */ jsx15("span", { className: "ce-ext-setting-label", children: fieldLabel }),
                  fieldDesc && /* @__PURE__ */ jsx15("div", { className: "ce-ext-setting-desc", children: fieldDesc }),
                  /* @__PURE__ */ jsxs14("div", { className: "ce-ext-setting-input-row", children: [
                    /* @__PURE__ */ jsx15(
                      "input",
                      {
                        type: field.type === "number" ? "number" : "text",
                        className: "ce-input ce-ext-setting-input",
                        "aria-label": fieldLabel,
                        value: draftText,
                        min: field.min,
                        max: field.max,
                        onChange: (ev) => setDraftInputs((prev) => ({
                          ...prev,
                          [draftKey]: ev.target.value
                        }))
                      }
                    ),
                    /* @__PURE__ */ jsx15(
                      "button",
                      {
                        type: "button",
                        className: "ce-btn ce-btn-outline ce-ext-restart-btn",
                        disabled: busy || draftText === currentText,
                        onClick: () => {
                          const nextVal = field.type === "number" ? Number(draftText) : draftText.trim();
                          handleUpdateSetting(id, field.key, nextVal);
                        },
                        children: t("extensions.save")
                      }
                    )
                  ] })
                ] }, field.key);
              }) }),
              item.lastError && /* @__PURE__ */ jsx15("div", { className: "ce-ext-error-note", title: item.lastError, children: item.lastError })
            ]
          },
          id
        );
      })
    ] }),
    customModalOpen && extApi.upsertCustomLsp && /* @__PURE__ */ jsx15(
      CustomLspModal,
      {
        initialServer: editingCustomServer,
        existingBuiltinLanguages: new Set(
          items.filter((it) => it.manifest.kind === "lsp-server" && !it.manifest.custom).flatMap((it) => it.manifest.languages.map((l) => l.toLowerCase()))
        ),
        projectId,
        onSave: async (server) => {
          const res = await extApi.upsertCustomLsp?.(server);
          if (!res || !res.ok) {
            return res?.message ?? t("extensions.actionFailed");
          }
          await loadSnapshot();
          return null;
        },
        onTest: extApi.testCustomLsp ? async (server) => {
          const res = await extApi.testCustomLsp?.({ server, projectId });
          return res && res.ok ? res.data : null;
        } : void 0,
        onClose: () => {
          setCustomModalOpen(false);
          setEditingCustomServer(null);
        }
      }
    ),
    logsTarget && extApi.getLspLogs && /* @__PURE__ */ jsx15(
      LspLogsModal,
      {
        serverId: logsTarget.id,
        serverName: logsTarget.name,
        fetchLogs: async () => {
          const res = await extApi.getLspLogs?.({ serverId: logsTarget.id, projectId });
          return res && res.ok ? res.data : [];
        },
        onClose: () => setLogsTarget(null)
      }
    )
  ] });
}

// examples/plugins/code-explorer-ide/src/client/FileTreeSidebar.tsx
import { useCallback as useCallback9, useEffect as useEffect13, useLayoutEffect as useLayoutEffect2, useMemo as useMemo13, useRef as useRef11, useState as useState13 } from "react";

// examples/plugins/code-explorer-ide/src/client/OutlinePanel.tsx
import {
  useCallback as useCallback7,
  useEffect as useEffect11,
  useMemo as useMemo11,
  useRef as useRef9,
  useState as useState11
} from "react";

// examples/plugins/code-explorer-ide/src/client/outline-utils.ts
var MAX_OUTLINE_SYMBOLS = 250;
function normalizeLang(filePath, language) {
  const lang = (language || "").trim().toLowerCase();
  if (lang) return lang;
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  if (ext === "ts" || ext === "mts" || ext === "cts") return "typescript";
  if (ext === "tsx") return "tsx";
  if (ext === "js" || ext === "mjs" || ext === "cjs") return "javascript";
  if (ext === "jsx") return "jsx";
  if (ext === "py") return "python";
  if (ext === "go") return "go";
  if (ext === "rs") return "rust";
  if (ext === "md" || ext === "mdx") return "markdown";
  if (ext === "css" || ext === "scss") return "css";
  if (ext === "json") return "json";
  return "plaintext";
}
var TS_CONTROL_KEYWORDS = /* @__PURE__ */ new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "new",
  "super",
  "constructor"
]);
function extractDocumentSymbols(content, filePath, language) {
  if (!content) return [];
  const lang = normalizeLang(filePath, language);
  const lines = content.split(/\r?\n/u);
  const symbols = [];
  const push = (name, kind, lineIndex, rawLine, depth = 0) => {
    if (!name || symbols.length >= MAX_OUTLINE_SYMBOLS) return;
    const colIdx = rawLine.indexOf(name);
    symbols.push({
      name,
      kind,
      line: lineIndex + 1,
      column: colIdx >= 0 ? colIdx + 1 : 1,
      depth
    });
  };
  if (lang === "markdown") {
    let inFence = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      if (/^\s*```/u.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = /^(#{1,4})\s+(.+?)\s*#*$/u.exec(line);
      if (m) {
        const level = (m[1]?.length ?? 1) - 1;
        push((m[2] ?? "").trim(), "heading", i, line, level);
      }
    }
    return symbols;
  }
  if (lang === "json") {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const m = /^(\s{0,2})"([^"\\]{1,80})"\s*:/u.exec(line);
      if (m) {
        push(m[2] ?? "", "property", i, line, 0);
      }
    }
    return symbols;
  }
  if (lang === "python") {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const cls = /^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (cls) {
        push(cls[2] ?? "", "class", i, line, Math.min(2, Math.floor((cls[1]?.length ?? 0) / 4)));
        continue;
      }
      const fn = /^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line);
      if (fn) {
        const indent = fn[1]?.length ?? 0;
        push(
          fn[2] ?? "",
          indent > 0 ? "method" : "function",
          i,
          line,
          Math.min(2, Math.floor(indent / 4))
        );
      }
    }
    return symbols;
  }
  if (lang === "go") {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const method = /^func\s+\([^)]+\)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line);
      if (method) {
        push(method[1] ?? "", "method", i, line, 0);
        continue;
      }
      const fn = /^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[[^\]]*\])?\s*\(/u.exec(line);
      if (fn) {
        push(fn[1] ?? "", "function", i, line, 0);
        continue;
      }
      const iface = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+interface\b/u.exec(line);
      if (iface) {
        push(iface[1] ?? "", "interface", i, line, 0);
        continue;
      }
      const st = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\b/u.exec(line);
      if (st) {
        push(st[1] ?? "", "class", i, line, 0);
        continue;
      }
      const tp = /^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+/u.exec(line);
      if (tp) {
        push(tp[1] ?? "", "type", i, line, 0);
      }
    }
    return symbols;
  }
  if (lang === "rust") {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const indent = line.length - line.trimStart().length;
      const depth = indent >= 2 ? 1 : 0;
      const fn = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(
        line
      );
      if (fn) {
        push(fn[1] ?? "", depth > 0 ? "method" : "function", i, line, depth);
        continue;
      }
      const st = /^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (st) {
        push(st[1] ?? "", "class", i, line, depth);
        continue;
      }
      const tr = /^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (tr) {
        push(tr[1] ?? "", "interface", i, line, depth);
        continue;
      }
      const en = /^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)/u.exec(line);
      if (en) {
        push(en[1] ?? "", "enum", i, line, depth);
      }
    }
    return symbols;
  }
  if (lang === "css" || lang === "scss") {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("//")) {
        continue;
      }
      const atRule = /^(@(?:media|keyframes|layer)\s+[^{]+)\{/u.exec(trimmed);
      if (atRule) {
        push((atRule[1] ?? "").trim().slice(0, 60), "type", i, line, 0);
        continue;
      }
      const sel = /^([.#a-zA-Z\[][^{@:;]{1,70})\{\s*$/u.exec(line);
      if (sel) {
        push((sel[1] ?? "").trim(), "property", i, line, 0);
      }
    }
    return symbols;
  }
  if (lang === "typescript" || lang === "tsx" || lang === "javascript" || lang === "jsx") {
    let inBlockComment = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (inBlockComment) {
        if (trimmed.includes("*/")) inBlockComment = false;
        continue;
      }
      if (trimmed.startsWith("/*")) {
        if (!trimmed.includes("*/")) inBlockComment = true;
        continue;
      }
      if (!trimmed || trimmed.startsWith("//")) continue;
      const fnDecl = /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(
        trimmed
      );
      if (fnDecl) {
        push(fnDecl[1] ?? "", "function", i, line, 0);
        continue;
      }
      const clsDecl = /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(
        trimmed
      );
      if (clsDecl) {
        push(clsDecl[1] ?? "", "class", i, line, 0);
        continue;
      }
      const ifaceDecl = /^(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(trimmed);
      if (ifaceDecl) {
        push(ifaceDecl[1] ?? "", "interface", i, line, 0);
        continue;
      }
      const typeDecl = /^(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*=/u.exec(
        trimmed
      );
      if (typeDecl) {
        push(typeDecl[1] ?? "", "type", i, line, 0);
        continue;
      }
      const enumDecl = /^(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/u.exec(
        trimmed
      );
      if (enumDecl) {
        push(enumDecl[1] ?? "", "enum", i, line, 0);
        continue;
      }
      const arrowConst = /^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=>/u.exec(
        trimmed
      );
      if (arrowConst) {
        push(arrowConst[1] ?? "", "function", i, line, 0);
        continue;
      }
      const exportedConst = /^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/u.exec(trimmed);
      if (exportedConst) {
        push(exportedConst[1] ?? "", "const", i, line, 0);
        continue;
      }
      const methodDecl = /^(\s{2,4})(?:(?:public|private|protected|static|readonly|override|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^{=]+)?\{/u.exec(
        line
      );
      if (methodDecl) {
        const name = methodDecl[2] ?? "";
        if (name && !TS_CONTROL_KEYWORDS.has(name)) {
          push(name, "method", i, line, 1);
        }
      }
    }
  }
  return symbols;
}
function mapLspSymbolKind(kind) {
  switch (kind) {
    case 12:
      return "function";
    case 6:
    // Method
    case 9:
      return "method";
    case 5:
    // Class
    case 23:
      return "class";
    case 11:
      return "interface";
    case 26:
      return "type";
    case 10:
      return "enum";
    case 7:
    // Property
    case 8:
    // Field
    case 22:
      return "property";
    default:
      return "const";
  }
}
function mapLspDocumentSymbolsToOutline(symbols) {
  const out = [];
  for (const sym of symbols) {
    const name = sym.name.trim();
    if (!name) continue;
    out.push({
      name,
      kind: mapLspSymbolKind(sym.kind),
      line: Math.max(1, sym.line),
      column: Math.max(1, sym.column),
      depth: Math.max(0, Math.min(4, sym.depth ?? 0))
    });
  }
  return out;
}
var STRUCTURAL_KINDS = /* @__PURE__ */ new Set([
  "function",
  "method",
  "class",
  "interface",
  "type",
  "enum",
  "heading"
]);
function isStructuralSymbolKind(kind) {
  return STRUCTURAL_KINDS.has(kind);
}
function buildOutlineTree(symbols) {
  const roots = [];
  const stack = [];
  for (let i = 0; i < symbols.length; i += 1) {
    const sym = symbols[i];
    const depth = Math.max(0, sym.depth);
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) {
      stack.pop();
    }
    const parent = stack.length > 0 ? stack[stack.length - 1].node : null;
    const siblingIndex = parent ? parent.children.length : roots.length;
    const prefix = parent ? `${parent.id}/` : "";
    const node = {
      id: `${prefix}${sym.kind}:${sym.name}:${sym.line}:${siblingIndex}`,
      symbol: sym,
      children: []
    };
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push({ depth, node });
  }
  return roots;
}
function collectExpandableOutlineIds(tree) {
  const ids = [];
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.children.length > 0) {
        ids.push(node.id);
        walk(node.children);
      }
    }
  };
  walk(tree);
  return ids;
}
function sortOutlineSiblings(nodes, sortMode) {
  if (sortMode === "position" || nodes.length <= 1) return nodes;
  return [...nodes].sort((a, b) => {
    const cmp = a.symbol.name.localeCompare(b.symbol.name, void 0, { sensitivity: "base" });
    if (cmp !== 0) return cmp;
    return a.symbol.line - b.symbol.line;
  });
}
function filterOutlineTree(nodes, queryLower, structureOnly) {
  const out = [];
  for (const node of nodes) {
    const filteredChildren = filterOutlineTree(node.children, queryLower, structureOnly);
    const structural = isStructuralSymbolKind(node.symbol.kind);
    if (structureOnly && !structural && filteredChildren.length === 0) {
      continue;
    }
    const selfMatches = !queryLower || node.symbol.name.toLowerCase().includes(queryLower);
    if (!selfMatches && filteredChildren.length === 0) {
      continue;
    }
    out.push({
      id: node.id,
      symbol: node.symbol,
      children: filteredChildren
    });
  }
  return out;
}
function flattenVisibleOutlineRows(tree, options) {
  const queryLower = options.filter.trim().toLowerCase();
  const pruned = filterOutlineTree(tree, queryLower, options.structureOnly);
  const rows = [];
  const visit = (nodes, depth) => {
    const ordered = sortOutlineSiblings(nodes, options.sortMode);
    for (const node of ordered) {
      const hasChildren = node.children.length > 0;
      const isExpanded = hasChildren && (queryLower.length > 0 || !options.collapsedIds.has(node.id));
      rows.push({
        id: node.id,
        symbol: node.symbol,
        depth,
        hasChildren,
        isExpanded,
        isStructural: isStructuralSymbolKind(node.symbol.kind),
        isUnknown: /^<unknown>$/i.test(node.symbol.name.trim())
      });
      if (isExpanded) {
        visit(node.children, depth + 1);
      }
    }
  };
  visit(pruned, 0);
  return rows;
}

// examples/plugins/code-explorer-ide/src/client/OutlinePanel.tsx
import { Fragment as Fragment9, jsx as jsx16, jsxs as jsxs15 } from "react/jsx-runtime";
var OUTLINE_HEIGHT_STORAGE_KEY = "ce.outline.height";
var OUTLINE_SORT_STORAGE_KEY = "ce.outline.sortMode";
var OUTLINE_STRUCTURE_ONLY_STORAGE_KEY = "ce.outline.structureOnly";
var DEFAULT_OUTLINE_HEIGHT = 240;
var MIN_OUTLINE_HEIGHT = 80;
var FALLBACK_MAX_OUTLINE_HEIGHT = 520;
var KEYBOARD_RESIZE_STEP = 24;
var INDENT_STEP_PX = 16;
var BASE_PADDING_PX = 8;
function clampOutlineHeight(value, maxHeight) {
  const safeMax = Math.max(MIN_OUTLINE_HEIGHT, Math.round(maxHeight));
  return Math.max(MIN_OUTLINE_HEIGHT, Math.min(safeMax, Math.round(value)));
}
function readStoredOutlineHeight() {
  if (typeof window === "undefined") return DEFAULT_OUTLINE_HEIGHT;
  try {
    const raw = window.localStorage.getItem(OUTLINE_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_OUTLINE_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_OUTLINE_HEIGHT;
    return clampOutlineHeight(parsed, FALLBACK_MAX_OUTLINE_HEIGHT);
  } catch {
    return DEFAULT_OUTLINE_HEIGHT;
  }
}
function writeStoredOutlineHeight(height) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OUTLINE_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
  }
}
function readStoredSortMode() {
  if (typeof window === "undefined") return "position";
  try {
    return window.localStorage.getItem(OUTLINE_SORT_STORAGE_KEY) === "name" ? "name" : "position";
  } catch {
    return "position";
  }
}
function readStoredStructureOnly() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
var KIND_BADGE = {
  function: { label: "fn", cls: "ce-outline-kind--fn" },
  method: { label: "m", cls: "ce-outline-kind--method" },
  class: { label: "C", cls: "ce-outline-kind--cls" },
  interface: { label: "I", cls: "ce-outline-kind--iface" },
  type: { label: "T", cls: "ce-outline-kind--iface" },
  enum: { label: "E", cls: "ce-outline-kind--cls" },
  const: { label: "v", cls: "ce-outline-kind--var" },
  heading: { label: "#", cls: "ce-outline-kind--heading" },
  property: { label: "p", cls: "ce-outline-kind--prop" }
};
function OutlinePanel({
  activePath,
  activeContent,
  activeLanguage,
  sdk,
  projectId,
  focusRequestSeq = 0,
  onSelectSymbol
}) {
  const { t } = usePluginI18n();
  const [expanded, setExpanded] = useState11(false);
  const [filter, setFilter] = useState11("");
  const [sortMode, setSortMode] = useState11(() => readStoredSortMode());
  const [structureOnly, setStructureOnly] = useState11(() => readStoredStructureOnly());
  const [collapsedIds, setCollapsedIds] = useState11(() => /* @__PURE__ */ new Set());
  const [activeIndex, setActiveIndex] = useState11(0);
  const filterInputRef = useRef9(null);
  const listRef = useRef9(null);
  const lastFocusSeqRef = useRef9(0);
  const [lspSymbols, setLspSymbols] = useState11(null);
  const [bodyHeight, setBodyHeight] = useState11(() => readStoredOutlineHeight());
  const [resizing, setResizing] = useState11(false);
  const reqGenRef = useRef9(0);
  const sectionRef = useRef9(null);
  const bodyHeightRef = useRef9(bodyHeight);
  const resizeCleanupRef = useRef9(null);
  bodyHeightRef.current = bodyHeight;
  useEffect11(() => {
    return () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);
  const computeMaxHeight = useCallback7(() => {
    const parentHeight = sectionRef.current?.parentElement?.clientHeight ?? 0;
    if (parentHeight > 180) {
      return Math.max(MIN_OUTLINE_HEIGHT, Math.floor(parentHeight * 0.72) - 32);
    }
    return FALLBACK_MAX_OUTLINE_HEIGHT;
  }, []);
  useEffect11(() => {
    setFilter("");
    setLspSymbols(null);
    setCollapsedIds(/* @__PURE__ */ new Set());
  }, [activePath, projectId]);
  useEffect11(() => {
    const getDocumentSymbols = sdk?.workbench?.diagnostics?.getDocumentSymbols;
    if (!expanded || !activePath || !projectId || !getDocumentSymbols) {
      setLspSymbols(null);
      return;
    }
    const gen = ++reqGenRef.current;
    let alive = true;
    const timer = setTimeout(() => {
      void getDocumentSymbols({ path: activePath, projectId }).then((res) => {
        if (!alive || reqGenRef.current !== gen) return;
        if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
          setLspSymbols(mapLspDocumentSymbolsToOutline(res.data));
        } else {
          setLspSymbols(null);
        }
      }).catch(() => {
        if (alive && reqGenRef.current === gen) {
          setLspSymbols(null);
        }
      });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [activeContent, activePath, expanded, projectId, sdk]);
  const handleToggleSortMode = useCallback7(() => {
    setSortMode((prev) => {
      const next = prev === "position" ? "name" : "position";
      try {
        window.localStorage.setItem(OUTLINE_SORT_STORAGE_KEY, next);
      } catch {
      }
      return next;
    });
  }, []);
  const handleToggleStructureOnly = useCallback7(() => {
    setStructureOnly((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(OUTLINE_STRUCTURE_ONLY_STORAGE_KEY, next ? "1" : "0");
      } catch {
      }
      return next;
    });
  }, []);
  const handleResizePointerDown = useCallback7(
    (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const startY = event.clientY;
      const startHeight = bodyHeightRef.current;
      const maxHeight = computeMaxHeight();
      setResizing(true);
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
      let latestHeight = startHeight;
      const onPointerMove = (moveEvent) => {
        const deltaY = startY - moveEvent.clientY;
        latestHeight = clampOutlineHeight(startHeight + deltaY, maxHeight);
        setBodyHeight(latestHeight);
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finishResize);
        window.removeEventListener("pointercancel", finishResize);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        if (resizeCleanupRef.current === cleanup) {
          resizeCleanupRef.current = null;
        }
      };
      const finishResize = () => {
        cleanup();
        setResizing(false);
        writeStoredOutlineHeight(latestHeight);
      };
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finishResize);
      window.addEventListener("pointercancel", finishResize);
    },
    [computeMaxHeight]
  );
  const handleResizeDoubleClick = useCallback7(() => {
    const next = clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT, computeMaxHeight());
    setBodyHeight(next);
    writeStoredOutlineHeight(next);
  }, [computeMaxHeight]);
  const handleResizeKeyDown = useCallback7(
    (event) => {
      const maxHeight = computeMaxHeight();
      let next = null;
      if (event.key === "ArrowUp") {
        next = clampOutlineHeight(bodyHeightRef.current + KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === "ArrowDown") {
        next = clampOutlineHeight(bodyHeightRef.current - KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === "Home") {
        next = MIN_OUTLINE_HEIGHT;
      } else if (event.key === "End") {
        next = maxHeight;
      } else if (event.key === "Enter" || event.key === " ") {
        next = clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT, maxHeight);
      }
      if (next !== null) {
        event.preventDefault();
        setBodyHeight(next);
        writeStoredOutlineHeight(next);
      }
    },
    [computeMaxHeight]
  );
  const fallbackSymbols = useMemo11(() => {
    if (!activePath || !activeContent) return [];
    return extractDocumentSymbols(activeContent, activePath, activeLanguage);
  }, [activeContent, activeLanguage, activePath]);
  const allSymbols = lspSymbols && lspSymbols.length > 0 ? lspSymbols : fallbackSymbols;
  const outlineTree = useMemo11(() => buildOutlineTree(allSymbols), [allSymbols]);
  const expandableIds = useMemo11(() => collectExpandableOutlineIds(outlineTree), [outlineTree]);
  const allCollapsed = useMemo11(
    () => expandableIds.length > 0 && expandableIds.every((id) => collapsedIds.has(id)),
    [collapsedIds, expandableIds]
  );
  const visibleRows = useMemo11(
    () => flattenVisibleOutlineRows(outlineTree, {
      filter,
      sortMode,
      structureOnly,
      collapsedIds
    }),
    [collapsedIds, filter, outlineTree, sortMode, structureOnly]
  );
  const handleToggleCollapseAll = useCallback7(() => {
    if (expandableIds.length === 0) return;
    setCollapsedIds((prev) => {
      const isCurrentlyAllCollapsed = expandableIds.every((id) => prev.has(id));
      return isCurrentlyAllCollapsed ? /* @__PURE__ */ new Set() : new Set(expandableIds);
    });
  }, [expandableIds]);
  const toggleNodeCollapsed = useCallback7((nodeId) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }, []);
  const handleChevronClick = useCallback7(
    (event, nodeId) => {
      event.preventDefault();
      event.stopPropagation();
      toggleNodeCollapsed(nodeId);
    },
    [toggleNodeCollapsed]
  );
  const safeActiveIndex = visibleRows.length > 0 ? Math.min(Math.max(activeIndex, 0), visibleRows.length - 1) : -1;
  useEffect11(() => {
    setActiveIndex(0);
  }, [filter, activePath, structureOnly, sortMode]);
  useEffect11(() => {
    if (focusRequestSeq <= lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = focusRequestSeq;
    setExpanded(true);
    setActiveIndex(0);
    const rafId = requestAnimationFrame(() => {
      filterInputRef.current?.focus();
      filterInputRef.current?.select();
    });
    return () => cancelAnimationFrame(rafId);
  }, [focusRequestSeq]);
  useEffect11(() => {
    if (!expanded || safeActiveIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector('[data-active="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [expanded, safeActiveIndex]);
  const handleOutlineKeyDown = useCallback7(
    (event) => {
      const activeRow = safeActiveIndex >= 0 ? visibleRows[safeActiveIndex] : void 0;
      if (event.target !== filterInputRef.current && activeRow && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        if (event.key === "ArrowLeft" && activeRow.hasChildren && activeRow.isExpanded) {
          event.preventDefault();
          toggleNodeCollapsed(activeRow.id);
          return;
        }
        if (event.key === "ArrowRight" && activeRow.hasChildren && !activeRow.isExpanded) {
          event.preventDefault();
          toggleNodeCollapsed(activeRow.id);
          return;
        }
      }
      const nav = resolveListNavigationKey(event.key, safeActiveIndex, visibleRows.length);
      if (nav.action === "move") {
        event.preventDefault();
        setActiveIndex(nav.nextIndex);
      } else if (nav.action === "select") {
        const target = visibleRows[nav.nextIndex];
        if (target) {
          event.preventDefault();
          onSelectSymbol(target.symbol);
        }
      } else if (nav.action === "escape") {
        event.preventDefault();
        if (filter.trim().length > 0) {
          setFilter("");
        } else {
          focusMonacoEditorInput();
        }
      }
    },
    [filter, onSelectSymbol, safeActiveIndex, toggleNodeCollapsed, visibleRows]
  );
  const hasAnyChildren = expandableIds.length > 0;
  return /* @__PURE__ */ jsxs15(
    "section",
    {
      ref: sectionRef,
      className: "ce-outline-section",
      "data-expanded": expanded ? "true" : "false",
      "data-resizing": resizing ? "true" : "false",
      children: [
        expanded && /* @__PURE__ */ jsx16(
          "div",
          {
            className: "ce-outline-resizer",
            role: "separator",
            "aria-orientation": "horizontal",
            "aria-label": t("outline.resizeAria"),
            "aria-valuemin": MIN_OUTLINE_HEIGHT,
            "aria-valuemax": FALLBACK_MAX_OUTLINE_HEIGHT,
            "aria-valuenow": bodyHeight,
            title: t("outline.resizeTitle"),
            tabIndex: 0,
            "data-resizing": resizing ? "true" : "false",
            onPointerDown: handleResizePointerDown,
            onDoubleClick: handleResizeDoubleClick,
            onKeyDown: handleResizeKeyDown
          }
        ),
        /* @__PURE__ */ jsxs15("div", { className: "ce-outline-header-row", children: [
          /* @__PURE__ */ jsxs15(
            "button",
            {
              type: "button",
              className: "ce-outline-header-toggle",
              "aria-expanded": expanded,
              onClick: () => setExpanded((prev) => !prev),
              children: [
                expanded ? /* @__PURE__ */ jsx16(ChevronDown, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(ChevronRight, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx16(ListTree, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx16("span", { children: t("outline.title") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs15("div", { className: "ce-outline-header-actions", children: [
            allSymbols.length > 0 && /* @__PURE__ */ jsx16("span", { className: "ce-outline-count", children: t("outline.count", { count: allSymbols.length }) }),
            expanded && allSymbols.length > 0 && /* @__PURE__ */ jsxs15(Fragment9, { children: [
              /* @__PURE__ */ jsx16(
                "button",
                {
                  type: "button",
                  className: "ce-outline-action-btn",
                  "data-active": sortMode === "name" ? "true" : void 0,
                  title: sortMode === "name" ? t("outline.sortByPosition") : t("outline.sortByName"),
                  "aria-label": sortMode === "name" ? t("outline.sortByPosition") : t("outline.sortByName"),
                  "aria-pressed": sortMode === "name",
                  onClick: handleToggleSortMode,
                  children: sortMode === "name" ? /* @__PURE__ */ jsx16(ArrowDownAZ, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(ArrowDown01, { size: 12, "aria-hidden": "true" })
                }
              ),
              /* @__PURE__ */ jsx16(
                "button",
                {
                  type: "button",
                  className: "ce-outline-action-btn",
                  "data-active": structureOnly ? "true" : void 0,
                  title: structureOnly ? t("outline.showAllSymbols") : t("outline.structureOnly"),
                  "aria-label": structureOnly ? t("outline.showAllSymbols") : t("outline.structureOnly"),
                  "aria-pressed": structureOnly,
                  onClick: handleToggleStructureOnly,
                  children: /* @__PURE__ */ jsx16(Funnel, { size: 11.5, "aria-hidden": "true" })
                }
              ),
              hasAnyChildren && /* @__PURE__ */ jsx16(
                "button",
                {
                  type: "button",
                  className: "ce-outline-action-btn",
                  title: allCollapsed ? t("outline.expandAll") : t("outline.collapseAll"),
                  "aria-label": allCollapsed ? t("outline.expandAll") : t("outline.collapseAll"),
                  onClick: handleToggleCollapseAll,
                  children: allCollapsed ? /* @__PURE__ */ jsx16(ChevronsUpDown, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(ChevronsDownUp, { size: 12, "aria-hidden": "true" })
                }
              )
            ] })
          ] })
        ] }),
        expanded && /* @__PURE__ */ jsx16("div", { className: "ce-outline-body", style: { height: `${bodyHeight}px` }, children: !activePath ? /* @__PURE__ */ jsx16("div", { className: "ce-outline-empty", children: t("outline.noActiveFile") }) : /* @__PURE__ */ jsxs15(Fragment9, { children: [
          (allSymbols.length > 0 || filter.trim().length > 0) && /* @__PURE__ */ jsx16("div", { className: "ce-outline-filter-wrap", children: /* @__PURE__ */ jsxs15("div", { className: "ce-outline-filter-shell", children: [
            /* @__PURE__ */ jsx16(Search, { size: 12, className: "ce-outline-filter-icon", "aria-hidden": "true" }),
            /* @__PURE__ */ jsx16(
              "input",
              {
                ref: filterInputRef,
                type: "text",
                className: "ce-outline-filter",
                value: filter,
                onChange: (e) => setFilter(e.target.value),
                onKeyDown: handleOutlineKeyDown,
                placeholder: t("outline.filterPlaceholder"),
                "aria-label": t("outline.filterAria"),
                "aria-activedescendant": safeActiveIndex >= 0 ? `ce-outline-opt-${safeActiveIndex}` : void 0,
                spellCheck: false
              }
            ),
            filter.length > 0 && /* @__PURE__ */ jsx16(
              "button",
              {
                type: "button",
                className: "ce-outline-filter-clear",
                title: t("outline.clearFilter"),
                "aria-label": t("outline.clearFilter"),
                onClick: () => {
                  setFilter("");
                  filterInputRef.current?.focus();
                },
                children: /* @__PURE__ */ jsx16(X, { size: 11, "aria-hidden": "true" })
              }
            ),
            /* @__PURE__ */ jsx16(
              "button",
              {
                type: "button",
                role: "switch",
                "aria-checked": structureOnly,
                className: "ce-outline-structure-switch",
                "data-checked": structureOnly ? "true" : "false",
                title: structureOnly ? t("outline.showAllSymbols") : t("outline.structureOnly"),
                "aria-label": structureOnly ? t("outline.showAllSymbols") : t("outline.structureOnly"),
                onClick: handleToggleStructureOnly,
                children: /* @__PURE__ */ jsx16("span", { className: "ce-outline-structure-thumb", "aria-hidden": "true" })
              }
            )
          ] }) }),
          visibleRows.length === 0 ? /* @__PURE__ */ jsx16("div", { className: "ce-outline-empty", children: t("outline.empty") }) : /* @__PURE__ */ jsx16(
            "div",
            {
              ref: listRef,
              className: "ce-outline-list",
              role: "listbox",
              "aria-label": t("outline.title"),
              onKeyDown: handleOutlineKeyDown,
              children: visibleRows.map((row, idx) => {
                const { symbol: sym } = row;
                const badge = KIND_BADGE[sym.kind];
                const isActive = idx === safeActiveIndex;
                const paddingLeft = BASE_PADDING_PX + row.depth * INDENT_STEP_PX;
                return /* @__PURE__ */ jsxs15(
                  "button",
                  {
                    id: `ce-outline-opt-${idx}`,
                    type: "button",
                    role: "option",
                    "aria-selected": isActive,
                    "data-active": isActive ? "true" : void 0,
                    "data-depth": row.depth,
                    "data-structural": row.isStructural ? "true" : "false",
                    "data-unknown": row.isUnknown ? "true" : void 0,
                    className: "ce-outline-item",
                    style: { paddingLeft: `${paddingLeft}px` },
                    onMouseEnter: () => setActiveIndex(idx),
                    onClick: () => {
                      setActiveIndex(idx);
                      onSelectSymbol(sym);
                    },
                    title: t("outline.symbolTitle", { name: sym.name, line: sym.line }),
                    children: [
                      row.depth > 0 && Array.from({ length: row.depth }, (_, level) => /* @__PURE__ */ jsx16(
                        "span",
                        {
                          className: "ce-outline-guide",
                          style: { left: `${BASE_PADDING_PX + level * INDENT_STEP_PX + 6}px` },
                          "aria-hidden": "true"
                        },
                        level
                      )),
                      row.hasChildren ? /* @__PURE__ */ jsx16(
                        "span",
                        {
                          role: "button",
                          tabIndex: -1,
                          className: "ce-outline-chevron",
                          "aria-label": t("outline.toggleNode", { name: sym.name }),
                          onClick: (e) => handleChevronClick(e, row.id),
                          children: row.isExpanded ? /* @__PURE__ */ jsx16(ChevronDown, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(ChevronRight, { size: 11, "aria-hidden": "true" })
                        }
                      ) : hasAnyChildren && /* @__PURE__ */ jsx16("span", { className: "ce-outline-chevron-spacer", "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx16("span", { className: `ce-outline-kind ${badge.cls}`, "aria-hidden": "true", children: badge.label }),
                      /* @__PURE__ */ jsx16("span", { className: "ce-outline-name", children: sym.name }),
                      /* @__PURE__ */ jsx16("span", { className: "ce-outline-line", children: sym.line })
                    ]
                  },
                  row.id
                );
              })
            }
          )
        ] }) })
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/TimelinePanel.tsx
import {
  useCallback as useCallback8,
  useEffect as useEffect12,
  useMemo as useMemo12,
  useRef as useRef10,
  useState as useState12
} from "react";
import { createPortal as createPortal2 } from "react-dom";

// examples/plugins/code-explorer-ide/src/client/timeline-utils.ts
var utf8Decoder = new TextDecoder("utf-8");
function unescapeGitQuotedPath(raw) {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) {
    return trimmed;
  }
  const inner = trimmed.slice(1, -1);
  let out = "";
  const pendingBytes = [];
  const flushBytes = () => {
    if (pendingBytes.length === 0) return;
    out += utf8Decoder.decode(new Uint8Array(pendingBytes));
    pendingBytes.length = 0;
  };
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch !== "\\" || i + 1 >= inner.length) {
      flushBytes();
      out += ch;
      continue;
    }
    const next = inner[i + 1];
    if (next && next >= "0" && next <= "7") {
      const oct = inner.slice(i + 1, i + 4);
      if (/^[0-7]{3}$/u.test(oct)) {
        pendingBytes.push(Number.parseInt(oct, 8));
        i += 3;
        continue;
      }
    }
    flushBytes();
    switch (next) {
      case "\\":
        out += "\\";
        break;
      case '"':
        out += '"';
        break;
      case "t":
        out += "	";
        break;
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "b":
        out += "\b";
        break;
      case "f":
        out += "\f";
        break;
      case "v":
        out += "\v";
        break;
      case "a":
        out += "\x07";
        break;
      default:
        out += next ?? "";
        break;
    }
    i += 1;
  }
  flushBytes();
  return out;
}
function stripDiffPrefix(rawPath, prefix) {
  const decoded = unescapeGitQuotedPath(rawPath);
  return decoded.startsWith(prefix) ? decoded.slice(prefix.length) : decoded;
}
function resolveTimelineScope(preferred, activePath) {
  if (preferred === "workspace") return "workspace";
  const trimmed = typeof activePath === "string" ? activePath.trim() : "";
  if (!trimmed || trimmed.startsWith("@external/")) return "workspace";
  return "file";
}
function formatRelativeTimelineTime(isoDate, nowMs = Date.now(), locale = "en") {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1e3));
  const isZh = locale.toLowerCase().startsWith("zh");
  if (diffSec < 60) {
    return isZh ? "\u521A\u521A" : "now";
  }
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    return isZh ? `${mins} \u5206\u949F\u524D` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    if (isZh) return `${hours} \u5C0F\u65F6\u524D`;
    return hours === 1 ? "1 hr" : `${hours} hrs`;
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    if (isZh) return `${days} \u5929\u524D`;
    return days === 1 ? "1 day" : `${days} days`;
  }
  const months = Math.floor(days / 30);
  if (months < 12) {
    if (isZh) return `${months} \u4E2A\u6708\u524D`;
    return months === 1 ? "1 mo" : `${months} mos`;
  }
  const years = Math.floor(days / 365);
  if (isZh) return `${years} \u5E74\u524D`;
  return years === 1 ? "1 yr" : `${years} yrs`;
}
function extractDiffSectionPath(sectionLines) {
  let deletedFallback = null;
  for (const line of sectionLines) {
    if (line.startsWith("rename to ")) {
      return unescapeGitQuotedPath(line.slice("rename to ".length));
    }
    if (line.startsWith("+++ ")) {
      const target = line.slice(4).split("	")[0]?.trim() ?? "";
      if (target && target !== "/dev/null") {
        return stripDiffPrefix(target, "b/");
      }
    }
    if (line.startsWith("--- ")) {
      const source = line.slice(4).split("	")[0]?.trim() ?? "";
      if (source && source !== "/dev/null") {
        deletedFallback = stripDiffPrefix(source, "a/");
      }
    }
    if (line.startsWith("Binary files ")) {
      const binMatch = /^Binary files .+ and ("(?:\\.|[^"\\])*"|\S.+) differ$/u.exec(line);
      if (binMatch?.[1] && binMatch[1] !== "/dev/null") {
        return stripDiffPrefix(binMatch[1], "b/");
      }
    }
  }
  if (deletedFallback) return deletedFallback;
  const header = sectionLines[0] ?? "";
  const quotedHeaderMatch = /^diff --git (?:"(?:\\.|[^"\\])*"|\S+) ("(?:\\.|[^"\\])*")$/u.exec(
    header
  );
  if (quotedHeaderMatch?.[1]) {
    return stripDiffPrefix(quotedHeaderMatch[1], "b/");
  }
  const gitMatch = /^diff --git a\/(.+?) b\/(.+)$/u.exec(header);
  if (gitMatch?.[2]) {
    return stripDiffPrefix(gitMatch[2], "b/");
  }
  return "unknown";
}
function splitUnifiedDiffByFile(rawDiff) {
  const text = typeof rawDiff === "string" ? rawDiff.replace(/\r\n/gu, "\n") : "";
  if (!text.trim()) return [];
  const lines = text.split("\n");
  const rawSections = [];
  let current = [];
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      if (current.length > 0) {
        rawSections.push(current);
      }
      current = [line];
    } else if (current.length > 0 || line.startsWith("--- ")) {
      current.push(line);
    }
  }
  if (current.length > 0) {
    rawSections.push(current);
  }
  return rawSections.map((sectionLines) => {
    let additions = 0;
    let deletions = 0;
    let inHunk = false;
    let binary = false;
    for (const line of sectionLines) {
      if (/^(?:Binary files |GIT binary patch)/u.test(line)) {
        binary = true;
      }
      if (line.startsWith("@@")) {
        inHunk = true;
        continue;
      }
      if (!inHunk) continue;
      if (line.startsWith("+")) {
        additions += 1;
      } else if (line.startsWith("-")) {
        deletions += 1;
      } else if (!line.startsWith(" ") && !line.startsWith("\\") && line !== "") {
        inHunk = false;
      }
    }
    return {
      path: extractDiffSectionPath(sectionLines),
      diff: sectionLines.join("\n"),
      additions,
      deletions,
      binary
    };
  });
}

// examples/plugins/code-explorer-ide/src/client/TimelinePanel.tsx
import { Fragment as Fragment10, jsx as jsx17, jsxs as jsxs16 } from "react/jsx-runtime";
var TIMELINE_HEIGHT_STORAGE_KEY = "ce.timeline.height";
var TIMELINE_SCOPE_STORAGE_KEY = "ce.timeline.scope";
var DEFAULT_TIMELINE_HEIGHT = 220;
var MIN_TIMELINE_HEIGHT = 80;
var FALLBACK_MAX_TIMELINE_HEIGHT = 480;
var KEYBOARD_RESIZE_STEP2 = 24;
var PAGE_SIZE = 30;
function clampTimelineHeight(value, maxHeight) {
  const safeMax = Math.max(MIN_TIMELINE_HEIGHT, Math.round(maxHeight));
  return Math.max(MIN_TIMELINE_HEIGHT, Math.min(safeMax, Math.round(value)));
}
function readStoredTimelineHeight() {
  if (typeof window === "undefined") return DEFAULT_TIMELINE_HEIGHT;
  try {
    const raw = window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_TIMELINE_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_TIMELINE_HEIGHT;
    return clampTimelineHeight(parsed, FALLBACK_MAX_TIMELINE_HEIGHT);
  } catch {
    return DEFAULT_TIMELINE_HEIGHT;
  }
}
function writeStoredTimelineHeight(height) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
  }
}
function readStoredTimelineScope() {
  if (typeof window === "undefined") return "file";
  try {
    return window.localStorage.getItem(TIMELINE_SCOPE_STORAGE_KEY) === "workspace" ? "workspace" : "file";
  } catch {
    return "file";
  }
}
function TimelinePanel({ activePath, sdk, projectId, onOpenFile }) {
  const { locale, t } = usePluginI18n();
  const [expanded, setExpanded] = useState12(false);
  const [preferredScope, setPreferredScope] = useState12(
    () => readStoredTimelineScope()
  );
  const [commits, setCommits] = useState12([]);
  const [loading, setLoading] = useState12(false);
  const [loadingMore, setLoadingMore] = useState12(false);
  const [hasMore, setHasMore] = useState12(false);
  const [error, setError] = useState12(null);
  const [activeIndex, setActiveIndex] = useState12(0);
  const [bodyHeight, setBodyHeight] = useState12(() => readStoredTimelineHeight());
  const [resizing, setResizing] = useState12(false);
  const [diffModal, setDiffModal] = useState12(null);
  const [expandedDiffFiles, setExpandedDiffFiles] = useState12(() => /* @__PURE__ */ new Set());
  const sectionRef = useRef10(null);
  const listRef = useRef10(null);
  const bodyHeightRef = useRef10(bodyHeight);
  bodyHeightRef.current = bodyHeight;
  const resizeCleanupRef = useRef10(null);
  const reqGenRef = useRef10(0);
  const diffReqGenRef = useRef10(0);
  const effectiveScope = resolveTimelineScope(preferredScope, activePath);
  const queryPath = effectiveScope === "file" && activePath ? activePath : void 0;
  const canUseFileScope = Boolean(activePath && !activePath.startsWith("@external/"));
  const closeDiffModal = useCallback8(() => {
    diffReqGenRef.current += 1;
    setDiffModal(null);
    setExpandedDiffFiles(/* @__PURE__ */ new Set());
  }, []);
  useEffect12(() => {
    return () => {
      reqGenRef.current += 1;
      diffReqGenRef.current += 1;
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);
  useEffect12(() => {
    reqGenRef.current += 1;
    setCommits([]);
    setHasMore(false);
    setError(null);
    setActiveIndex(0);
    setLoading(false);
    setLoadingMore(false);
  }, [projectId, queryPath]);
  useEffect12(() => {
    diffReqGenRef.current += 1;
    setDiffModal(null);
    setExpandedDiffFiles(/* @__PURE__ */ new Set());
  }, [projectId]);
  const computeMaxHeight = useCallback8(() => {
    const parentHeight = sectionRef.current?.parentElement?.clientHeight ?? 0;
    if (parentHeight > 180) {
      return Math.max(MIN_TIMELINE_HEIGHT, Math.floor(parentHeight * 0.72) - 32);
    }
    return FALLBACK_MAX_TIMELINE_HEIGHT;
  }, []);
  const fetchCommits = useCallback8(
    async (opts) => {
      if (!projectId) {
        setCommits([]);
        setHasMore(false);
        setError(null);
        return;
      }
      const append = Boolean(opts?.append);
      const skip = opts?.skip ?? 0;
      const gen = ++reqGenRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await sdk.worker.call(
          "git.log",
          {
            limit: PAGE_SIZE + 1,
            ...skip > 0 ? { skip } : {},
            ...queryPath ? { path: queryPath } : {}
          },
          { projectId }
        );
        if (reqGenRef.current !== gen) return;
        const rawList = Array.isArray(res?.commits) ? res.commits : [];
        const more = rawList.length > PAGE_SIZE;
        const pageItems = more ? rawList.slice(0, PAGE_SIZE) : rawList;
        setHasMore(more);
        setCommits((prev) => append ? [...prev, ...pageItems] : pageItems);
        if (!append) setActiveIndex(0);
      } catch (err) {
        if (reqGenRef.current !== gen) return;
        setError(err instanceof Error ? err.message : String(err));
        if (!append) {
          setCommits([]);
          setHasMore(false);
        }
      } finally {
        if (reqGenRef.current === gen) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [projectId, queryPath, sdk]
  );
  useEffect12(() => {
    if (!expanded) return;
    void fetchCommits({ append: false, skip: 0 });
  }, [expanded, fetchCommits]);
  const handleToggleScope = useCallback8(() => {
    if (!canUseFileScope) return;
    setPreferredScope((prev) => {
      const next = prev === "file" ? "workspace" : "file";
      try {
        window.localStorage.setItem(TIMELINE_SCOPE_STORAGE_KEY, next);
      } catch {
      }
      return next;
    });
  }, [canUseFileScope]);
  const handleResizePointerDown = useCallback8(
    (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      resizeCleanupRef.current?.();
      const startY = event.clientY;
      const startHeight = bodyHeightRef.current;
      const maxHeight = computeMaxHeight();
      let latestHeight = startHeight;
      const prevCursor = typeof document !== "undefined" ? document.body.style.cursor : "";
      const prevUserSelect = typeof document !== "undefined" ? document.body.style.userSelect : "";
      if (typeof document !== "undefined") {
        document.body.style.cursor = "row-resize";
        document.body.style.userSelect = "none";
      }
      setResizing(true);
      const handleMove = (moveEvent) => {
        const deltaY = startY - moveEvent.clientY;
        latestHeight = clampTimelineHeight(startHeight + deltaY, maxHeight);
        setBodyHeight(latestHeight);
      };
      const finish = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        if (typeof document !== "undefined") {
          document.body.style.cursor = prevCursor;
          document.body.style.userSelect = prevUserSelect;
        }
        resizeCleanupRef.current = null;
        setResizing(false);
        writeStoredTimelineHeight(latestHeight);
      };
      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
      resizeCleanupRef.current = finish;
    },
    [computeMaxHeight]
  );
  const handleResizeDoubleClick = useCallback8(() => {
    const next = clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT, computeMaxHeight());
    setBodyHeight(next);
    writeStoredTimelineHeight(next);
  }, [computeMaxHeight]);
  const handleResizeKeyDown = useCallback8(
    (event) => {
      const maxHeight = computeMaxHeight();
      let next = null;
      if (event.key === "ArrowUp") {
        next = clampTimelineHeight(bodyHeightRef.current + KEYBOARD_RESIZE_STEP2, maxHeight);
      } else if (event.key === "ArrowDown") {
        next = clampTimelineHeight(bodyHeightRef.current - KEYBOARD_RESIZE_STEP2, maxHeight);
      } else if (event.key === "Home") {
        next = MIN_TIMELINE_HEIGHT;
      } else if (event.key === "End") {
        next = maxHeight;
      } else if (event.key === "Enter" || event.key === " ") {
        next = clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT, maxHeight);
      }
      if (next !== null) {
        event.preventDefault();
        setBodyHeight(next);
        writeStoredTimelineHeight(next);
      }
    },
    [computeMaxHeight]
  );
  const openCommitDiff = useCallback8(
    async (commit, scopePath, compareWithWorkingTree = false) => {
      if (!projectId) return;
      const gen = ++diffReqGenRef.current;
      setDiffModal({
        commit,
        scopePath,
        compareWithWorkingTree,
        loading: true,
        error: null,
        diff: "",
        files: [],
        binary: false
      });
      setExpandedDiffFiles(/* @__PURE__ */ new Set());
      try {
        const res = await sdk.worker.call(
          "git.commitDiff",
          {
            oid: commit.oid,
            ...scopePath ? { path: scopePath } : {},
            ...scopePath && compareWithWorkingTree ? { compareWithWorkingTree: true } : {}
          },
          { projectId }
        );
        if (diffReqGenRef.current !== gen) return;
        const nextDiff = typeof res?.diff === "string" ? res.diff : "";
        const nextFiles = Array.isArray(res?.files) ? res.files : [];
        const nextBinary = Boolean(res?.binary);
        const sections = splitUnifiedDiffByFile(nextDiff);
        if (sections.length > 0 && sections[0]) {
          setExpandedDiffFiles(/* @__PURE__ */ new Set([`${sections[0].path}#0`]));
        }
        setDiffModal({
          commit,
          scopePath,
          compareWithWorkingTree,
          loading: false,
          error: null,
          diff: nextDiff,
          files: nextFiles,
          binary: nextBinary
        });
      } catch (err) {
        if (diffReqGenRef.current !== gen) return;
        setDiffModal({
          commit,
          scopePath,
          compareWithWorkingTree,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
          diff: "",
          files: [],
          binary: false
        });
      }
    },
    [projectId, sdk]
  );
  const safeActiveIndex = commits.length > 0 ? Math.min(Math.max(activeIndex, 0), commits.length - 1) : -1;
  useEffect12(() => {
    if (!expanded || safeActiveIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector('[data-active="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [expanded, safeActiveIndex]);
  const handleTimelineKeyDown = useCallback8(
    (event) => {
      const nav = resolveListNavigationKey(event.key, safeActiveIndex, commits.length);
      if (nav.action === "move") {
        event.preventDefault();
        setActiveIndex(nav.nextIndex);
      } else if (nav.action === "select") {
        const target = commits[nav.nextIndex];
        if (target) {
          event.preventDefault();
          void openCommitDiff(target, queryPath ?? null, false);
        }
      } else if (nav.action === "escape") {
        event.preventDefault();
        focusMonacoEditorInput();
      }
    },
    [commits, openCommitDiff, queryPath, safeActiveIndex]
  );
  const diffSections = useMemo12(
    () => diffModal && !diffModal.loading ? splitUnifiedDiffByFile(diffModal.diff) : [],
    [diffModal]
  );
  const statusByPath = useMemo12(() => {
    const map = /* @__PURE__ */ new Map();
    for (const f of diffModal?.files ?? []) {
      map.set(f.path, f.status);
    }
    return map;
  }, [diffModal]);
  const scopeLabel = effectiveScope === "file" && activePath ? basename(activePath) : t("timeline.scopeWorkspace");
  const portalRoot = typeof document !== "undefined" ? document.body : null;
  const DiffBlock = sdk.ui.components.DiffBlock;
  return /* @__PURE__ */ jsxs16(
    "section",
    {
      ref: sectionRef,
      className: "ce-timeline-section",
      "aria-label": t("timeline.title"),
      children: [
        expanded && /* @__PURE__ */ jsx17(
          "div",
          {
            role: "separator",
            "aria-orientation": "horizontal",
            "aria-label": t("timeline.resizeAria"),
            "aria-valuemin": MIN_TIMELINE_HEIGHT,
            "aria-valuemax": computeMaxHeight(),
            "aria-valuenow": bodyHeight,
            tabIndex: 0,
            title: t("timeline.resizeTitle"),
            className: "ce-timeline-resizer",
            "data-resizing": resizing || void 0,
            onPointerDown: handleResizePointerDown,
            onDoubleClick: handleResizeDoubleClick,
            onKeyDown: handleResizeKeyDown
          }
        ),
        /* @__PURE__ */ jsxs16("div", { className: "ce-timeline-header-row", children: [
          /* @__PURE__ */ jsxs16(
            "button",
            {
              type: "button",
              className: "ce-timeline-header-toggle",
              "aria-expanded": expanded,
              onClick: () => setExpanded((prev) => !prev),
              children: [
                expanded ? /* @__PURE__ */ jsx17(ChevronDown, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx17(ChevronRight, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx17(RotateCcwClock, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx17("span", { className: "ce-timeline-title", children: t("timeline.title") }),
                /* @__PURE__ */ jsx17("span", { className: "ce-timeline-scope-tag", title: queryPath || t("timeline.scopeWorkspace"), children: scopeLabel })
              ]
            }
          ),
          /* @__PURE__ */ jsxs16("div", { className: "ce-timeline-header-actions", children: [
            expanded && /* @__PURE__ */ jsxs16(Fragment10, { children: [
              canUseFileScope && /* @__PURE__ */ jsx17(
                "button",
                {
                  type: "button",
                  className: "ce-timeline-action-btn",
                  "data-active": effectiveScope === "workspace" || void 0,
                  "aria-label": effectiveScope === "file" ? t("timeline.switchToWorkspace") : t("timeline.switchToFile"),
                  title: effectiveScope === "file" ? t("timeline.switchToWorkspace") : t("timeline.switchToFile"),
                  onClick: handleToggleScope,
                  children: effectiveScope === "file" ? /* @__PURE__ */ jsx17(FolderGit2, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx17(FileCodeCorner, { size: 12, "aria-hidden": "true" })
                }
              ),
              /* @__PURE__ */ jsx17(
                "button",
                {
                  type: "button",
                  className: "ce-timeline-action-btn",
                  "aria-label": t("timeline.refresh"),
                  title: t("timeline.refresh"),
                  disabled: loading,
                  onClick: () => void fetchCommits({ append: false, skip: 0 }),
                  children: /* @__PURE__ */ jsx17(RefreshCw, { size: 12, className: loading ? "ce-spin" : void 0, "aria-hidden": "true" })
                }
              )
            ] }),
            commits.length > 0 && /* @__PURE__ */ jsx17("span", { className: "ce-timeline-count", children: commits.length })
          ] })
        ] }),
        expanded && /* @__PURE__ */ jsx17(
          "div",
          {
            className: "ce-timeline-body",
            style: { height: `${bodyHeight}px` },
            onKeyDown: handleTimelineKeyDown,
            children: /* @__PURE__ */ jsx17("div", { ref: listRef, className: "ce-timeline-list", role: "listbox", "aria-label": t("timeline.title"), children: loading && commits.length === 0 ? /* @__PURE__ */ jsx17("div", { className: "ce-timeline-empty", children: t("timeline.loading") }) : error ? /* @__PURE__ */ jsx17("div", { className: "ce-timeline-empty ce-timeline-empty--error", children: error }) : commits.length === 0 ? /* @__PURE__ */ jsx17("div", { className: "ce-timeline-empty", children: t("timeline.empty") }) : /* @__PURE__ */ jsxs16(Fragment10, { children: [
              commits.map((commit, idx) => {
                const shortOid = commit.oid.slice(0, 7);
                const relTime = formatRelativeTimelineTime(commit.authoredAt, Date.now(), locale);
                const isActive = idx === safeActiveIndex;
                const tooltip = `${shortOid} \xB7 ${commit.summary}
${commit.author} \xB7 ${commit.authoredAt}`;
                return /* @__PURE__ */ jsxs16(
                  "button",
                  {
                    type: "button",
                    role: "option",
                    "aria-selected": isActive,
                    "data-active": isActive || void 0,
                    className: "ce-timeline-item",
                    title: tooltip,
                    onClick: () => {
                      setActiveIndex(idx);
                      void openCommitDiff(commit, queryPath ?? null, false);
                    },
                    children: [
                      /* @__PURE__ */ jsx17(GitCommitHorizontal, { size: 13, className: "ce-timeline-commit-icon", "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx17("span", { className: "ce-timeline-summary", children: commit.summary || shortOid }),
                      /* @__PURE__ */ jsx17("span", { className: "ce-timeline-meta", children: relTime || commit.author })
                    ]
                  },
                  commit.oid
                );
              }),
              hasMore && /* @__PURE__ */ jsx17(
                "button",
                {
                  type: "button",
                  className: "ce-timeline-load-more",
                  disabled: loadingMore,
                  onClick: () => void fetchCommits({ append: true, skip: commits.length }),
                  children: loadingMore ? t("timeline.loading") : t("timeline.loadMore")
                }
              )
            ] }) })
          }
        ),
        diffModal && portalRoot && createPortal2(
          /* @__PURE__ */ jsx17(
            "div",
            {
              "data-plugin-id": PLUGIN_ID,
              className: "ce-portal-layer ce-dialog-backdrop",
              onMouseDown: (e) => {
                if (e.target === e.currentTarget) closeDiffModal();
              },
              onKeyDown: (e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  closeDiffModal();
                }
              },
              children: /* @__PURE__ */ jsxs16(
                "div",
                {
                  className: "ce-compare-dialog ce-timeline-diff-dialog",
                  role: "dialog",
                  "aria-modal": "true",
                  "aria-label": t("timeline.diffTitle"),
                  children: [
                    /* @__PURE__ */ jsxs16("div", { className: "ce-compare-header", children: [
                      /* @__PURE__ */ jsxs16("div", { className: "ce-compare-title-group", children: [
                        /* @__PURE__ */ jsx17(GitCommitHorizontal, { size: 14, "aria-hidden": "true" }),
                        /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-oid", children: diffModal.commit.oid.slice(0, 8) }),
                        /* @__PURE__ */ jsx17("span", { className: "ce-compare-path", title: diffModal.commit.summary, children: diffModal.commit.summary }),
                        diffModal.scopePath ? /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-scope", title: diffModal.scopePath, children: basename(diffModal.scopePath) }) : diffModal.files.length > 0 ? /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-scope", children: t("timeline.filesCount", { count: diffModal.files.length }) }) : null
                      ] }),
                      /* @__PURE__ */ jsxs16("div", { className: "ce-compare-actions", children: [
                        diffModal.scopePath && /* @__PURE__ */ jsx17(
                          "button",
                          {
                            type: "button",
                            className: "ce-btn ce-btn-outline",
                            disabled: diffModal.loading,
                            onClick: () => void openCommitDiff(
                              diffModal.commit,
                              diffModal.scopePath,
                              !diffModal.compareWithWorkingTree
                            ),
                            children: /* @__PURE__ */ jsx17("span", { children: diffModal.compareWithWorkingTree ? t("timeline.showCommitDiff") : t("timeline.compareWithWorkingTree") })
                          }
                        ),
                        /* @__PURE__ */ jsxs16(
                          "button",
                          {
                            type: "button",
                            className: "ce-btn ce-btn-outline",
                            onClick: () => {
                              void copyText(diffModal.commit.oid);
                              sdk.ui.toast({
                                message: t("timeline.copiedOid", { oid: diffModal.commit.oid.slice(0, 8) }),
                                tone: "info",
                                durationMs: 2e3
                              });
                            },
                            children: [
                              /* @__PURE__ */ jsx17(Copy, { size: 12, "aria-hidden": "true" }),
                              /* @__PURE__ */ jsx17("span", { children: t("timeline.copyHash") })
                            ]
                          }
                        ),
                        /* @__PURE__ */ jsx17(
                          "button",
                          {
                            type: "button",
                            className: "ce-icon-btn",
                            "aria-label": t("explorer.compareClose"),
                            title: t("explorer.compareClose"),
                            onClick: closeDiffModal,
                            children: /* @__PURE__ */ jsx17(X, { size: 14, "aria-hidden": "true" })
                          }
                        )
                      ] })
                    ] }),
                    /* @__PURE__ */ jsxs16("div", { className: "ce-timeline-diff-meta-bar", children: [
                      /* @__PURE__ */ jsx17("span", { children: diffModal.commit.author }),
                      /* @__PURE__ */ jsx17("span", { "aria-hidden": "true", children: "\xB7" }),
                      /* @__PURE__ */ jsx17("span", { children: diffModal.commit.authoredAt }),
                      diffModal.scopePath && diffModal.compareWithWorkingTree && /* @__PURE__ */ jsxs16(Fragment10, { children: [
                        /* @__PURE__ */ jsx17("span", { "aria-hidden": "true", children: "\xB7" }),
                        /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-mode-pill", children: t("timeline.workingTreeModeBadge") })
                      ] })
                    ] }),
                    /* @__PURE__ */ jsx17("div", { className: "ce-compare-body ce-timeline-diff-body", children: diffModal.loading ? /* @__PURE__ */ jsx17("div", { className: "ce-empty", children: t("timeline.diffLoading") }) : diffModal.error ? /* @__PURE__ */ jsx17("div", { className: "ce-error", role: "alert", children: diffModal.error }) : diffSections.length === 0 ? /* @__PURE__ */ jsx17("div", { className: "ce-empty", children: diffModal.binary ? t("timeline.diffBinary") : t("timeline.diffEmpty") }) : diffSections.length === 1 && diffSections[0] ? diffSections[0].binary ? /* @__PURE__ */ jsx17("div", { className: "ce-empty", children: t("timeline.diffBinary") }) : DiffBlock ? /* @__PURE__ */ jsx17(
                      DiffBlock,
                      {
                        diff: diffSections[0].diff,
                        filePath: diffSections[0].path,
                        defaultMode: "split",
                        labels: {
                          unified: t("explorer.compareUnified"),
                          split: t("explorer.compareSplit"),
                          empty: t("timeline.diffEmpty")
                        }
                      }
                    ) : /* @__PURE__ */ jsx17("pre", { className: "ce-compare-fallback", children: diffSections[0].diff }) : /* @__PURE__ */ jsx17("div", { className: "ce-timeline-diff-files", children: diffSections.map((section, idx) => {
                      const sectionKey = `${section.path}#${idx}`;
                      const isOpen = expandedDiffFiles.has(sectionKey);
                      const statusCode = statusByPath.get(section.path) ?? "M";
                      return /* @__PURE__ */ jsxs16("div", { className: "ce-timeline-diff-file-card", children: [
                        /* @__PURE__ */ jsxs16("div", { className: "ce-timeline-diff-file-header", children: [
                          /* @__PURE__ */ jsxs16(
                            "button",
                            {
                              type: "button",
                              className: "ce-timeline-diff-file-toggle",
                              "aria-expanded": isOpen,
                              onClick: () => {
                                setExpandedDiffFiles((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(sectionKey)) next.delete(sectionKey);
                                  else next.add(sectionKey);
                                  return next;
                                });
                              },
                              children: [
                                isOpen ? /* @__PURE__ */ jsx17(ChevronDown, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx17(ChevronRight, { size: 13, "aria-hidden": "true" }),
                                /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-file-name", children: basename(section.path) }),
                                /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-file-path", children: section.path }),
                                /* @__PURE__ */ jsx17("span", { className: "ce-timeline-diff-file-status", children: statusCode }),
                                /* @__PURE__ */ jsxs16("span", { className: "ce-compare-stats", children: [
                                  /* @__PURE__ */ jsx17("span", { className: "ce-compare-stat-add", children: `+${section.additions}` }),
                                  /* @__PURE__ */ jsx17("span", { className: "ce-compare-stat-del", children: `-${section.deletions}` })
                                ] })
                              ]
                            }
                          ),
                          onOpenFile && statusCode !== "D" && /* @__PURE__ */ jsx17(
                            "button",
                            {
                              type: "button",
                              className: "ce-icon-btn ce-icon-btn--sm",
                              title: t("timeline.openFile"),
                              "aria-label": t("timeline.openFile"),
                              onClick: () => {
                                onOpenFile(section.path);
                                closeDiffModal();
                              },
                              children: /* @__PURE__ */ jsx17(ExternalLink, { size: 12, "aria-hidden": "true" })
                            }
                          )
                        ] }),
                        isOpen && /* @__PURE__ */ jsx17("div", { className: "ce-timeline-diff-file-body", children: section.binary ? /* @__PURE__ */ jsx17("div", { className: "ce-empty", children: t("timeline.diffBinary") }) : DiffBlock ? /* @__PURE__ */ jsx17(
                          DiffBlock,
                          {
                            diff: section.diff,
                            filePath: section.path,
                            defaultMode: "split",
                            labels: {
                              unified: t("explorer.compareUnified"),
                              split: t("explorer.compareSplit"),
                              empty: t("timeline.diffEmpty")
                            }
                          }
                        ) : /* @__PURE__ */ jsx17("pre", { className: "ce-compare-fallback", children: section.diff }) })
                      ] }, sectionKey);
                    }) }) })
                  ]
                }
              )
            }
          ),
          portalRoot
        )
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/file-tree-context-actions.ts
function buildDuplicateName(name, existingNames, isDirectory) {
  const dotIndex = isDirectory ? -1 : name.lastIndexOf(".");
  const hasExt = !isDirectory && dotIndex > 0;
  const stem = hasExt ? name.slice(0, dotIndex) : name;
  const ext = hasExt ? name.slice(dotIndex) : "";
  const firstCandidate = `${stem} copy${ext}`;
  if (!existingNames.has(firstCandidate)) {
    return firstCandidate;
  }
  for (let idx = 2; idx < 1e4; idx += 1) {
    const candidate = `${stem} copy ${idx}${ext}`;
    if (!existingNames.has(candidate)) {
      return candidate;
    }
  }
  return `${stem} copy ${Date.now()}${ext}`;
}
function resolvePasteDestinationDir(targetPath, isDirectory) {
  const clean = normalizeTreePath(targetPath);
  if (isDirectory) return clean;
  return getParentDir(clean);
}
function canPasteIntoTarget(clipboard, targetDir) {
  if (!clipboard) return false;
  const sourcePath = normalizeTreePath(clipboard.path);
  const destDir = normalizeTreePath(targetDir);
  if (!sourcePath) return false;
  if (clipboard.isDirectory) {
    if (destDir === sourcePath || destDir.startsWith(`${sourcePath}/`)) {
      return false;
    }
  }
  if (clipboard.mode === "cut" && getParentDir(sourcePath) === destDir) {
    return false;
  }
  return true;
}
function buildFolderIncludeGlob(dirPath) {
  const clean = normalizeTreePath(dirPath);
  return clean ? `${clean}/**` : "";
}

// node_modules/diff/libesm/diff/base.js
var Diff = class {
  diff(oldStr, newStr, options = {}) {
    let callback;
    if (typeof options === "function") {
      callback = options;
      options = {};
    } else if ("callback" in options) {
      callback = options.callback;
    }
    const oldString = this.castInput(oldStr, options);
    const newString = this.castInput(newStr, options);
    const oldTokens = this.removeEmpty(this.tokenize(oldString, options));
    const newTokens = this.removeEmpty(this.tokenize(newString, options));
    return this.diffWithOptionsObj(oldTokens, newTokens, options, callback);
  }
  diffWithOptionsObj(oldTokens, newTokens, options, callback) {
    var _a;
    const done = (value) => {
      value = this.postProcess(value, options);
      if (callback) {
        setTimeout(function() {
          callback(value);
        }, 0);
        return void 0;
      } else {
        return value;
      }
    };
    const newLen = newTokens.length, oldLen = oldTokens.length;
    let editLength = 1;
    let maxEditLength = newLen + oldLen;
    if (options.maxEditLength != null) {
      maxEditLength = Math.min(maxEditLength, options.maxEditLength);
    }
    const maxExecutionTime = (_a = options.timeout) !== null && _a !== void 0 ? _a : Infinity;
    const abortAfterTimestamp = Date.now() + maxExecutionTime;
    const bestPath = [{ oldPos: -1, lastComponent: void 0 }];
    let newPos = this.extractCommon(bestPath[0], newTokens, oldTokens, 0, options);
    if (bestPath[0].oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
      return done(this.buildValues(bestPath[0].lastComponent, newTokens, oldTokens));
    }
    let minDiagonalToConsider = -Infinity, maxDiagonalToConsider = Infinity;
    const execEditLength = () => {
      for (let diagonalPath = Math.max(minDiagonalToConsider, -editLength); diagonalPath <= Math.min(maxDiagonalToConsider, editLength); diagonalPath += 2) {
        let basePath;
        const removePath = bestPath[diagonalPath - 1], addPath = bestPath[diagonalPath + 1];
        if (removePath) {
          bestPath[diagonalPath - 1] = void 0;
        }
        let canAdd = false;
        if (addPath) {
          const addPathNewPos = addPath.oldPos - diagonalPath;
          canAdd = addPath && 0 <= addPathNewPos && addPathNewPos < newLen;
        }
        const canRemove = removePath && removePath.oldPos + 1 < oldLen;
        if (!canAdd && !canRemove) {
          bestPath[diagonalPath] = void 0;
          continue;
        }
        if (!canRemove || canAdd && removePath.oldPos < addPath.oldPos) {
          basePath = this.addToPath(addPath, true, false, 0, options);
        } else {
          basePath = this.addToPath(removePath, false, true, 1, options);
        }
        newPos = this.extractCommon(basePath, newTokens, oldTokens, diagonalPath, options);
        if (basePath.oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
          return done(this.buildValues(basePath.lastComponent, newTokens, oldTokens)) || true;
        } else {
          bestPath[diagonalPath] = basePath;
          if (basePath.oldPos + 1 >= oldLen) {
            maxDiagonalToConsider = Math.min(maxDiagonalToConsider, diagonalPath - 1);
          }
          if (newPos + 1 >= newLen) {
            minDiagonalToConsider = Math.max(minDiagonalToConsider, diagonalPath + 1);
          }
        }
      }
      editLength++;
    };
    if (callback) {
      (function exec() {
        setTimeout(function() {
          if (editLength > maxEditLength || Date.now() > abortAfterTimestamp) {
            return callback(void 0);
          }
          if (!execEditLength()) {
            exec();
          }
        }, 0);
      })();
    } else {
      while (editLength <= maxEditLength && Date.now() <= abortAfterTimestamp) {
        const ret = execEditLength();
        if (ret) {
          return ret;
        }
      }
    }
  }
  addToPath(path, added, removed, oldPosInc, options) {
    const last = path.lastComponent;
    if (last && !options.oneChangePerToken && last.added === added && last.removed === removed) {
      return {
        oldPos: path.oldPos + oldPosInc,
        lastComponent: { count: last.count + 1, added, removed, previousComponent: last.previousComponent }
      };
    } else {
      return {
        oldPos: path.oldPos + oldPosInc,
        lastComponent: { count: 1, added, removed, previousComponent: last }
      };
    }
  }
  extractCommon(basePath, newTokens, oldTokens, diagonalPath, options) {
    const newLen = newTokens.length, oldLen = oldTokens.length;
    let oldPos = basePath.oldPos, newPos = oldPos - diagonalPath, commonCount = 0;
    while (newPos + 1 < newLen && oldPos + 1 < oldLen && this.equals(oldTokens[oldPos + 1], newTokens[newPos + 1], options)) {
      newPos++;
      oldPos++;
      commonCount++;
      if (options.oneChangePerToken) {
        basePath.lastComponent = { count: 1, previousComponent: basePath.lastComponent, added: false, removed: false };
      }
    }
    if (commonCount && !options.oneChangePerToken) {
      basePath.lastComponent = { count: commonCount, previousComponent: basePath.lastComponent, added: false, removed: false };
    }
    basePath.oldPos = oldPos;
    return newPos;
  }
  equals(left, right, options) {
    if (options.comparator) {
      return options.comparator(left, right);
    } else {
      return left === right || !!options.ignoreCase && left.toLowerCase() === right.toLowerCase();
    }
  }
  removeEmpty(array) {
    const ret = [];
    for (let i = 0; i < array.length; i++) {
      if (array[i]) {
        ret.push(array[i]);
      }
    }
    return ret;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  castInput(value, options) {
    return value;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  tokenize(value, options) {
    return Array.from(value);
  }
  join(chars) {
    return chars.join("");
  }
  postProcess(changeObjects, options) {
    return changeObjects;
  }
  get useLongestToken() {
    return false;
  }
  buildValues(lastComponent, newTokens, oldTokens) {
    const components = [];
    let nextComponent;
    while (lastComponent) {
      components.push(lastComponent);
      nextComponent = lastComponent.previousComponent;
      delete lastComponent.previousComponent;
      lastComponent = nextComponent;
    }
    components.reverse();
    const componentLen = components.length;
    let componentPos = 0, newPos = 0, oldPos = 0;
    for (; componentPos < componentLen; componentPos++) {
      const component = components[componentPos];
      if (!component.removed) {
        if (!component.added && this.useLongestToken) {
          let value = newTokens.slice(newPos, newPos + component.count);
          value = value.map(function(value2, i) {
            const oldValue = oldTokens[oldPos + i];
            return oldValue.length > value2.length ? oldValue : value2;
          });
          component.value = this.join(value);
        } else {
          component.value = this.join(newTokens.slice(newPos, newPos + component.count));
        }
        newPos += component.count;
        if (!component.added) {
          oldPos += component.count;
        }
      } else {
        component.value = this.join(oldTokens.slice(oldPos, oldPos + component.count));
        oldPos += component.count;
      }
    }
    return components;
  }
};

// node_modules/diff/libesm/diff/line.js
var LineDiff = class extends Diff {
  constructor() {
    super(...arguments);
    this.tokenize = tokenize;
  }
  equals(left, right, options) {
    if (options.ignoreWhitespace) {
      if (!options.newlineIsToken || !left.includes("\n")) {
        left = left.trim();
      }
      if (!options.newlineIsToken || !right.includes("\n")) {
        right = right.trim();
      }
    } else if (options.ignoreNewlineAtEof && !options.newlineIsToken) {
      if (left.endsWith("\n")) {
        left = left.slice(0, -1);
      }
      if (right.endsWith("\n")) {
        right = right.slice(0, -1);
      }
    }
    return super.equals(left, right, options);
  }
};
var lineDiff = new LineDiff();
function diffLines(oldStr, newStr, options) {
  return lineDiff.diff(oldStr, newStr, options);
}
function tokenize(value, options) {
  if (options.stripTrailingCr) {
    value = value.replace(/\r\n/g, "\n");
  }
  const retLines = [], linesAndNewlines = value.split(/(\n|\r\n)/);
  if (!linesAndNewlines[linesAndNewlines.length - 1]) {
    linesAndNewlines.pop();
  }
  for (let i = 0; i < linesAndNewlines.length; i++) {
    const line = linesAndNewlines[i];
    if (i % 2 && !options.newlineIsToken) {
      retLines[retLines.length - 1] += line;
    } else {
      retLines.push(line);
    }
  }
  return retLines;
}

// node_modules/diff/libesm/patch/create.js
function needsQuoting(s) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] < " " || s[i] > "~" || s[i] === '"' || s[i] === "\\") {
      return true;
    }
  }
  return false;
}
function quoteFileNameIfNeeded(s) {
  if (!needsQuoting(s)) {
    return s;
  }
  let result = '"';
  const bytes = new TextEncoder().encode(s);
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 7) {
      result += "\\a";
    } else if (b === 8) {
      result += "\\b";
    } else if (b === 9) {
      result += "\\t";
    } else if (b === 10) {
      result += "\\n";
    } else if (b === 11) {
      result += "\\v";
    } else if (b === 12) {
      result += "\\f";
    } else if (b === 13) {
      result += "\\r";
    } else if (b === 34) {
      result += '\\"';
    } else if (b === 92) {
      result += "\\\\";
    } else if (b >= 32 && b <= 126) {
      result += String.fromCharCode(b);
    } else {
      result += "\\" + b.toString(8).padStart(3, "0");
    }
    i++;
  }
  result += '"';
  return result;
}
var INCLUDE_HEADERS = {
  includeIndex: true,
  includeUnderline: true,
  includeFileHeaders: true
};
function structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options) {
  let optionsObj;
  if (!options) {
    optionsObj = {};
  } else if (typeof options === "function") {
    optionsObj = { callback: options };
  } else {
    optionsObj = options;
  }
  if (typeof optionsObj.context === "undefined") {
    optionsObj.context = 4;
  }
  const context = optionsObj.context;
  if (optionsObj.newlineIsToken) {
    throw new Error("newlineIsToken may not be used with patch-generation functions, only with diffing functions");
  }
  if (!optionsObj.callback) {
    return diffLinesResultToPatch(diffLines(oldStr, newStr, optionsObj));
  } else {
    const { callback } = optionsObj;
    diffLines(oldStr, newStr, Object.assign(Object.assign({}, optionsObj), { callback: (diff) => {
      const patch = diffLinesResultToPatch(diff);
      callback(patch);
    } }));
  }
  function diffLinesResultToPatch(diff) {
    if (!diff) {
      return;
    }
    diff.push({ value: "", lines: [] });
    function contextLines(lines) {
      return lines.map(function(entry) {
        return " " + entry;
      });
    }
    const hunks = [];
    let oldRangeStart = 0, newRangeStart = 0, curRange = [], oldLine = 1, newLine = 1;
    for (let i = 0; i < diff.length; i++) {
      const current = diff[i], lines = current.lines || splitLines(current.value);
      current.lines = lines;
      if (current.added || current.removed) {
        if (!oldRangeStart) {
          const prev = diff[i - 1];
          oldRangeStart = oldLine;
          newRangeStart = newLine;
          if (prev) {
            curRange = context > 0 ? contextLines(prev.lines.slice(-context)) : [];
            oldRangeStart -= curRange.length;
            newRangeStart -= curRange.length;
          }
        }
        for (const line of lines) {
          curRange.push((current.added ? "+" : "-") + line);
        }
        if (current.added) {
          newLine += lines.length;
        } else {
          oldLine += lines.length;
        }
      } else {
        if (oldRangeStart) {
          if (lines.length <= context * 2 && i < diff.length - 2) {
            for (const line of contextLines(lines)) {
              curRange.push(line);
            }
          } else {
            const contextSize = Math.min(lines.length, context);
            for (const line of contextLines(lines.slice(0, contextSize))) {
              curRange.push(line);
            }
            const hunk = {
              oldStart: oldRangeStart,
              oldLines: oldLine - oldRangeStart + contextSize,
              newStart: newRangeStart,
              newLines: newLine - newRangeStart + contextSize,
              lines: curRange
            };
            hunks.push(hunk);
            oldRangeStart = 0;
            newRangeStart = 0;
            curRange = [];
          }
        }
        oldLine += lines.length;
        newLine += lines.length;
      }
    }
    for (const hunk of hunks) {
      for (let i = 0; i < hunk.lines.length; i++) {
        if (hunk.lines[i].endsWith("\n")) {
          hunk.lines[i] = hunk.lines[i].slice(0, -1);
        } else {
          hunk.lines.splice(i + 1, 0, "\\ No newline at end of file");
          i++;
        }
      }
    }
    return {
      oldFileName,
      newFileName,
      oldHeader,
      newHeader,
      hunks
    };
  }
}
function formatPatch(patch, headerOptions) {
  var _a, _b, _c, _d, _e, _f;
  if (!headerOptions) {
    headerOptions = INCLUDE_HEADERS;
  }
  if (Array.isArray(patch)) {
    if (patch.length > 1 && !headerOptions.includeFileHeaders && !patch.every((p) => p.isGit)) {
      throw new Error("Cannot omit file headers on a multi-file patch. (The result would be unparseable; how would a tool trying to apply the patch know which changes are to which file?)");
    }
    return patch.map((p) => formatPatch(p, headerOptions)).join("\n");
  }
  const ret = [];
  if (patch.isGit) {
    headerOptions = INCLUDE_HEADERS;
    if (!patch.oldFileName) {
      throw new Error("oldFileName must be specified for Git patches");
    }
    if (!patch.newFileName) {
      throw new Error("newFileName must be specified for Git patches");
    }
    let gitOldName = patch.oldFileName;
    let gitNewName = patch.newFileName;
    if (patch.isCreate && gitOldName === "/dev/null") {
      gitOldName = gitNewName.replace(/^b\//, "a/");
    } else if (patch.isDelete && gitNewName === "/dev/null") {
      gitNewName = gitOldName.replace(/^a\//, "b/");
    }
    ret.push("diff --git " + quoteFileNameIfNeeded(gitOldName) + " " + quoteFileNameIfNeeded(gitNewName));
    if (patch.isDelete) {
      ret.push("deleted file mode " + ((_a = patch.oldMode) !== null && _a !== void 0 ? _a : "100644"));
    }
    if (patch.isCreate) {
      ret.push("new file mode " + ((_b = patch.newMode) !== null && _b !== void 0 ? _b : "100644"));
    }
    if (patch.oldMode && patch.newMode && !patch.isDelete && !patch.isCreate) {
      ret.push("old mode " + patch.oldMode);
      ret.push("new mode " + patch.newMode);
    }
    if (patch.isRename) {
      ret.push("rename from " + quoteFileNameIfNeeded(((_c = patch.oldFileName) !== null && _c !== void 0 ? _c : "").replace(/^a\//, "")));
      ret.push("rename to " + quoteFileNameIfNeeded(((_d = patch.newFileName) !== null && _d !== void 0 ? _d : "").replace(/^b\//, "")));
    }
    if (patch.isCopy) {
      ret.push("copy from " + quoteFileNameIfNeeded(((_e = patch.oldFileName) !== null && _e !== void 0 ? _e : "").replace(/^a\//, "")));
      ret.push("copy to " + quoteFileNameIfNeeded(((_f = patch.newFileName) !== null && _f !== void 0 ? _f : "").replace(/^b\//, "")));
    }
  } else {
    if (headerOptions.includeIndex && patch.oldFileName == patch.newFileName && patch.oldFileName !== void 0) {
      ret.push("Index: " + patch.oldFileName);
    }
    if (headerOptions.includeUnderline) {
      ret.push("===================================================================");
    }
  }
  const hasHunks = patch.hunks.length > 0;
  if (headerOptions.includeFileHeaders && patch.oldFileName !== void 0 && patch.newFileName !== void 0 && (!patch.isGit || hasHunks)) {
    ret.push("--- " + quoteFileNameIfNeeded(patch.oldFileName) + (patch.oldHeader ? "	" + patch.oldHeader : ""));
    ret.push("+++ " + quoteFileNameIfNeeded(patch.newFileName) + (patch.newHeader ? "	" + patch.newHeader : ""));
  }
  for (let i = 0; i < patch.hunks.length; i++) {
    const hunk = patch.hunks[i];
    const oldStart = hunk.oldLines === 0 ? hunk.oldStart - 1 : hunk.oldStart;
    const newStart = hunk.newLines === 0 ? hunk.newStart - 1 : hunk.newStart;
    ret.push("@@ -" + oldStart + "," + hunk.oldLines + " +" + newStart + "," + hunk.newLines + " @@");
    for (const line of hunk.lines) {
      ret.push(line);
    }
  }
  return ret.join("\n") + "\n";
}
function createTwoFilesPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options) {
  if (typeof options === "function") {
    options = { callback: options };
  }
  if (!(options === null || options === void 0 ? void 0 : options.callback)) {
    const patchObj = structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options);
    if (!patchObj) {
      return;
    }
    return formatPatch(patchObj, options === null || options === void 0 ? void 0 : options.headerOptions);
  } else {
    const { callback } = options;
    structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, Object.assign(Object.assign({}, options), { callback: (patchObj) => {
      if (!patchObj) {
        callback(void 0);
      } else {
        callback(formatPatch(patchObj, options.headerOptions));
      }
    } }));
  }
}
function splitLines(text) {
  const hasTrailingNl = text.endsWith("\n");
  const result = text.split("\n").map((line) => line + "\n");
  if (hasTrailingNl) {
    result.pop();
  } else {
    result.push(result.pop().slice(0, -1));
  }
  return result;
}

// examples/plugins/code-explorer-ide/src/client/file-tree-enhancements.ts
function resolveTreeSelection(currentSelected, anchorPath, visibleOrder, targetPath, modifiers) {
  const target = normalizeTreePath(targetPath);
  if (!target) {
    return { selected: currentSelected, anchor: anchorPath ?? "" };
  }
  if (modifiers.range && anchorPath) {
    const startIdx = visibleOrder.indexOf(anchorPath);
    const endIdx = visibleOrder.indexOf(target);
    if (startIdx >= 0 && endIdx >= 0) {
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      const next = modifiers.multi ? new Set(currentSelected) : /* @__PURE__ */ new Set();
      for (let i = lo; i <= hi; i += 1) {
        const p = visibleOrder[i];
        if (p) next.add(p);
      }
      return { selected: next, anchor: anchorPath };
    }
  }
  if (modifiers.multi) {
    const next = new Set(currentSelected);
    if (next.has(target)) {
      next.delete(target);
    } else {
      next.add(target);
    }
    return { selected: next, anchor: target };
  }
  return { selected: /* @__PURE__ */ new Set([target]), anchor: target };
}
function filterMinimalBatchTargets(paths) {
  const unique = Array.from(new Set(paths.map((p) => normalizeTreePath(p)).filter(Boolean)));
  const byShortest = [...unique].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const keptSet = /* @__PURE__ */ new Set();
  for (const candidate of byShortest) {
    let covered = false;
    for (const ancestor of keptSet) {
      if (candidate.startsWith(`${ancestor}/`)) {
        covered = true;
        break;
      }
    }
    if (!covered) {
      keptSet.add(candidate);
    }
  }
  return unique.filter((p) => keptSet.has(p));
}
function resolveDropDestinationDir(targetPath, isDirectory) {
  const norm = normalizeTreePath(targetPath);
  if (!norm) return "";
  return isDirectory ? norm : getParentDir(norm);
}
function canDropTreeNodes(sourcePaths, targetDir) {
  const minimal = filterMinimalBatchTargets(sourcePaths);
  if (minimal.length === 0) return false;
  const dest = normalizeTreePath(targetDir);
  let hasEffectiveMove = false;
  for (const src of minimal) {
    if (dest === src || dest.startsWith(`${src}/`)) {
      return false;
    }
    if (getParentDir(src) !== dest) {
      hasEffectiveMove = true;
    }
  }
  return hasEffectiveMove;
}
function buildUnifiedFileDiff(leftPath, leftContent, rightPath, rightContent, contextLines = 3) {
  if (leftContent === rightContent) {
    return { diff: "", additions: 0, deletions: 0, identical: true };
  }
  const normalizedLeft = leftContent.replace(/\r\n/gu, "\n");
  const normalizedRight = rightContent.replace(/\r\n/gu, "\n");
  const changes = diffLines(normalizedLeft, normalizedRight);
  let additions = 0;
  let deletions = 0;
  for (const part of changes) {
    const count = part.count ?? 0;
    if (part.added) additions += count;
    else if (part.removed) deletions += count;
  }
  const leftLabel = `a/${normalizeTreePath(leftPath) || leftPath}`;
  const rightLabel = `b/${normalizeTreePath(rightPath) || rightPath}`;
  const rawPatch = createTwoFilesPatch(
    leftLabel,
    rightLabel,
    normalizedLeft,
    normalizedRight,
    "",
    "",
    { context: contextLines }
  );
  const lines = rawPatch.split("\n");
  const startIdx = lines.findIndex((line) => line.startsWith("--- "));
  const diff = (startIdx >= 0 ? lines.slice(startIdx) : lines).join("\n").trimEnd();
  return {
    diff,
    additions,
    deletions,
    identical: false
  };
}
function shellSingleQuote(value) {
  return `'${value.replace(/'/gu, "'\\''")}'`;
}
function isTestFilePath(filePath) {
  const norm = normalizeTreePath(filePath).toLowerCase();
  if (!norm) return false;
  return /(?:^|\/)[^/]+\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(norm) || /(?:^|\/)[^/]+_test\.(?:go|py|rs)$/u.test(norm) || /(?:^|\/)test_[^/]+\.py$/u.test(norm);
}
function buildRunTestCommand(filePath) {
  const norm = normalizeTreePath(filePath);
  if (!norm || !isTestFilePath(norm)) return null;
  const lower = norm.toLowerCase();
  if (lower.endsWith(".py")) {
    return `pytest ${shellSingleQuote(norm)}`;
  }
  if (lower.endsWith("_test.go")) {
    const dir = getParentDir(norm);
    return `go test ${shellSingleQuote(dir ? `./${dir}` : "./...")}`;
  }
  if (lower.endsWith("_test.rs")) {
    return "cargo test";
  }
  if (norm.startsWith("frontend/") || norm.startsWith("examples/plugins/")) {
    return `npm run test:frontend -- ${shellSingleQuote(norm)}`;
  }
  if (/\.(?:ts|tsx|mts|cts)$/u.test(lower)) {
    return `npx tsx --test ${shellSingleQuote(norm)}`;
  }
  return `node --test ${shellSingleQuote(norm)}`;
}
function buildBatchChatPromptInstruction(kind, locale) {
  if (kind === "review-changes") {
    return locale === "zh" ? "\u8BF7\u5E2E\u6211 Review \u4E0A\u8FF0\u6587\u4EF6\u7684\u5F53\u524D Git \u6539\u52A8\uFF0C\u91CD\u70B9\u68C0\u67E5\u6F5C\u5728 bug\u3001\u8FB9\u754C\u6761\u4EF6\u548C\u53EF\u7EF4\u62A4\u6027\u3002" : "Please review the current Git changes in the referenced files, focusing on potential bugs, edge cases, and maintainability.";
  }
  return locale === "zh" ? "\u8BF7\u5E2E\u6211\u6982\u89C8\u4E0A\u8FF0\u76EE\u5F55\u7684\u6A21\u5757\u7ED3\u6784\u3001\u6838\u5FC3\u804C\u8D23\u548C\u4E3B\u8981\u6587\u4EF6\u5173\u7CFB\u3002" : "Please explain the module structure, core responsibilities, and key files inside the referenced folder.";
}

// examples/plugins/code-explorer-ide/src/client/file-tree/FileTreeCompareModal.tsx
import { createPortal as createPortal3 } from "react-dom";
import { jsx as jsx18, jsxs as jsxs17 } from "react/jsx-runtime";
function FileTreeCompareModal({
  compareModal,
  portalRoot,
  sdk,
  compareCloseBtnRef,
  lastTriggerPathRef,
  focusTreeRow,
  setCompareModal,
  handleOpenCompare
}) {
  const { t } = usePluginI18n();
  return (() => {
    const DiffBlock = sdk.ui.components.DiffBlock;
    return createPortal3(
      /* @__PURE__ */ jsx18(
        "div",
        {
          "data-plugin-id": PLUGIN_ID,
          className: "ce-portal-layer ce-dialog-backdrop",
          onMouseDown: (e) => {
            if (e.target === e.currentTarget) setCompareModal(null);
          },
          onKeyDown: (e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setCompareModal(null);
            }
          },
          children: /* @__PURE__ */ jsxs17(
            "div",
            {
              className: "ce-compare-dialog",
              role: "dialog",
              "aria-modal": "true",
              "aria-label": t("explorer.compareTitle"),
              children: [
                /* @__PURE__ */ jsxs17("div", { className: "ce-compare-header", children: [
                  /* @__PURE__ */ jsxs17("div", { className: "ce-compare-title-group", children: [
                    /* @__PURE__ */ jsx18(ArrowLeftRight, { size: 14, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx18("span", { className: "ce-compare-path", title: compareModal.leftPath, children: compareModal.leftPath }),
                    /* @__PURE__ */ jsx18("span", { className: "ce-compare-arrow", "aria-hidden": "true", children: "\u2194" }),
                    /* @__PURE__ */ jsx18("span", { className: "ce-compare-path", title: compareModal.rightPath, children: compareModal.rightPath }),
                    !compareModal.loading && !compareModal.error && !compareModal.identical && /* @__PURE__ */ jsxs17("span", { className: "ce-compare-stats", children: [
                      /* @__PURE__ */ jsx18("span", { className: "ce-compare-stat-add", children: `+${compareModal.additions}` }),
                      /* @__PURE__ */ jsx18("span", { className: "ce-compare-stat-del", children: `-${compareModal.deletions}` })
                    ] })
                  ] }),
                  /* @__PURE__ */ jsxs17("div", { className: "ce-compare-actions", children: [
                    /* @__PURE__ */ jsxs17(
                      "button",
                      {
                        type: "button",
                        className: "ce-btn ce-btn-outline",
                        disabled: compareModal.loading,
                        onClick: () => void handleOpenCompare(compareModal.rightPath, compareModal.leftPath),
                        children: [
                          /* @__PURE__ */ jsx18(ArrowLeftRight, { size: 12, "aria-hidden": "true" }),
                          /* @__PURE__ */ jsx18("span", { children: t("explorer.compareSwap") })
                        ]
                      }
                    ),
                    /* @__PURE__ */ jsx18(
                      "button",
                      {
                        ref: compareCloseBtnRef,
                        type: "button",
                        className: "ce-icon-btn",
                        "aria-label": t("explorer.compareClose"),
                        title: t("explorer.compareClose"),
                        onClick: () => {
                          setCompareModal(null);
                          if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
                        },
                        children: /* @__PURE__ */ jsx18(X, { size: 14, "aria-hidden": "true" })
                      }
                    )
                  ] })
                ] }),
                /* @__PURE__ */ jsx18("div", { className: "ce-compare-body", children: compareModal.loading ? /* @__PURE__ */ jsx18("div", { className: "ce-empty", children: t("explorer.compareLoading") }) : compareModal.error ? /* @__PURE__ */ jsx18("div", { className: "ce-error", role: "alert", children: compareModal.error }) : compareModal.identical ? /* @__PURE__ */ jsx18("div", { className: "ce-empty", children: t("explorer.compareIdentical") }) : DiffBlock ? /* @__PURE__ */ jsx18(
                  DiffBlock,
                  {
                    diff: compareModal.diff,
                    defaultMode: "split",
                    labels: {
                      unified: t("explorer.compareUnified"),
                      split: t("explorer.compareSplit"),
                      empty: t("explorer.compareIdentical")
                    }
                  }
                ) : /* @__PURE__ */ jsx18("pre", { className: "ce-compare-fallback", children: compareModal.diff }) })
              ]
            }
          )
        }
      ),
      portalRoot
    );
  })();
}

// examples/plugins/code-explorer-ide/src/client/file-tree/FileTreeConfirmDialog.tsx
import { createPortal as createPortal4 } from "react-dom";
import { Fragment as Fragment11, jsx as jsx19, jsxs as jsxs18 } from "react/jsx-runtime";
function FileTreeConfirmDialog({
  pendingConfirm,
  portalRoot,
  mutating,
  confirmError,
  confirmDialogRef,
  confirmCancelRef,
  lastTriggerPathRef,
  setPendingConfirm,
  focusTreeRow,
  performDelete,
  performBatchDelete,
  performRename
}) {
  const { t } = usePluginI18n();
  return createPortal4(
    /* @__PURE__ */ jsx19(
      "div",
      {
        "data-plugin-id": PLUGIN_ID,
        className: "ce-portal-layer ce-dialog-backdrop",
        onMouseDown: (e) => {
          if (e.target === e.currentTarget && !mutating) {
            setPendingConfirm(null);
            if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
          }
        },
        onKeyDown: (e) => {
          if (e.key === "Escape" && !mutating) {
            e.stopPropagation();
            setPendingConfirm(null);
            if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
            return;
          }
          if (e.key === "Tab") {
            const focusables = Array.from(
              confirmDialogRef.current?.querySelectorAll(
                'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
              ) ?? []
            );
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey) {
              if (document.activeElement === first || !confirmDialogRef.current?.contains(document.activeElement)) {
                e.preventDefault();
                last?.focus();
              }
            } else if (document.activeElement === last || !confirmDialogRef.current?.contains(document.activeElement)) {
              e.preventDefault();
              first?.focus();
            }
          }
        },
        children: /* @__PURE__ */ jsxs18(
          "div",
          {
            ref: confirmDialogRef,
            className: "ce-dialog",
            role: "alertdialog",
            "aria-modal": "true",
            "aria-labelledby": "ce-confirm-title",
            "aria-describedby": "ce-confirm-desc",
            children: [
              /* @__PURE__ */ jsxs18("div", { className: "ce-dialog-header", children: [
                /* @__PURE__ */ jsx19(TriangleExclamationPoint, { size: 16, className: "ce-dialog-warn-icon", "aria-hidden": "true" }),
                /* @__PURE__ */ jsx19("h3", { id: "ce-confirm-title", className: "ce-dialog-title", children: pendingConfirm.kind === "delete" ? pendingConfirm.isDirectory ? t("explorer.dialogDeleteFolderTitle") : t("explorer.dialogDeleteFileTitle") : pendingConfirm.kind === "delete-batch" ? t("explorer.dialogDeleteBatchTitle", {
                  count: pendingConfirm.targets.length
                }) : t("explorer.dialogRenameDirtyTitle") })
              ] }),
              /* @__PURE__ */ jsx19("div", { id: "ce-confirm-desc", className: "ce-dialog-body", children: pendingConfirm.kind === "delete-batch" ? /* @__PURE__ */ jsxs18(Fragment11, { children: [
                /* @__PURE__ */ jsx19("p", { className: "ce-dialog-text", children: t("explorer.dialogDeleteBatchDesc", {
                  count: pendingConfirm.targets.length
                }) }),
                /* @__PURE__ */ jsx19("div", { className: "ce-dialog-dirty-box", children: /* @__PURE__ */ jsxs18("ul", { className: "ce-dialog-dirty-list", children: [
                  pendingConfirm.targets.slice(0, 6).map((item) => /* @__PURE__ */ jsx19("li", { children: item.path }, item.path)),
                  pendingConfirm.targets.length > 6 && /* @__PURE__ */ jsx19("li", { children: t("explorer.dialogMoreItems", {
                    count: pendingConfirm.targets.length - 6
                  }) })
                ] }) }),
                pendingConfirm.dirtyPaths.length > 0 && /* @__PURE__ */ jsx19("div", { className: "ce-dialog-dirty-box", children: /* @__PURE__ */ jsx19("strong", { children: t("explorer.dialogDeleteDirtyWarn", {
                  count: pendingConfirm.dirtyPaths.length
                }) }) })
              ] }) : pendingConfirm.kind === "delete" ? /* @__PURE__ */ jsxs18(Fragment11, { children: [
                /* @__PURE__ */ jsx19("p", { className: "ce-dialog-text", children: pendingConfirm.isDirectory ? t("explorer.dialogDeleteFolderDesc", { path: pendingConfirm.targetPath }) : t("explorer.dialogDeleteFileDesc", { path: pendingConfirm.targetPath }) }),
                pendingConfirm.dirtyPaths.length > 0 && /* @__PURE__ */ jsxs18("div", { className: "ce-dialog-dirty-box", children: [
                  /* @__PURE__ */ jsx19("strong", { children: t("explorer.dialogDeleteDirtyWarn", {
                    count: pendingConfirm.dirtyPaths.length
                  }) }),
                  /* @__PURE__ */ jsxs18("ul", { className: "ce-dialog-dirty-list", children: [
                    pendingConfirm.dirtyPaths.slice(0, 5).map((p) => /* @__PURE__ */ jsx19("li", { children: p }, p)),
                    pendingConfirm.dirtyPaths.length > 5 && /* @__PURE__ */ jsx19("li", { children: t("explorer.dialogMoreItems", {
                      count: pendingConfirm.dirtyPaths.length - 5
                    }) })
                  ] })
                ] })
              ] }) : /* @__PURE__ */ jsxs18(Fragment11, { children: [
                /* @__PURE__ */ jsx19("p", { className: "ce-dialog-text", children: t("explorer.dialogRenameDirtyDesc", {
                  from: pendingConfirm.fromPath,
                  to: pendingConfirm.toPath,
                  count: pendingConfirm.dirtyPaths.length
                }) }),
                /* @__PURE__ */ jsx19("div", { className: "ce-dialog-dirty-box", children: /* @__PURE__ */ jsxs18("ul", { className: "ce-dialog-dirty-list", children: [
                  pendingConfirm.dirtyPaths.slice(0, 5).map((p) => /* @__PURE__ */ jsx19("li", { children: p }, p)),
                  pendingConfirm.dirtyPaths.length > 5 && /* @__PURE__ */ jsx19("li", { children: t("explorer.dialogMoreItems", {
                    count: pendingConfirm.dirtyPaths.length - 5
                  }) })
                ] }) })
              ] }) }),
              confirmError && /* @__PURE__ */ jsx19("div", { className: "ce-error", role: "alert", children: confirmError }),
              /* @__PURE__ */ jsxs18("div", { className: "ce-dialog-footer", children: [
                /* @__PURE__ */ jsx19(
                  "button",
                  {
                    ref: confirmCancelRef,
                    type: "button",
                    className: "ce-btn ce-btn-outline",
                    disabled: mutating,
                    onClick: () => {
                      setPendingConfirm(null);
                      if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
                    },
                    children: t("explorer.cancel")
                  }
                ),
                pendingConfirm.kind === "delete-batch" ? /* @__PURE__ */ jsx19(
                  "button",
                  {
                    type: "button",
                    className: "ce-btn ce-btn-danger",
                    disabled: mutating,
                    onClick: () => void performBatchDelete(pendingConfirm.targets),
                    children: mutating ? t("explorer.dialogDeleting") : t("explorer.dialogDeleteConfirm")
                  }
                ) : pendingConfirm.kind === "delete" ? /* @__PURE__ */ jsx19(
                  "button",
                  {
                    type: "button",
                    className: "ce-btn ce-btn-danger",
                    disabled: mutating,
                    onClick: () => void performDelete(pendingConfirm.targetPath, pendingConfirm.isDirectory),
                    children: mutating ? t("explorer.dialogDeleting") : t("explorer.dialogDeleteConfirm")
                  }
                ) : /* @__PURE__ */ jsx19(
                  "button",
                  {
                    type: "button",
                    className: "ce-btn ce-btn-primary",
                    disabled: mutating,
                    onClick: () => void performRename(
                      pendingConfirm.fromPath,
                      pendingConfirm.toPath,
                      pendingConfirm.isDirectory,
                      true
                    ),
                    children: mutating ? t("explorer.dialogRenaming") : t("explorer.dialogRenameConfirm")
                  }
                )
              ] })
            ]
          }
        )
      }
    ),
    portalRoot
  );
}

// examples/plugins/code-explorer-ide/src/client/file-tree/FileTreeContextMenu.tsx
import { createPortal as createPortal5 } from "react-dom";
import { Fragment as Fragment12, jsx as jsx20, jsxs as jsxs19 } from "react/jsx-runtime";
function FileTreeContextMenu({
  contextMenu,
  portalRoot,
  contextMenuRef,
  sdk,
  actions,
  projectId,
  clipboard,
  gitMap,
  selectedPaths,
  dirCacheRef,
  pinned,
  mutating,
  compareAnchorPath,
  setContextMenu,
  setCompareAnchorPath,
  togglePin,
  startInlineCreate,
  startInlineRename,
  requestDelete,
  requestBatchDelete,
  handleCut,
  handleCopy,
  handlePaste,
  handleDuplicate,
  handleFindInFolder,
  handleRevealInFileManager,
  handleOpenInTerminal,
  handleAddToChat,
  handleBatchAddToChat,
  handleAskAiPrompt,
  handleRunTestInTerminal,
  handleOpenCompare,
  handleCollapseSubfolders,
  handleRefreshFolder
}) {
  const { t } = usePluginI18n();
  return (() => {
    const pasteDestDir = resolvePasteDestinationDir(
      contextMenu.targetPath,
      contextMenu.isDirectory
    );
    const pasteAllowed = canPasteIntoTarget(clipboard, pasteDestDir);
    const terminalAvailable = Boolean(sdk.workbench?.terminal?.isAvailable());
    const hasGitChange = !contextMenu.isRoot && !contextMenu.isDirectory && gitMap.has(contextMenu.targetPath);
    const isTestFile = !contextMenu.isRoot && !contextMenu.isDirectory && isTestFilePath(contextMenu.targetPath);
    const isBatchSelection = !contextMenu.isRoot && selectedPaths.size > 1 && selectedPaths.has(contextMenu.targetPath);
    const batchList = isBatchSelection ? filterMinimalBatchTargets([...selectedPaths]) : [];
    const batchSelectedFiles = batchList.length === 2 ? batchList.filter((itemPath) => {
      const parent = getParentDir(itemPath);
      const entry = (dirCacheRef.current[parent] ?? []).find(
        (e) => e.name === basename(itemPath)
      );
      return !(entry && (entry.isDirectory || entry.kind === "directory"));
    }) : [];
    const modKey = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "\u2318" : "Ctrl+";
    return createPortal5(
      /* @__PURE__ */ jsx20("div", { "data-plugin-id": PLUGIN_ID, className: "ce-portal-layer", children: /* @__PURE__ */ jsxs19(
        "div",
        {
          ref: contextMenuRef,
          className: "ce-context-menu",
          role: "menu",
          "aria-label": t("explorer.menuAria"),
          style: { left: `${contextMenu.x}px`, top: `${contextMenu.y}px` },
          children: [
            isBatchSelection ? /* @__PURE__ */ jsxs19(Fragment12, { children: [
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleBatchAddToChat(batchList),
                  children: [
                    /* @__PURE__ */ jsx20(MessageSquarePlus, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuAddSelectedToChat", { count: batchList.length }) })
                  ]
                }
              ),
              batchSelectedFiles.length === 2 && /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleOpenCompare(batchSelectedFiles[0] ?? "", batchSelectedFiles[1] ?? ""),
                  children: [
                    /* @__PURE__ */ jsx20(ArrowLeftRight, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCompareSelected") })
                  ]
                }
              ),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item ce-context-item--danger",
                  onClick: () => requestBatchDelete(batchList),
                  children: [
                    /* @__PURE__ */ jsx20(Trash, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuDeleteSelected", { count: batchList.length }) })
                  ]
                }
              )
            ] }) : contextMenu.isDirectory ? /* @__PURE__ */ jsxs19(Fragment12, { children: [
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void startInlineCreate("create-file", contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(FilePlusCorner, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuNewFile") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void startInlineCreate("create-dir", contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(FolderPlus, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuNewFolder") })
                  ]
                }
              ),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => handleFindInFolder(contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(FolderSearch, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: contextMenu.isRoot ? t("explorer.menuFindInWorkspace") : t("explorer.menuFindInFolder") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleRevealInFileManager(contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(FolderOpen, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuRevealInFileManager") })
                  ]
                }
              ),
              terminalAvailable && /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleOpenInTerminal(contextMenu.targetPath, true),
                  children: [
                    /* @__PURE__ */ jsx20(Terminal, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuOpenInTerminal") })
                  ]
                }
              ),
              !contextMenu.isRoot && /* @__PURE__ */ jsxs19(Fragment12, { children: [
                /* @__PURE__ */ jsxs19(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    className: "ce-context-item",
                    onClick: () => void handleAddToChat(contextMenu.targetPath, true),
                    children: [
                      /* @__PURE__ */ jsx20(MessageSquarePlus, { size: 13, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx20("span", { children: t("explorer.menuAddToChat") })
                    ]
                  }
                ),
                /* @__PURE__ */ jsxs19(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    className: "ce-context-item",
                    onClick: () => void handleAskAiPrompt([contextMenu.targetPath], "explain-folder"),
                    children: [
                      /* @__PURE__ */ jsx20(Sparkles, { size: 13, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx20("span", { children: t("explorer.menuAskAiExplainFolder") })
                    ]
                  }
                )
              ] })
            ] }) : /* @__PURE__ */ jsxs19(Fragment12, { children: [
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => {
                    actions.openFileSurface(contextMenu.targetPath, void 0, void 0, projectId);
                    setContextMenu(null);
                  },
                  children: [
                    /* @__PURE__ */ jsx20(FileCodeCorner, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuOpen") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => {
                    togglePin(contextMenu.targetPath);
                    setContextMenu(null);
                  },
                  children: [
                    /* @__PURE__ */ jsx20(Pin, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: pinned.includes(contextMenu.targetPath) ? t("explorer.menuUnpinFile") : t("explorer.menuPinFile") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleRevealInFileManager(contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(FolderOpen, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuRevealInFileManager") })
                  ]
                }
              ),
              terminalAvailable && /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleOpenInTerminal(contextMenu.targetPath, false),
                  children: [
                    /* @__PURE__ */ jsx20(Terminal, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuOpenInTerminal") })
                  ]
                }
              ),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              isTestFile && terminalAvailable && /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleRunTestInTerminal(contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(Play, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuRunTestInTerminal") })
                  ]
                }
              ),
              hasGitChange && /* @__PURE__ */ jsxs19(Fragment12, { children: [
                /* @__PURE__ */ jsxs19(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    className: "ce-context-item",
                    onClick: () => {
                      actions.openDiffSurface(contextMenu.targetPath);
                      setContextMenu(null);
                    },
                    children: [
                      /* @__PURE__ */ jsx20(FileDiff, { size: 13, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx20("span", { children: t("explorer.menuOpenChanges") })
                    ]
                  }
                ),
                /* @__PURE__ */ jsxs19(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    className: "ce-context-item",
                    onClick: () => void handleAskAiPrompt([contextMenu.targetPath], "review-changes"),
                    children: [
                      /* @__PURE__ */ jsx20(Sparkles, { size: 13, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx20("span", { children: t("explorer.menuAskAiReviewChanges") })
                    ]
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleAddToChat(contextMenu.targetPath, false),
                  children: [
                    /* @__PURE__ */ jsx20(MessageSquarePlus, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuAddToChat") })
                  ]
                }
              ),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => {
                    setCompareAnchorPath(contextMenu.targetPath);
                    setContextMenu(null);
                    sdk.ui.toast({
                      message: t("explorer.toastSelectedForCompare", {
                        name: basename(contextMenu.targetPath)
                      }),
                      tone: "info",
                      durationMs: 2e3
                    });
                  },
                  children: [
                    /* @__PURE__ */ jsx20(ArrowLeftRight, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuSelectForCompare") })
                  ]
                }
              ),
              compareAnchorPath && compareAnchorPath !== contextMenu.targetPath && /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => void handleOpenCompare(compareAnchorPath, contextMenu.targetPath),
                  children: [
                    /* @__PURE__ */ jsx20(FileDiff, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCompareWithSelected", {
                      name: basename(compareAnchorPath)
                    }) })
                  ]
                }
              )
            ] }),
            isBatchSelection ? null : contextMenu.isRoot ? /* @__PURE__ */ jsxs19(Fragment12, { children: [
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  disabled: !pasteAllowed || mutating,
                  onClick: () => void handlePaste("", true),
                  children: [
                    /* @__PURE__ */ jsx20(ClipboardPaste, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuPaste") }),
                    /* @__PURE__ */ jsx20("span", { className: "ce-context-kbd", children: `${modKey}V` })
                  ]
                }
              ),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => handleCollapseSubfolders(""),
                  children: [
                    /* @__PURE__ */ jsx20(ChevronsDownUp, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCollapseSubfolders") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => handleRefreshFolder(""),
                  children: [
                    /* @__PURE__ */ jsx20(RefreshCw, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuRefreshFolder") })
                  ]
                }
              )
            ] }) : /* @__PURE__ */ jsxs19(Fragment12, { children: [
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => handleCut(contextMenu.targetPath, contextMenu.isDirectory),
                  children: [
                    /* @__PURE__ */ jsx20(Scissors, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCut") }),
                    /* @__PURE__ */ jsx20("span", { className: "ce-context-kbd", children: `${modKey}X` })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => handleCopy(contextMenu.targetPath, contextMenu.isDirectory),
                  children: [
                    /* @__PURE__ */ jsx20(Copy, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCopy") }),
                    /* @__PURE__ */ jsx20("span", { className: "ce-context-kbd", children: `${modKey}C` })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  disabled: !pasteAllowed || mutating,
                  onClick: () => void handlePaste(contextMenu.targetPath, contextMenu.isDirectory),
                  children: [
                    /* @__PURE__ */ jsx20(ClipboardPaste, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuPaste") }),
                    /* @__PURE__ */ jsx20("span", { className: "ce-context-kbd", children: `${modKey}V` })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  disabled: mutating,
                  onClick: () => void handleDuplicate(contextMenu.targetPath, contextMenu.isDirectory),
                  children: [
                    /* @__PURE__ */ jsx20(CopyPlus, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuDuplicate") })
                  ]
                }
              ),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => {
                    void copyText(contextMenu.targetPath).then(
                      () => sdk.ui.toast({
                        message: t("explorer.menuCopiedRelativePath"),
                        tone: "info",
                        durationMs: 1400
                      })
                    ).catch(() => void 0);
                    setContextMenu(null);
                  },
                  children: [
                    /* @__PURE__ */ jsx20(Copy, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCopyRelativePath") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => {
                    void copyText(basename(contextMenu.targetPath)).then(
                      () => sdk.ui.toast({
                        message: t("explorer.menuCopiedName"),
                        tone: "info",
                        durationMs: 1400
                      })
                    ).catch(() => void 0);
                    setContextMenu(null);
                  },
                  children: [
                    /* @__PURE__ */ jsx20(FileType, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCopyName") })
                  ]
                }
              ),
              contextMenu.isDirectory && /* @__PURE__ */ jsxs19(Fragment12, { children: [
                /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
                /* @__PURE__ */ jsxs19(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    className: "ce-context-item",
                    onClick: () => handleCollapseSubfolders(contextMenu.targetPath),
                    children: [
                      /* @__PURE__ */ jsx20(ChevronsDownUp, { size: 13, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx20("span", { children: t("explorer.menuCollapseSubfolders") })
                    ]
                  }
                ),
                /* @__PURE__ */ jsxs19(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    className: "ce-context-item",
                    onClick: () => handleRefreshFolder(contextMenu.targetPath),
                    children: [
                      /* @__PURE__ */ jsx20(RefreshCw, { size: 13, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx20("span", { children: t("explorer.menuRefreshFolder") })
                    ]
                  }
                )
              ] }),
              /* @__PURE__ */ jsx20("div", { className: "ce-context-sep", role: "separator" }),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item",
                  onClick: () => startInlineRename(contextMenu.targetPath, contextMenu.isDirectory),
                  children: [
                    /* @__PURE__ */ jsx20(Pencil, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuRename") }),
                    /* @__PURE__ */ jsx20("span", { className: "ce-context-kbd", children: "F2" })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs19(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  className: "ce-context-item ce-context-item--danger",
                  onClick: () => requestDelete(contextMenu.targetPath, contextMenu.isDirectory),
                  children: [
                    /* @__PURE__ */ jsx20(Trash, { size: 13, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx20("span", { children: t("explorer.menuDelete") }),
                    /* @__PURE__ */ jsx20("span", { className: "ce-context-kbd", children: "Del" })
                  ]
                }
              )
            ] })
          ]
        }
      ) }),
      portalRoot
    );
  })();
}

// examples/plugins/code-explorer-ide/src/client/file-tree/PinnedFilesList.tsx
import { jsx as jsx21, jsxs as jsxs20 } from "react/jsx-runtime";
function PinnedFilesList({
  filteredPinned,
  aiTouchedFiles,
  needle,
  activeFilePath,
  setFilter,
  projectId,
  actions,
  gitMap,
  onTogglePin
}) {
  const { t } = usePluginI18n();
  const togglePin = (filePath) => onTogglePin(filePath);
  return /* @__PURE__ */ jsxs20("div", { className: "ce-list", children: [
    aiTouchedFiles.length > 0 && /* @__PURE__ */ jsxs20("div", { className: "ce-ai-group", children: [
      /* @__PURE__ */ jsxs20("div", { className: "ce-section-header ce-section-header--compact", children: [
        /* @__PURE__ */ jsx21("span", { className: "ce-section-title", children: t("explorer.aiModifiedHeader") }),
        /* @__PURE__ */ jsx21(
          "button",
          {
            type: "button",
            className: "ce-icon-btn ce-icon-btn--sm",
            title: t("explorer.clearAiTouched"),
            "aria-label": t("explorer.clearAiTouched"),
            onClick: () => void actions.clearAiTouchedFiles(projectId),
            children: /* @__PURE__ */ jsx21(X, { size: 11, "aria-hidden": "true" })
          }
        )
      ] }),
      aiTouchedFiles.map((entry) => {
        const base = basename(entry.path);
        const dir = getParentDir(entry.path);
        return /* @__PURE__ */ jsx21(
          "div",
          {
            className: "ce-tree-row",
            "data-active": activeFilePath === entry.path || void 0,
            children: /* @__PURE__ */ jsxs20(
              "button",
              {
                type: "button",
                className: "ce-tree-row-main",
                style: { paddingLeft: "10px" },
                onClick: () => actions.openFileSurface(entry.path, void 0, void 0, projectId),
                title: entry.path,
                children: [
                  /* @__PURE__ */ jsx21(
                    FileCodeCorner,
                    {
                      size: 14,
                      className: `ce-file-icon ${fileAccentClass(base)}`,
                      "aria-hidden": "true"
                    }
                  ),
                  /* @__PURE__ */ jsx21("span", { className: "ce-row-label", children: base }),
                  dir && /* @__PURE__ */ jsx21("span", { className: "ce-pinned-dir", children: dir }),
                  /* @__PURE__ */ jsx21("span", { className: "ce-ai-badge", children: t("explorer.aiBadge") })
                ]
              }
            )
          },
          entry.path
        );
      })
    ] }),
    filteredPinned.length === 0 ? /* @__PURE__ */ jsxs20("div", { className: "ce-empty", children: [
      /* @__PURE__ */ jsx21("span", { children: needle ? t("explorer.noPinnedFilter") : t("explorer.noPinned") }),
      needle && /* @__PURE__ */ jsx21("button", { type: "button", className: "ce-btn ce-empty-reset", onClick: () => setFilter(""), children: t("explorer.clearFilter") })
    ] }) : filteredPinned.map((filePath) => {
      const base = basename(filePath);
      const dir = getParentDir(filePath);
      return /* @__PURE__ */ jsxs20(
        "div",
        {
          className: "ce-tree-row",
          "data-active": activeFilePath === filePath || void 0,
          children: [
            /* @__PURE__ */ jsxs20(
              "button",
              {
                type: "button",
                className: "ce-tree-row-main",
                style: { paddingLeft: "10px" },
                onClick: () => actions.openFileSurface(filePath, void 0, void 0, projectId),
                title: filePath,
                children: [
                  /* @__PURE__ */ jsx21(
                    FileCodeCorner,
                    {
                      size: 14,
                      className: `ce-file-icon ${fileAccentClass(base)}`,
                      "aria-hidden": "true"
                    }
                  ),
                  /* @__PURE__ */ jsx21("span", { className: "ce-row-label", children: base }),
                  dir && /* @__PURE__ */ jsx21("span", { className: "ce-pinned-dir", children: dir })
                ]
              }
            ),
            /* @__PURE__ */ jsx21("span", { className: "ce-row-actions", children: /* @__PURE__ */ jsx21(
              "button",
              {
                type: "button",
                className: "ce-icon-btn ce-icon-btn--sm",
                title: "Unpin",
                "aria-label": `Unpin ${base}`,
                onClick: () => togglePin(filePath),
                children: /* @__PURE__ */ jsx21(X, { size: 11, "aria-hidden": "true" })
              }
            ) })
          ]
        },
        filePath
      );
    })
  ] });
}

// examples/plugins/code-explorer-ide/src/client/file-tree/types.ts
var MAX_DROPPED_FILE_BYTES = 2 * 1024 * 1024;
var TREE_DRAG_MIME = "application/x-atelier-tree-paths";

// examples/plugins/code-explorer-ide/src/client/FileTreeSidebar.tsx
import { Fragment as Fragment13, jsx as jsx22, jsxs as jsxs21 } from "react/jsx-runtime";
function FileTreeSidebar({ projectId, sdk, actions }) {
  const [tab, setTab] = useState13("files");
  const [filter, setFilter] = useState13("");
  const [dirCache, setDirCache] = useState13({});
  const [expanded, setExpanded] = useState13(() => /* @__PURE__ */ new Set([""]));
  const [loadingDirs, setLoadingDirs] = useState13(() => /* @__PURE__ */ new Set());
  const [gitFiles, setGitFiles] = useState13([]);
  const [focusedPath, setFocusedPath] = useState13(null);
  const [inlineEdit, setInlineEdit] = useState13(null);
  const [inlineDraft, setInlineDraft] = useState13("");
  const [inlineError, setInlineError] = useState13("");
  const [contextMenu, setContextMenu] = useState13(null);
  const [clipboard, setClipboard] = useState13(null);
  const [selectedPaths, setSelectedPaths] = useState13(() => /* @__PURE__ */ new Set());
  const [dropTargetDir, setDropTargetDir] = useState13(null);
  const [compareAnchorPath, setCompareAnchorPath] = useState13(null);
  const [compareModal, setCompareModal] = useState13(null);
  const [pendingConfirm, setPendingConfirm] = useState13(null);
  const [confirmError, setConfirmError] = useState13("");
  const [mutating, setMutating] = useState13(false);
  const [error, setError] = useState13("");
  const [outlineFocusSeq, setOutlineFocusSeq] = useState13(0);
  const selectionAnchorRef = useRef11(null);
  const dragPathsRef = useRef11([]);
  const compareReqSeqRef = useRef11(0);
  const compareCloseBtnRef = useRef11(null);
  useEffect13(() => {
    return actions.subscribeFocusOutline(() => {
      setTab("files");
      setOutlineFocusSeq((seq) => seq + 1);
    });
  }, [actions]);
  useEffect13(() => {
    setClipboard(null);
    setSelectedPaths(/* @__PURE__ */ new Set());
    selectionAnchorRef.current = null;
    dragPathsRef.current = [];
    setDropTargetDir(null);
    setCompareAnchorPath(null);
    setCompareModal(null);
  }, [projectId]);
  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const { diagnostics } = actions.useProjectDiagnostics(projectId);
  const { locale, t } = usePluginI18n();
  const editorTabs = actions.useEditorTabs(projectId);
  const workspaceSearch = actions.useWorkspaceSearch(projectId);
  const aiTouchedFiles = actions.useAiTouchedFiles(projectId);
  const aiTouchedSet = useMemo13(
    () => new Set(aiTouchedFiles.map((item) => item.path)),
    [aiTouchedFiles]
  );
  const activeFilePath = editorTabs.state.activePath;
  const rowRefs = useRef11(/* @__PURE__ */ new Map());
  const tabRefs = useRef11({
    files: null,
    pinned: null
  });
  const inlineInputRef = useRef11(null);
  const contextMenuRef = useRef11(null);
  const confirmDialogRef = useRef11(null);
  const confirmCancelRef = useRef11(null);
  const lastTriggerPathRef = useRef11(null);
  const refreshGenRef = useRef11(0);
  const dirCacheRef = useRef11(dirCache);
  dirCacheRef.current = dirCache;
  const treeDiagnostics = useMemo13(() => aggregateDiagnosticsByTreePath(diagnostics), [diagnostics]);
  const gitMap = useMemo13(() => {
    const map = /* @__PURE__ */ new Map();
    for (const f of gitFiles) {
      if (f?.path) map.set(normalizeTreePath(f.path), f);
    }
    return map;
  }, [gitFiles]);
  const dirtyDirs = useMemo13(() => {
    const set = /* @__PURE__ */ new Set();
    for (const f of gitFiles) {
      const parts = normalizeTreePath(String(f?.path || "")).split("/");
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join("/"));
      }
    }
    return set;
  }, [gitFiles]);
  const visibleNodes = useMemo13(
    () => flattenVisibleTree(dirCache, expanded, filter),
    [dirCache, expanded, filter]
  );
  const visibleNodeByPath = useMemo13(() => {
    const map = /* @__PURE__ */ new Map();
    for (const node of visibleNodes) {
      map.set(node.path, node);
    }
    return map;
  }, [visibleNodes]);
  const focusTreeRow = useCallback9((targetPath) => {
    if (!targetPath) return;
    setFocusedPath(targetPath);
    requestAnimationFrame(() => {
      const el = rowRefs.current.get(targetPath);
      if (el) {
        el.focus();
        el.scrollIntoView?.({ block: "nearest" });
      }
    });
  }, []);
  const fetchDir = useCallback9(
    async (dirPath) => {
      const gen = refreshGenRef.current;
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      try {
        const res = await sdk.worker.call(
          "fs.listDir",
          { dir: dirPath },
          { projectId }
        );
        if (refreshGenRef.current !== gen) return [];
        const entries = Array.isArray(res?.entries) ? res.entries : [];
        setDirCache((prev) => ({ ...prev, [dirPath]: entries }));
        setError("");
        return entries;
      } catch (err) {
        if (refreshGenRef.current === gen) {
          setError(err instanceof Error ? err.message : String(err));
        }
        return [];
      } finally {
        if (refreshGenRef.current === gen) {
          setLoadingDirs((prev) => {
            const next = new Set(prev);
            next.delete(dirPath);
            return next;
          });
        }
      }
    },
    [projectId, sdk]
  );
  const refreshGit = useCallback9(async () => {
    const gen = refreshGenRef.current;
    try {
      const status = await sdk.worker.call("git.status", {}, { projectId });
      if (refreshGenRef.current !== gen) return;
      setGitFiles(Array.isArray(status?.files) ? status.files : []);
    } catch {
      if (refreshGenRef.current === gen) {
        setGitFiles([]);
      }
    }
  }, [projectId, sdk]);
  const refreshAll = useCallback9(() => {
    refreshGenRef.current += 1;
    setDirCache({});
    setGitFiles([]);
    setError("");
    setLoadingDirs(/* @__PURE__ */ new Set());
    setExpanded(/* @__PURE__ */ new Set([""]));
    setInlineEdit(null);
    setContextMenu(null);
    setPendingConfirm(null);
    setConfirmError("");
    setMutating(false);
    void fetchDir("");
    void refreshGit();
  }, [fetchDir, refreshGit]);
  useEffect13(() => {
    refreshAll();
    let unsubEvent = null;
    let alive = true;
    void sdk.worker.onEvent(
      (evt) => {
        if (evt?.event === "run.completed") void refreshGit();
      },
      { projectId }
    ).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, refreshAll, refreshGit, sdk]);
  useEffect13(() => {
    if (!inlineEdit) return;
    requestAnimationFrame(() => {
      const input = inlineInputRef.current;
      if (!input) return;
      input.focus();
      if (inlineEdit.mode === "rename" && !inlineEdit.isDirectory) {
        const dotIdx = inlineEdit.originalName.lastIndexOf(".");
        if (dotIdx > 0) {
          input.setSelectionRange(0, dotIdx);
          return;
        }
      }
      input.select();
    });
  }, [inlineEdit]);
  useEffect13(() => {
    if (!pendingConfirm) return;
    requestAnimationFrame(() => {
      confirmCancelRef.current?.focus();
    });
  }, [pendingConfirm]);
  useLayoutEffect2(() => {
    if (!contextMenu || !contextMenuRef.current || typeof window === "undefined") return;
    const el = contextMenuRef.current;
    el.style.maxHeight = `${Math.max(120, window.innerHeight - 16)}px`;
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const clampedX = Math.max(8, Math.min(contextMenu.x, maxX));
    const clampedY = Math.max(8, Math.min(contextMenu.y, maxY));
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
  }, [contextMenu]);
  useEffect13(() => {
    if (!contextMenu) return;
    const rafId = window.requestAnimationFrame(() => {
      const firstItem = contextMenuRef.current?.querySelector('[role="menuitem"]');
      firstItem?.focus({ preventScroll: true });
    });
    const closeMenu = (restoreFocus) => {
      setContextMenu(null);
      if (restoreFocus && lastTriggerPathRef.current) {
        focusTreeRow(lastTriggerPathRef.current);
      }
    };
    const onPointerDown = (event) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target)) {
        closeMenu(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
        const items = Array.from(
          contextMenuRef.current?.querySelectorAll(
            '[role="menuitem"]:not([disabled])'
          ) ?? []
        );
        if (items.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const activeIdx = items.indexOf(document.activeElement);
        let nextIdx = 0;
        if (event.key === "Home") nextIdx = 0;
        else if (event.key === "End") nextIdx = items.length - 1;
        else if (event.key === "ArrowDown")
          nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        else nextIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    const onViewportChange = () => closeMenu(false);
    const onScroll = (event) => {
      const target = event.target;
      if (target instanceof Node && contextMenuRef.current?.contains(target)) return;
      if (target instanceof HTMLElement && contextMenu.targetPath) {
        const rowEl = rowRefs.current.get(contextMenu.targetPath);
        if (rowEl && !target.contains(rowEl)) return;
      }
      closeMenu(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [contextMenu, focusTreeRow]);
  const toggleFolder = useCallback9(
    (dirPath) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(dirPath)) {
          next.delete(dirPath);
        } else {
          next.add(dirPath);
          if (!dirCacheRef.current[dirPath]) {
            void fetchDir(dirPath);
          }
        }
        return next;
      });
    },
    [fetchDir]
  );
  const expandFolder = useCallback9(
    async (dirPath) => {
      setExpanded((prev) => {
        if (prev.has(dirPath)) return prev;
        const next = new Set(prev);
        next.add(dirPath);
        return next;
      });
      if (!dirCacheRef.current[dirPath]) {
        await fetchDir(dirPath);
      }
    },
    [fetchDir]
  );
  const collapseFolder = useCallback9((dirPath) => {
    setExpanded((prev) => {
      if (!prev.has(dirPath)) return prev;
      const next = new Set(prev);
      next.delete(dirPath);
      return next;
    });
  }, []);
  const resolveCreationTargetDir = useCallback9(() => {
    const anchor = focusedPath || activeFilePath;
    if (!anchor) return "";
    const node = visibleNodeByPath.get(anchor);
    if (node) {
      return node.isDirectory ? node.path : node.parentPath;
    }
    return getParentDir(anchor);
  }, [activeFilePath, focusedPath, visibleNodeByPath]);
  const startInlineCreate = useCallback9(
    async (mode, explicitParentDir) => {
      const parentDir = explicitParentDir !== void 0 ? explicitParentDir : resolveCreationTargetDir();
      setTab("files");
      setContextMenu(null);
      setInlineError("");
      setInlineDraft("");
      if (parentDir) {
        await expandFolder(parentDir);
      } else if (!dirCacheRef.current[""]) {
        await fetchDir("");
      }
      setInlineEdit({ mode, parentDir });
    },
    [expandFolder, fetchDir, resolveCreationTargetDir]
  );
  const startInlineRename = useCallback9((targetPath, isDirectory) => {
    setContextMenu(null);
    setInlineError("");
    const originalName = basename(targetPath);
    setInlineDraft(originalName);
    setInlineEdit({
      mode: "rename",
      targetPath,
      isDirectory,
      originalName
    });
  }, []);
  const requestDelete = useCallback9(
    (targetPath, isDirectory) => {
      setContextMenu(null);
      setInlineEdit(null);
      lastTriggerPathRef.current = targetPath;
      const dirtyTabs = editorTabs.findDirtyByPrefix(targetPath);
      setConfirmError("");
      setPendingConfirm({
        kind: "delete",
        targetPath,
        isDirectory,
        dirtyPaths: dirtyTabs.map((t2) => t2.path)
      });
    },
    [editorTabs]
  );
  const performRename = useCallback9(
    async (fromPath, toPath, isDirectory, fromConfirmDialog = false) => {
      const gen = refreshGenRef.current;
      setMutating(true);
      try {
        await sdk.worker.call("fs.rename", { fromPath, toPath }, { projectId });
        if (refreshGenRef.current !== gen) return;
        editorTabs.renamePath(fromPath, toPath);
        actions.renamePinnedPath(projectId, fromPath, toPath);
        const parentDir = getParentDir(fromPath);
        const prefix = `${fromPath}/`;
        setExpanded((prev) => {
          const next = /* @__PURE__ */ new Set();
          for (const dir of prev) {
            if (dir === fromPath) next.add(toPath);
            else if (dir.startsWith(prefix)) next.add(`${toPath}/${dir.slice(prefix.length)}`);
            else next.add(dir);
          }
          return next;
        });
        setDirCache((prev) => {
          const next = {};
          for (const [key, val] of Object.entries(prev)) {
            if (key === fromPath) next[toPath] = val;
            else if (key.startsWith(prefix)) next[`${toPath}/${key.slice(prefix.length)}`] = val;
            else next[key] = val;
          }
          return next;
        });
        await fetchDir(parentDir);
        if (refreshGenRef.current !== gen) return;
        if (isDirectory) {
          void fetchDir(toPath);
        }
        void refreshGit();
        setInlineEdit(null);
        setPendingConfirm(null);
        setConfirmError("");
        focusTreeRow(toPath);
        sdk.ui.toast({
          message: t("explorer.toastRenamed", { name: basename(toPath) }),
          tone: "info",
          durationMs: 1800
        });
      } catch (err) {
        if (refreshGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        if (fromConfirmDialog) setConfirmError(message);
        else setInlineError(message);
        sdk.ui.toast({ message, tone: "error", durationMs: 3200 });
      } finally {
        if (refreshGenRef.current === gen) {
          setMutating(false);
        }
      }
    },
    [actions, editorTabs, fetchDir, focusTreeRow, projectId, refreshGit, sdk, t]
  );
  const performDelete = useCallback9(
    async (targetPath, isDirectory) => {
      const gen = refreshGenRef.current;
      setMutating(true);
      try {
        await sdk.worker.call(
          "fs.delete",
          {
            path: targetPath,
            recursive: isDirectory
          },
          { projectId }
        );
        if (refreshGenRef.current !== gen) return;
        editorTabs.closeByPrefix(targetPath);
        actions.removePinnedByPrefix(projectId, targetPath);
        const parentDir = getParentDir(targetPath);
        const prefix = `${targetPath}/`;
        setExpanded((prev) => {
          const next = /* @__PURE__ */ new Set();
          for (const dir of prev) {
            if (dir !== targetPath && !dir.startsWith(prefix)) next.add(dir);
          }
          return next;
        });
        setDirCache((prev) => {
          const next = {};
          for (const [key, val] of Object.entries(prev)) {
            if (key !== targetPath && !key.startsWith(prefix)) next[key] = val;
          }
          return next;
        });
        await fetchDir(parentDir);
        if (refreshGenRef.current !== gen) return;
        void refreshGit();
        setPendingConfirm(null);
        setConfirmError("");
        if (parentDir) focusTreeRow(parentDir);
        else setFocusedPath(null);
        sdk.ui.toast({
          message: t("explorer.toastDeleted", { name: basename(targetPath) }),
          tone: "info",
          durationMs: 1800
        });
      } catch (err) {
        if (refreshGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        setConfirmError(message);
        sdk.ui.toast({ message, tone: "error", durationMs: 3200 });
      } finally {
        if (refreshGenRef.current === gen) {
          setMutating(false);
        }
      }
    },
    [actions, editorTabs, fetchDir, projectId, refreshGit, sdk, t]
  );
  const submitInlineEdit = useCallback9(async () => {
    if (!inlineEdit || mutating) return;
    const validation = validateEntryName(inlineDraft);
    if (!validation.ok) {
      setInlineError(validation.error);
      return;
    }
    if (inlineEdit.mode === "rename") {
      if (validation.name === inlineEdit.originalName) {
        setInlineEdit(null);
        focusTreeRow(inlineEdit.targetPath);
        return;
      }
      const parentDir = getParentDir(inlineEdit.targetPath);
      const toPath = parentDir ? `${parentDir}/${validation.name}` : validation.name;
      const dirtyTabs = editorTabs.findDirtyByPrefix(inlineEdit.targetPath);
      if (dirtyTabs.length > 0) {
        setInlineEdit(null);
        lastTriggerPathRef.current = inlineEdit.targetPath;
        setConfirmError("");
        setPendingConfirm({
          kind: "rename-dirty",
          fromPath: inlineEdit.targetPath,
          toPath,
          isDirectory: inlineEdit.isDirectory,
          dirtyPaths: dirtyTabs.map((t2) => t2.path)
        });
        return;
      }
      await performRename(inlineEdit.targetPath, toPath, inlineEdit.isDirectory);
      return;
    }
    const targetPath = inlineEdit.parentDir ? `${inlineEdit.parentDir}/${validation.name}` : validation.name;
    const gen = refreshGenRef.current;
    setMutating(true);
    try {
      if (inlineEdit.mode === "create-file") {
        const res = await sdk.worker.call(
          "fs.createFile",
          {
            path: targetPath,
            content: ""
          },
          { projectId }
        );
        if (refreshGenRef.current !== gen) return;
        await fetchDir(inlineEdit.parentDir);
        if (refreshGenRef.current !== gen) return;
        void refreshGit();
        setInlineEdit(null);
        focusTreeRow(res.path);
        actions.openFileSurface(res.path, void 0, void 0, projectId);
        sdk.ui.toast({
          message: `Created ${basename(res.path)}`,
          tone: "info",
          durationMs: 1800
        });
      } else {
        const res = await sdk.worker.call(
          "fs.createDir",
          {
            path: targetPath
          },
          { projectId }
        );
        if (refreshGenRef.current !== gen) return;
        await fetchDir(inlineEdit.parentDir);
        if (refreshGenRef.current !== gen) return;
        await expandFolder(res.path);
        if (refreshGenRef.current !== gen) return;
        void refreshGit();
        setInlineEdit(null);
        focusTreeRow(res.path);
        sdk.ui.toast({
          message: `Created folder ${basename(res.path)}`,
          tone: "info",
          durationMs: 1800
        });
      }
    } catch (err) {
      if (refreshGenRef.current !== gen) return;
      const message = err instanceof Error ? err.message : String(err);
      setInlineError(message);
    } finally {
      if (refreshGenRef.current === gen) {
        setMutating(false);
      }
    }
  }, [
    actions,
    editorTabs,
    expandFolder,
    fetchDir,
    focusTreeRow,
    inlineDraft,
    inlineEdit,
    mutating,
    performRename,
    projectId,
    refreshGit,
    sdk
  ]);
  const revealPathInTree = useCallback9(
    async (targetPath) => {
      const clean = normalizeTreePath(targetPath);
      if (!clean) return;
      setTab("files");
      setFilter("");
      const ancestors = getAncestorDirs(clean);
      for (const dir of ancestors) {
        if (!dirCacheRef.current[dir]) {
          await fetchDir(dir);
        }
      }
      setExpanded((prev) => {
        const next = new Set(prev);
        for (const dir of ancestors) next.add(dir);
        return next;
      });
      setSelectedPaths(/* @__PURE__ */ new Set([clean]));
      selectionAnchorRef.current = clean;
      focusTreeRow(clean);
    },
    [fetchDir, focusTreeRow]
  );
  const handleRevealActiveFile = useCallback9(async () => {
    if (!activeFilePath) return;
    await revealPathInTree(activeFilePath);
  }, [activeFilePath, revealPathInTree]);
  useEffect13(() => {
    return actions.subscribeRevealInExplorer((targetPath) => {
      void revealPathInTree(targetPath);
    });
  }, [actions, revealPathInTree]);
  const handleBatchAddToChat = useCallback9(
    async (paths) => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(paths).map((p) => normalizeTreePath(p)).filter((p) => p.length > 0);
      if (minimal.length === 0 || !sdk.workbench?.chat?.insertToComposer) return;
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: minimal,
        focus: true
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t("explorer.toastBatchAddedToChat", { count: minimal.length }),
          tone: "info",
          durationMs: 1800
        });
      } else {
        sdk.ui.toast({
          message: result.message || "Unable to add paths to chat.",
          tone: "error",
          durationMs: 2400
        });
      }
    },
    [sdk, t]
  );
  const handleAskAiPrompt = useCallback9(
    async (paths, kind) => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(paths).map((p) => normalizeTreePath(p)).filter((p) => p.length > 0);
      if (minimal.length === 0 || !sdk.workbench?.chat?.insertToComposer) return;
      const promptText = buildBatchChatPromptInstruction(kind, locale);
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: minimal,
        text: promptText,
        mode: "append",
        focus: true
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t("explorer.toastAiPromptInserted"),
          tone: "info",
          durationMs: 1800
        });
      } else {
        sdk.ui.toast({
          message: result.message || "Unable to insert prompt into chat.",
          tone: "error",
          durationMs: 2400
        });
      }
    },
    [locale, sdk, t]
  );
  const handleRunTestInTerminal = useCallback9(
    async (targetPath) => {
      setContextMenu(null);
      const command = buildRunTestCommand(targetPath);
      if (!command) return;
      if (!sdk.workbench?.terminal?.isAvailable()) {
        sdk.ui.toast({
          message: t("explorer.toastTerminalUnavailable"),
          tone: "info",
          durationMs: 2400
        });
        return;
      }
      const result = await sdk.workbench.terminal.runInTab({
        command,
        title: `Test: ${basename(targetPath)}`,
        reuseByTitle: true,
        focus: true
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t("explorer.toastTestStarted", { name: basename(targetPath) }),
          tone: "info",
          durationMs: 1800
        });
      } else {
        sdk.ui.toast({
          message: result.message || t("explorer.toastTerminalUnavailable"),
          tone: "error",
          durationMs: 2800
        });
      }
    },
    [sdk, t]
  );
  const handleOpenCompare = useCallback9(
    async (leftPath, rightPath) => {
      setContextMenu(null);
      const seq = ++compareReqSeqRef.current;
      setCompareModal({
        leftPath,
        rightPath,
        loading: true,
        diff: "",
        additions: 0,
        deletions: 0,
        identical: false,
        error: ""
      });
      try {
        const [leftRes, rightRes] = await Promise.all([
          sdk.worker.call("fs.readFile", { path: leftPath }, { projectId }),
          sdk.worker.call("fs.readFile", { path: rightPath }, { projectId })
        ]);
        if (compareReqSeqRef.current !== seq) return;
        const leftContent = typeof leftRes?.content === "string" ? leftRes.content : "";
        const rightContent = typeof rightRes?.content === "string" ? rightRes.content : "";
        const computed = buildUnifiedFileDiff(leftPath, leftContent, rightPath, rightContent);
        setCompareModal({
          leftPath,
          rightPath,
          loading: false,
          diff: computed.diff,
          additions: computed.additions,
          deletions: computed.deletions,
          identical: computed.identical,
          error: ""
        });
      } catch (err) {
        if (compareReqSeqRef.current !== seq) return;
        const message = err instanceof Error ? err.message : String(err);
        setCompareModal({
          leftPath,
          rightPath,
          loading: false,
          diff: "",
          additions: 0,
          deletions: 0,
          identical: false,
          error: message
        });
      }
    },
    [projectId, sdk]
  );
  const isCompareModalOpen = Boolean(compareModal);
  useEffect13(() => {
    if (!isCompareModalOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      compareCloseBtnRef.current?.focus();
    });
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setCompareModal(null);
        if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isCompareModalOpen, focusTreeRow]);
  const requestBatchDelete = useCallback9(
    (rawPaths) => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(rawPaths);
      if (minimal.length === 0) return;
      const targets = minimal.map((targetPath) => {
        const parent = getParentDir(targetPath);
        const name = basename(targetPath);
        const entry = (dirCacheRef.current[parent] ?? []).find((e) => e.name === name);
        const isDir = Boolean(entry && (entry.isDirectory || entry.kind === "directory"));
        return { path: targetPath, isDirectory: isDir };
      });
      const dirtySet = /* @__PURE__ */ new Set();
      for (const item of targets) {
        for (const tab2 of editorTabs.findDirtyByPrefix(item.path)) {
          dirtySet.add(tab2.path);
        }
      }
      setConfirmError("");
      setPendingConfirm({
        kind: "delete-batch",
        targets,
        dirtyPaths: [...dirtySet]
      });
    },
    [editorTabs]
  );
  const performBatchDelete = useCallback9(
    async (targets) => {
      if (targets.length === 0) return;
      const gen = refreshGenRef.current;
      setMutating(true);
      setConfirmError("");
      const parentsToRefresh = /* @__PURE__ */ new Set();
      let deletedCount = 0;
      try {
        for (const target of targets) {
          await sdk.worker.call(
            "fs.delete",
            { path: target.path, recursive: target.isDirectory },
            { projectId }
          );
          if (refreshGenRef.current !== gen) return;
          deletedCount += 1;
          parentsToRefresh.add(getParentDir(target.path));
          editorTabs.closeByPrefix(target.path);
          actions.removePinnedByPrefix(projectId, target.path);
        }
        setSelectedPaths(/* @__PURE__ */ new Set());
        selectionAnchorRef.current = null;
        setPendingConfirm(null);
        setConfirmError("");
        sdk.ui.toast({
          message: t("explorer.toastBatchDeleted", { count: deletedCount }),
          tone: "info",
          durationMs: 2e3
        });
      } catch (err) {
        if (refreshGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        setConfirmError(message);
        sdk.ui.toast({ message, tone: "error", durationMs: 3200 });
      } finally {
        if (refreshGenRef.current === gen) {
          if (deletedCount > 0) {
            for (const parent of parentsToRefresh) {
              await fetchDir(parent);
              if (refreshGenRef.current !== gen) break;
            }
            if (refreshGenRef.current === gen) {
              void refreshGit();
            }
          }
          if (refreshGenRef.current === gen) {
            setMutating(false);
          }
        }
      }
    },
    [actions, editorTabs, fetchDir, projectId, refreshGit, sdk, t]
  );
  const handleDropOnDir = useCallback9(
    async (event, targetDir) => {
      event.preventDefault();
      event.stopPropagation();
      setDropTargetDir(null);
      if (mutating) return;
      const cleanDest = normalizeTreePath(targetDir);
      let internalSources = dragPathsRef.current;
      if (internalSources.length === 0) {
        const rawJson = event.dataTransfer.getData(TREE_DRAG_MIME);
        if (rawJson) {
          try {
            const parsed = JSON.parse(rawJson);
            if (Array.isArray(parsed)) {
              internalSources = parsed.filter((x) => typeof x === "string");
            }
          } catch {
          }
        }
      }
      dragPathsRef.current = [];
      if (internalSources.length > 0) {
        if (!canDropTreeNodes(internalSources, cleanDest)) return;
        const minimal = filterMinimalBatchTargets(internalSources).filter(
          (src) => getParentDir(src) !== cleanDest
        );
        if (minimal.length === 0) return;
        const gen2 = refreshGenRef.current;
        setMutating(true);
        const dirsToRefresh = /* @__PURE__ */ new Set([cleanDest]);
        let movedCount = 0;
        try {
          for (const src of minimal) {
            const toPath = cleanDest ? `${cleanDest}/${basename(src)}` : basename(src);
            await sdk.worker.call(
              "fs.rename",
              { fromPath: src, toPath },
              { projectId }
            );
            if (refreshGenRef.current !== gen2) return;
            movedCount += 1;
            dirsToRefresh.add(getParentDir(src));
            editorTabs.renamePath(src, toPath);
            actions.renamePinnedPath(projectId, src, toPath);
          }
          setSelectedPaths(/* @__PURE__ */ new Set());
          selectionAnchorRef.current = null;
          sdk.ui.toast({
            message: t("explorer.toastBatchMoved", {
              count: movedCount,
              dest: cleanDest || "/"
            }),
            tone: "info",
            durationMs: 2e3
          });
        } catch (err) {
          if (refreshGenRef.current !== gen2) return;
          sdk.ui.toast({
            message: err instanceof Error ? err.message : String(err),
            tone: "error",
            durationMs: 3200
          });
        } finally {
          if (refreshGenRef.current === gen2) {
            if (movedCount > 0) {
              if (cleanDest) {
                setExpanded((prev) => {
                  const next = new Set(prev);
                  next.add(cleanDest);
                  return next;
                });
              }
              for (const dir of dirsToRefresh) {
                await fetchDir(dir);
                if (refreshGenRef.current !== gen2) break;
              }
              if (refreshGenRef.current === gen2) {
                void refreshGit();
              }
            }
            if (refreshGenRef.current === gen2) {
              setMutating(false);
            }
          }
        }
        return;
      }
      const droppedFiles = Array.from(event.dataTransfer.files ?? []);
      if (droppedFiles.length === 0) return;
      const gen = refreshGenRef.current;
      setMutating(true);
      let uploaded = 0;
      let skipped = 0;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      try {
        for (const file of droppedFiles) {
          if (!file.name || file.size > MAX_DROPPED_FILE_BYTES) {
            skipped += 1;
            continue;
          }
          const validation = validateEntryName(file.name);
          if (!validation.ok) {
            skipped += 1;
            continue;
          }
          let content;
          try {
            const buf = await file.arrayBuffer();
            content = decoder.decode(buf);
          } catch {
            skipped += 1;
            continue;
          }
          if (content.includes("\0")) {
            skipped += 1;
            continue;
          }
          const destPath = cleanDest ? `${cleanDest}/${validation.name}` : validation.name;
          try {
            await sdk.worker.call(
              "fs.createFile",
              { path: destPath, content },
              { projectId }
            );
            if (refreshGenRef.current !== gen) return;
            uploaded += 1;
          } catch {
            skipped += 1;
          }
        }
      } finally {
        if (refreshGenRef.current === gen) {
          if (uploaded > 0) {
            if (cleanDest) {
              setExpanded((prev) => {
                const next = new Set(prev);
                next.add(cleanDest);
                return next;
              });
            }
            await fetchDir(cleanDest);
            if (refreshGenRef.current === gen) {
              void refreshGit();
              sdk.ui.toast({
                message: t("explorer.toastUploadedFiles", {
                  count: uploaded,
                  dest: cleanDest || "/"
                }),
                tone: "info",
                durationMs: 2200
              });
            }
          }
          if (skipped > 0 && refreshGenRef.current === gen) {
            sdk.ui.toast({
              message: t("explorer.toastUploadSkipped", { count: skipped }),
              tone: "warning",
              durationMs: 2800
            });
          }
          setMutating(false);
        }
      }
    },
    [actions, editorTabs, fetchDir, mutating, projectId, refreshGit, sdk, t]
  );
  const handleFindInFolder = useCallback9(
    (dirPath) => {
      workspaceSearch.setIncludePattern(buildFolderIncludeGlob(dirPath));
      actions.openSearchSurface();
      setContextMenu(null);
    },
    [actions, workspaceSearch]
  );
  const handleRevealInFileManager = useCallback9(
    async (targetPath) => {
      setContextMenu(null);
      try {
        await sdk.worker.call("fs.reveal", { path: targetPath }, { projectId });
      } catch (err) {
        const message = err instanceof Error ? err.message : t("explorer.toastRevealFailed");
        sdk.ui.toast({
          message: message || t("explorer.toastRevealFailed"),
          tone: "error",
          durationMs: 2800
        });
      }
    },
    [projectId, sdk, t]
  );
  const handleOpenInTerminal = useCallback9(
    async (targetPath, isDirectory) => {
      setContextMenu(null);
      if (!sdk.workbench?.terminal?.isAvailable()) {
        sdk.ui.toast({
          message: t("explorer.toastTerminalUnavailable"),
          tone: "info",
          durationMs: 2400
        });
        return;
      }
      const cwdRelative = resolvePasteDestinationDir(targetPath, isDirectory);
      const result = await sdk.workbench.terminal.runInTab({
        command: "pwd",
        cwdRelative: cwdRelative || void 0,
        title: cwdRelative ? basename(cwdRelative) : "Terminal",
        focus: true
      });
      if (!result.ok) {
        sdk.ui.toast({
          message: result.message || t("explorer.toastTerminalUnavailable"),
          tone: "error",
          durationMs: 2800
        });
      }
    },
    [sdk, t]
  );
  const handleAddToChat = useCallback9(
    async (targetPath, _isDirectory) => {
      setContextMenu(null);
      const cleanPath = normalizeTreePath(targetPath);
      if (!cleanPath || !sdk.workbench?.chat?.insertToComposer) return;
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: [cleanPath],
        focus: true
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t("explorer.toastAddedToChat", { name: basename(targetPath) }),
          tone: "info",
          durationMs: 1600
        });
      } else {
        sdk.ui.toast({
          message: result.message || "Unable to add path to chat.",
          tone: "error",
          durationMs: 2400
        });
      }
    },
    [sdk, t]
  );
  const handleCut = useCallback9(
    (targetPath, isDirectory) => {
      const clean = normalizeTreePath(targetPath);
      if (!clean) return;
      setClipboard({ path: clean, mode: "cut", isDirectory });
      setContextMenu(null);
      sdk.ui.toast({
        message: t("explorer.toastCut", { name: basename(clean) }),
        tone: "info",
        durationMs: 1800
      });
    },
    [sdk, t]
  );
  const handleCopy = useCallback9(
    (targetPath, isDirectory) => {
      const clean = normalizeTreePath(targetPath);
      if (!clean) return;
      setClipboard({ path: clean, mode: "copy", isDirectory });
      setContextMenu(null);
      sdk.ui.toast({
        message: t("explorer.toastCopied", { name: basename(clean) }),
        tone: "info",
        durationMs: 1400
      });
    },
    [sdk, t]
  );
  const resolveUniqueDestPath = useCallback9(
    async (destDir, sourceName, isDirectory, allowOriginal) => {
      const listing = await sdk.worker.call(
        "fs.listDir",
        { dir: destDir },
        { projectId }
      );
      const existingNames = new Set(
        (Array.isArray(listing?.entries) ? listing.entries : []).map((entry) => entry.name)
      );
      const finalName = allowOriginal && !existingNames.has(sourceName) ? sourceName : buildDuplicateName(sourceName, existingNames, isDirectory);
      return destDir ? `${destDir}/${finalName}` : finalName;
    },
    [projectId, sdk]
  );
  const handlePaste = useCallback9(
    async (targetPath, isDirectory) => {
      setContextMenu(null);
      const destDir = resolvePasteDestinationDir(targetPath, isDirectory);
      if (!clipboard || !canPasteIntoTarget(clipboard, destDir) || mutating) return;
      setMutating(true);
      try {
        const sourceName = basename(clipboard.path);
        const destPath = await resolveUniqueDestPath(
          destDir,
          sourceName,
          clipboard.isDirectory,
          true
        );
        if (clipboard.mode === "cut") {
          await sdk.worker.call(
            "fs.rename",
            { fromPath: clipboard.path, toPath: destPath },
            { projectId }
          );
          editorTabs.renamePath(clipboard.path, destPath);
          actions.renamePinnedPath(projectId, clipboard.path, destPath);
          const sourceParent = getParentDir(clipboard.path);
          setClipboard(null);
          await Promise.all([fetchDir(sourceParent), fetchDir(destDir), refreshGit()]);
          sdk.ui.toast({
            message: t("explorer.toastMoved", { path: destPath }),
            tone: "success",
            durationMs: 2e3
          });
        } else {
          await sdk.worker.call(
            "fs.copy",
            { fromPath: clipboard.path, toPath: destPath },
            { projectId }
          );
          await Promise.all([fetchDir(destDir), refreshGit()]);
          sdk.ui.toast({
            message: t("explorer.toastPasted", { name: basename(destPath) }),
            tone: "success",
            durationMs: 2e3
          });
        }
        if (destDir) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(destDir);
            return next;
          });
        }
        focusTreeRow(destPath);
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : "Paste failed.",
          tone: "error",
          durationMs: 2800
        });
      } finally {
        setMutating(false);
      }
    },
    [
      actions,
      clipboard,
      editorTabs,
      focusTreeRow,
      fetchDir,
      refreshGit,
      mutating,
      projectId,
      resolveUniqueDestPath,
      sdk,
      t
    ]
  );
  const handleDuplicate = useCallback9(
    async (targetPath, isDirectory) => {
      setContextMenu(null);
      const clean = normalizeTreePath(targetPath);
      if (!clean || mutating) return;
      setMutating(true);
      try {
        const parentDir = getParentDir(clean);
        const destPath = await resolveUniqueDestPath(
          parentDir,
          basename(clean),
          isDirectory,
          false
        );
        await sdk.worker.call(
          "fs.copy",
          { fromPath: clean, toPath: destPath },
          { projectId }
        );
        await Promise.all([fetchDir(parentDir), refreshGit()]);
        sdk.ui.toast({
          message: t("explorer.toastDuplicated", { name: basename(destPath) }),
          tone: "success",
          durationMs: 2e3
        });
        focusTreeRow(destPath);
        if (!isDirectory) {
          actions.openFileSurface(destPath, void 0, void 0, projectId);
        }
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : "Duplicate failed.",
          tone: "error",
          durationMs: 2800
        });
      } finally {
        setMutating(false);
      }
    },
    [
      actions,
      focusTreeRow,
      fetchDir,
      refreshGit,
      mutating,
      projectId,
      resolveUniqueDestPath,
      sdk,
      t
    ]
  );
  const handleCollapseSubfolders = useCallback9((dirPath) => {
    const clean = normalizeTreePath(dirPath);
    setContextMenu(null);
    setExpanded((prev) => {
      const next = /* @__PURE__ */ new Set();
      for (const item of prev) {
        if (clean) {
          if (item === clean || item.startsWith(`${clean}/`)) continue;
        } else if (item !== "") {
          continue;
        }
        next.add(item);
      }
      next.add("");
      return next;
    });
  }, []);
  const handleRefreshFolder = useCallback9(
    (dirPath) => {
      setContextMenu(null);
      void Promise.all([fetchDir(normalizeTreePath(dirPath)), refreshGit()]);
    },
    [fetchDir, refreshGit]
  );
  const handleCollapseAll = useCallback9(() => {
    setExpanded(/* @__PURE__ */ new Set([""]));
    setFocusedPath(null);
  }, []);
  const handleTreeKeyDown = useCallback9(
    (event) => {
      if (inlineEdit || pendingConfirm || contextMenu) return;
      if (event.target?.tagName === "INPUT") return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && focusedPath) {
        const lowerKey = event.key.toLowerCase();
        const focusedNode = visibleNodeByPath.get(focusedPath);
        if (focusedNode && lowerKey === "x") {
          event.preventDefault();
          handleCut(focusedNode.path, focusedNode.isDirectory);
          return;
        }
        if (focusedNode && lowerKey === "c") {
          event.preventDefault();
          handleCopy(focusedNode.path, focusedNode.isDirectory);
          return;
        }
        if (focusedNode && lowerKey === "v") {
          const destDir = resolvePasteDestinationDir(focusedNode.path, focusedNode.isDirectory);
          if (canPasteIntoTarget(clipboard, destDir)) {
            event.preventDefault();
            void handlePaste(focusedNode.path, focusedNode.isDirectory);
          }
          return;
        }
      }
      const action = resolveTreeKeyAction(visibleNodes, focusedPath, event.key);
      if (action.type === "noop") return;
      event.preventDefault();
      if (action.type === "focus") {
        focusTreeRow(action.path);
      } else if (action.type === "expand") {
        void expandFolder(action.path);
      } else if (action.type === "collapse") {
        collapseFolder(action.path);
      } else if (action.type === "toggle") {
        toggleFolder(action.path);
      } else if (action.type === "open") {
        actions.openFileSurface(action.path, void 0, void 0, projectId);
      } else if (action.type === "rename") {
        const node = visibleNodeByPath.get(action.path);
        if (node) startInlineRename(node.path, node.isDirectory);
      } else if (action.type === "delete") {
        const node = visibleNodeByPath.get(action.path);
        if (node) requestDelete(node.path, node.isDirectory);
      }
    },
    [
      actions,
      clipboard,
      collapseFolder,
      contextMenu,
      handleCopy,
      handleCut,
      handlePaste,
      expandFolder,
      focusedPath,
      focusTreeRow,
      inlineEdit,
      pendingConfirm,
      projectId,
      requestDelete,
      startInlineRename,
      toggleFolder,
      visibleNodeByPath,
      visibleNodes
    ]
  );
  const openContextMenu = useCallback9(
    (event, targetPath, isDirectory, isRoot = false) => {
      event.preventDefault();
      event.stopPropagation();
      if (!isRoot && targetPath) {
        setFocusedPath(targetPath);
        lastTriggerPathRef.current = targetPath;
        setSelectedPaths((prev) => {
          if (prev.has(targetPath) && prev.size > 1) return prev;
          selectionAnchorRef.current = targetPath;
          return /* @__PURE__ */ new Set([targetPath]);
        });
      } else if (isRoot) {
        setSelectedPaths(/* @__PURE__ */ new Set());
      }
      const menuWidth = 232;
      const menuHeight = isRoot ? 260 : isDirectory ? 460 : 560;
      const x = Math.max(
        8,
        Math.min(
          event.clientX,
          (typeof window !== "undefined" ? window.innerWidth : 1024) - menuWidth - 8
        )
      );
      const y = Math.max(
        8,
        Math.min(
          event.clientY,
          (typeof window !== "undefined" ? window.innerHeight : 768) - menuHeight - 8
        )
      );
      setContextMenu({ x, y, targetPath, isDirectory, isRoot });
    },
    []
  );
  const handleTabKeyDown = (event) => {
    const order = ["files", "pinned"];
    const idx = order.indexOf(tab);
    let nextTab = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextTab = order[(idx + 1) % order.length] ?? "files";
    } else if (event.key === "Home") {
      nextTab = "files";
    } else if (event.key === "End") {
      nextTab = "pinned";
    }
    if (nextTab) {
      event.preventDefault();
      setTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };
  const renderIndentGuides = (depth) => {
    if (depth <= 0) return null;
    const guides = [];
    for (let i = 0; i < depth; i += 1) {
      guides.push(
        /* @__PURE__ */ jsx22(
          "span",
          {
            className: "ce-indent-guide",
            style: { left: `${i * 14 + 13}px` },
            "aria-hidden": "true"
          },
          i
        )
      );
    }
    return guides;
  };
  const renderInlineCreateRow = (parentDir, depth) => {
    if (!inlineEdit || inlineEdit.mode === "rename" || inlineEdit.parentDir !== parentDir) {
      return null;
    }
    const isDir = inlineEdit.mode === "create-dir";
    return /* @__PURE__ */ jsxs21(
      "div",
      {
        className: "ce-inline-edit-wrap",
        style: { paddingLeft: `${depth * 14 + 8}px` },
        children: [
          renderIndentGuides(depth),
          isDir ? /* @__PURE__ */ jsx22(Folder, { size: 14, className: "ce-folder-icon", "aria-hidden": "true" }) : /* @__PURE__ */ jsx22(FileCodeCorner, { size: 14, className: "ce-file-icon ce-file-icon--ts", "aria-hidden": "true" }),
          /* @__PURE__ */ jsxs21("div", { className: "ce-inline-input-col", children: [
            /* @__PURE__ */ jsx22(
              "input",
              {
                ref: inlineInputRef,
                type: "text",
                className: "ce-inline-input",
                value: inlineDraft,
                disabled: mutating,
                placeholder: isDir ? "Folder name..." : "File name...",
                "aria-label": isDir ? "New folder name" : "New file name",
                "aria-invalid": inlineError ? true : void 0,
                spellCheck: false,
                autoComplete: "off",
                onChange: (e) => {
                  setInlineDraft(e.target.value);
                  if (inlineError) setInlineError("");
                },
                onKeyDown: (e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void submitInlineEdit();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setInlineEdit(null);
                    setInlineError("");
                    if (parentDir) focusTreeRow(parentDir);
                  }
                }
              }
            ),
            inlineError && /* @__PURE__ */ jsx22("div", { className: "ce-inline-error", children: inlineError })
          ] }),
          /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-icon-btn--sm",
              title: "Cancel",
              "aria-label": "Cancel",
              onClick: () => {
                setInlineEdit(null);
                setInlineError("");
                if (parentDir) focusTreeRow(parentDir);
              },
              children: /* @__PURE__ */ jsx22(X, { size: 12, "aria-hidden": "true" })
            }
          )
        ]
      },
      `inline-create:${parentDir}`
    );
  };
  const needle = filter.trim().toLowerCase();
  const filteredPinned = useMemo13(
    () => needle ? pinned.filter((p) => p.toLowerCase().includes(needle)) : pinned,
    [pinned, needle]
  );
  const firstVisiblePath = visibleNodes[0]?.path ?? null;
  const effectiveFocusPath = focusedPath && visibleNodeByPath.has(focusedPath) ? focusedPath : firstVisiblePath;
  const portalRoot = typeof document !== "undefined" ? document.body : null;
  return /* @__PURE__ */ jsxs21("div", { "data-plugin-id": PLUGIN_ID, className: "ce-sidebar", children: [
    /* @__PURE__ */ jsxs21("div", { className: "ce-sidebar-sticky", children: [
      /* @__PURE__ */ jsxs21("div", { className: "ce-sidebar-bar", children: [
        /* @__PURE__ */ jsxs21(
          "div",
          {
            className: "ce-tabs",
            role: "tablist",
            "aria-label": "Explorer views",
            onKeyDown: handleTabKeyDown,
            children: [
              /* @__PURE__ */ jsx22(
                "button",
                {
                  ref: (el) => {
                    tabRefs.current.files = el;
                  },
                  type: "button",
                  role: "tab",
                  "aria-selected": tab === "files",
                  tabIndex: tab === "files" ? 0 : -1,
                  className: "ce-btn",
                  "data-active": tab === "files",
                  onClick: () => setTab("files"),
                  children: t("explorer.tabFiles")
                }
              ),
              /* @__PURE__ */ jsxs21(
                "button",
                {
                  ref: (el) => {
                    tabRefs.current.pinned = el;
                  },
                  type: "button",
                  role: "tab",
                  "aria-selected": tab === "pinned",
                  tabIndex: tab === "pinned" ? 0 : -1,
                  className: "ce-btn",
                  "data-active": tab === "pinned",
                  onClick: () => setTab("pinned"),
                  children: [
                    t("explorer.tabPinned"),
                    pinned.length > 0 && /* @__PURE__ */ jsx22("span", { className: "ce-tab-count", children: pinned.length })
                  ]
                }
              )
            ]
          }
        ),
        /* @__PURE__ */ jsx22("div", { className: "ce-sidebar-actions", children: /* @__PURE__ */ jsx22(
          "button",
          {
            type: "button",
            className: "ce-icon-btn",
            title: "Search in workspace",
            "aria-label": "Search in workspace",
            onClick: actions.openSearchSurface,
            children: /* @__PURE__ */ jsx22(Search, { size: 13, "aria-hidden": "true" })
          }
        ) })
      ] }),
      /* @__PURE__ */ jsxs21("div", { className: "ce-filter-wrap", children: [
        /* @__PURE__ */ jsx22(Search, { size: 12, className: "ce-filter-icon", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx22(
          "input",
          {
            type: "text",
            className: filter ? "ce-input ce-input--with-icon ce-input--clearable" : "ce-input ce-input--with-icon",
            value: filter,
            onChange: (e) => setFilter(e.target.value),
            placeholder: t("explorer.filterPlaceholder"),
            "aria-label": t("explorer.filterAria"),
            spellCheck: false,
            autoComplete: "off"
          }
        ),
        filter && /* @__PURE__ */ jsx22(
          "button",
          {
            type: "button",
            className: "ce-icon-btn ce-icon-btn--sm ce-filter-clear",
            onClick: () => setFilter(""),
            title: "Clear filter",
            "aria-label": "Clear filter",
            children: /* @__PURE__ */ jsx22(X, { size: 11, "aria-hidden": "true" })
          }
        )
      ] }),
      tab === "files" && /* @__PURE__ */ jsxs21("div", { className: "ce-section-header", children: [
        /* @__PURE__ */ jsxs21("span", { className: "ce-section-title", children: [
          t("explorer.sectionTitle"),
          selectedPaths.size > 1 && /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-selection-pill",
              title: t("explorer.clearSelection"),
              onClick: () => {
                setSelectedPaths(/* @__PURE__ */ new Set());
                selectionAnchorRef.current = null;
              },
              children: t("explorer.selectedCount", { count: selectedPaths.size })
            }
          )
        ] }),
        /* @__PURE__ */ jsxs21("div", { className: "ce-section-actions", children: [
          /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-icon-btn--sm",
              title: t("explorer.newFile"),
              "aria-label": t("explorer.newFile"),
              onClick: () => void startInlineCreate("create-file"),
              children: /* @__PURE__ */ jsx22(FilePlusCorner, { size: 13, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-icon-btn--sm",
              title: t("explorer.newFolder"),
              "aria-label": t("explorer.newFolder"),
              onClick: () => void startInlineCreate("create-dir"),
              children: /* @__PURE__ */ jsx22(FolderPlus, { size: 13, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-icon-btn--sm",
              title: t("explorer.revealActive"),
              "aria-label": t("explorer.revealActive"),
              disabled: !activeFilePath,
              onClick: () => void handleRevealActiveFile(),
              children: /* @__PURE__ */ jsx22(Crosshair, { size: 13, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-icon-btn--sm",
              title: t("explorer.collapseAll"),
              "aria-label": t("explorer.collapseAll"),
              onClick: handleCollapseAll,
              children: /* @__PURE__ */ jsx22(ChevronsDownUp, { size: 13, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx22(
            "button",
            {
              type: "button",
              className: "ce-icon-btn ce-icon-btn--sm",
              title: t("explorer.refreshTree"),
              "aria-label": t("explorer.refreshTree"),
              onClick: refreshAll,
              children: /* @__PURE__ */ jsx22(RefreshCw, { size: 13, "aria-hidden": "true" })
            }
          )
        ] })
      ] })
    ] }),
    error && /* @__PURE__ */ jsx22("div", { className: "ce-error", children: error }),
    tab === "files" && /* @__PURE__ */ jsxs21(
      "div",
      {
        className: "ce-list ce-tree",
        role: "tree",
        "aria-label": "Workspace files",
        "aria-multiselectable": "true",
        "data-drop-target": dropTargetDir === "" || void 0,
        onKeyDown: handleTreeKeyDown,
        onDragOver: (e) => {
          if (e.target !== e.currentTarget) return;
          const sources = dragPathsRef.current;
          if (sources.length > 0 && !canDropTreeNodes(sources, "")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = sources.length > 0 ? "move" : "copy";
          if (dropTargetDir !== "") setDropTargetDir("");
        },
        onDragLeave: (e) => {
          if (e.target === e.currentTarget && dropTargetDir === "") {
            setDropTargetDir(null);
          }
        },
        onDrop: (e) => {
          if (e.target === e.currentTarget) {
            void handleDropOnDir(e, "");
          }
        },
        onContextMenu: (e) => {
          if (e.target === e.currentTarget) {
            openContextMenu(e, "", true, true);
          }
        },
        children: [
          renderInlineCreateRow("", 0),
          loadingDirs.has("") && visibleNodes.length === 0 ? /* @__PURE__ */ jsx22("div", { className: "ce-loading-row", children: "Loading files..." }) : needle && visibleNodes.length === 0 ? /* @__PURE__ */ jsxs21("div", { className: "ce-empty", children: [
            /* @__PURE__ */ jsx22("span", { children: "No loaded files match filter." }),
            /* @__PURE__ */ jsx22("button", { type: "button", className: "ce-btn ce-empty-reset", onClick: () => setFilter(""), children: "Clear filter" })
          ] }) : visibleNodes.map((node) => {
            const isRenaming = inlineEdit?.mode === "rename" && inlineEdit.targetPath === node.path;
            const isFocused = effectiveFocusPath === node.path;
            const isActive = !node.isDirectory && activeFilePath === node.path;
            if (isRenaming) {
              return /* @__PURE__ */ jsxs21(
                "div",
                {
                  className: "ce-inline-edit-wrap",
                  style: { paddingLeft: `${node.depth * 14 + 8}px` },
                  children: [
                    renderIndentGuides(node.depth),
                    node.isDirectory ? /* @__PURE__ */ jsx22(Folder, { size: 14, className: "ce-folder-icon", "aria-hidden": "true" }) : /* @__PURE__ */ jsx22(
                      FileCodeCorner,
                      {
                        size: 14,
                        className: `ce-file-icon ${fileAccentClass(node.name)}`,
                        "aria-hidden": "true"
                      }
                    ),
                    /* @__PURE__ */ jsxs21("div", { className: "ce-inline-input-col", children: [
                      /* @__PURE__ */ jsx22(
                        "input",
                        {
                          ref: inlineInputRef,
                          type: "text",
                          className: "ce-inline-input",
                          value: inlineDraft,
                          disabled: mutating,
                          "aria-label": `Rename ${node.name}`,
                          "aria-invalid": inlineError ? true : void 0,
                          spellCheck: false,
                          autoComplete: "off",
                          onChange: (e) => {
                            setInlineDraft(e.target.value);
                            if (inlineError) setInlineError("");
                          },
                          onKeyDown: (e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void submitInlineEdit();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setInlineEdit(null);
                              setInlineError("");
                              focusTreeRow(node.path);
                            }
                          }
                        }
                      ),
                      inlineError && /* @__PURE__ */ jsx22("div", { className: "ce-inline-error", children: inlineError })
                    ] }),
                    /* @__PURE__ */ jsx22(
                      "button",
                      {
                        type: "button",
                        className: "ce-icon-btn ce-icon-btn--sm",
                        title: "Cancel rename",
                        "aria-label": "Cancel rename",
                        onClick: () => {
                          setInlineEdit(null);
                          setInlineError("");
                          focusTreeRow(node.path);
                        },
                        children: /* @__PURE__ */ jsx22(X, { size: 12, "aria-hidden": "true" })
                      }
                    )
                  ]
                },
                node.path
              );
            }
            if (node.isDirectory) {
              const hasDirtyChild = dirtyDirs.has(node.path);
              const dirDiag = treeDiagnostics.byDir.get(node.path);
              return /* @__PURE__ */ jsxs21("div", { className: "ce-tree-branch", children: [
                /* @__PURE__ */ jsxs21(
                  "div",
                  {
                    className: clipboard?.mode === "cut" && clipboard.path === node.path ? "ce-tree-row ce-tree-row--cut" : "ce-tree-row",
                    draggable: !mutating,
                    "data-focused": focusedPath === node.path || void 0,
                    "data-selected": selectedPaths.has(node.path) || void 0,
                    "data-drop-target": dropTargetDir === node.path || void 0,
                    onDragStart: (e) => {
                      const dragList = selectedPaths.has(node.path) && selectedPaths.size > 1 ? filterMinimalBatchTargets([...selectedPaths]) : [node.path];
                      dragPathsRef.current = dragList;
                      e.dataTransfer.setData(TREE_DRAG_MIME, JSON.stringify(dragList));
                      e.dataTransfer.effectAllowed = "move";
                    },
                    onDragEnd: () => {
                      dragPathsRef.current = [];
                      setDropTargetDir(null);
                    },
                    onDragOver: (e) => {
                      const sources = dragPathsRef.current;
                      if (sources.length > 0 && !canDropTreeNodes(sources, node.path)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = sources.length > 0 ? "move" : "copy";
                      if (dropTargetDir !== node.path) setDropTargetDir(node.path);
                    },
                    onDragLeave: (e) => {
                      if (!e.currentTarget.contains(e.relatedTarget)) {
                        if (dropTargetDir === node.path) setDropTargetDir(null);
                      }
                    },
                    onDrop: (e) => void handleDropOnDir(e, node.path),
                    onContextMenu: (e) => openContextMenu(e, node.path, true),
                    children: [
                      renderIndentGuides(node.depth),
                      /* @__PURE__ */ jsxs21(
                        "button",
                        {
                          ref: (el) => {
                            if (el) rowRefs.current.set(node.path, el);
                            else rowRefs.current.delete(node.path);
                          },
                          type: "button",
                          role: "treeitem",
                          "aria-expanded": node.isExpanded,
                          "aria-selected": selectedPaths.has(node.path) || focusedPath === node.path,
                          "aria-level": node.depth + 1,
                          tabIndex: isFocused ? 0 : -1,
                          className: "ce-tree-row-main",
                          style: { paddingLeft: `${node.depth * 14 + 6}px` },
                          onFocus: () => setFocusedPath(node.path),
                          onClick: (e) => {
                            setFocusedPath(node.path);
                            if (e.metaKey || e.ctrlKey || e.shiftKey) {
                              const nextSel = resolveTreeSelection(
                                selectedPaths,
                                selectionAnchorRef.current,
                                visibleNodes.map((n) => n.path),
                                node.path,
                                { multi: e.metaKey || e.ctrlKey, range: e.shiftKey }
                              );
                              setSelectedPaths(nextSel.selected);
                              selectionAnchorRef.current = nextSel.anchor;
                              return;
                            }
                            setSelectedPaths(/* @__PURE__ */ new Set([node.path]));
                            selectionAnchorRef.current = node.path;
                            toggleFolder(node.path);
                          },
                          title: node.path,
                          children: [
                            node.isExpanded ? /* @__PURE__ */ jsx22(ChevronDown, { size: 13, className: "ce-icon-muted", "aria-hidden": "true" }) : /* @__PURE__ */ jsx22(ChevronRight, { size: 13, className: "ce-icon-muted", "aria-hidden": "true" }),
                            node.isExpanded ? /* @__PURE__ */ jsx22(FolderOpen, { size: 14, className: "ce-folder-icon", "aria-hidden": "true" }) : /* @__PURE__ */ jsx22(Folder, { size: 14, className: "ce-folder-icon", "aria-hidden": "true" }),
                            /* @__PURE__ */ jsx22("span", { className: "ce-row-label", children: node.name }),
                            dirDiag && (dirDiag.errors > 0 || dirDiag.warnings > 0) && /* @__PURE__ */ jsxs21("span", { className: "ce-tree-meta", children: [
                              dirDiag.errors > 0 && /* @__PURE__ */ jsx22(
                                "span",
                                {
                                  className: "ce-diag-num ce-diag-num--error",
                                  title: `${dirDiag.errors} errors`,
                                  children: dirDiag.errors
                                }
                              ),
                              dirDiag.warnings > 0 && /* @__PURE__ */ jsx22(
                                "span",
                                {
                                  className: "ce-diag-num ce-diag-num--warning",
                                  title: `${dirDiag.warnings} warnings`,
                                  children: dirDiag.warnings
                                }
                              )
                            ] }),
                            hasDirtyChild && /* @__PURE__ */ jsx22(
                              "span",
                              {
                                className: "ce-dot ce-dot--warning",
                                title: "Contains modified files"
                              }
                            )
                          ]
                        }
                      ),
                      /* @__PURE__ */ jsxs21("span", { className: "ce-row-actions", children: [
                        /* @__PURE__ */ jsx22(
                          "button",
                          {
                            type: "button",
                            className: "ce-icon-btn ce-icon-btn--sm",
                            title: `New file in ${node.name}`,
                            "aria-label": `New file in ${node.name}`,
                            onClick: (e) => {
                              e.stopPropagation();
                              void startInlineCreate("create-file", node.path);
                            },
                            children: /* @__PURE__ */ jsx22(FilePlusCorner, { size: 11, "aria-hidden": "true" })
                          }
                        ),
                        /* @__PURE__ */ jsx22(
                          "button",
                          {
                            type: "button",
                            className: "ce-icon-btn ce-icon-btn--sm",
                            title: `Rename ${node.name}`,
                            "aria-label": `Rename ${node.name}`,
                            onClick: (e) => {
                              e.stopPropagation();
                              startInlineRename(node.path, true);
                            },
                            children: /* @__PURE__ */ jsx22(Pencil, { size: 11, "aria-hidden": "true" })
                          }
                        )
                      ] })
                    ]
                  }
                ),
                node.isExpanded && renderInlineCreateRow(node.path, node.depth + 1),
                node.isExpanded && loadingDirs.has(node.path) && /* @__PURE__ */ jsx22(
                  "div",
                  {
                    className: "ce-loading-row",
                    style: { paddingLeft: `${(node.depth + 1) * 14 + 22}px` },
                    children: "Loading..."
                  }
                )
              ] }, node.path);
            }
            const gitInfo = gitMap.get(node.path);
            const badge = gitInfo ? gitStatusBadge(gitInfo) : null;
            const fileDiag = treeDiagnostics.byFile.get(node.path);
            const isPinned = pinned.includes(node.path);
            return /* @__PURE__ */ jsxs21(
              "div",
              {
                className: clipboard?.mode === "cut" && clipboard.path === node.path ? "ce-tree-row ce-tree-row--cut" : "ce-tree-row",
                draggable: !mutating,
                "data-active": isActive || void 0,
                "data-focused": focusedPath === node.path || void 0,
                "data-selected": selectedPaths.has(node.path) || void 0,
                onDragStart: (e) => {
                  const dragList = selectedPaths.has(node.path) && selectedPaths.size > 1 ? filterMinimalBatchTargets([...selectedPaths]) : [node.path];
                  dragPathsRef.current = dragList;
                  e.dataTransfer.setData(TREE_DRAG_MIME, JSON.stringify(dragList));
                  e.dataTransfer.effectAllowed = "move";
                },
                onDragEnd: () => {
                  dragPathsRef.current = [];
                  setDropTargetDir(null);
                },
                onDragOver: (e) => {
                  const dest = resolveDropDestinationDir(node.path, false);
                  const sources = dragPathsRef.current;
                  if (sources.length > 0 && !canDropTreeNodes(sources, dest)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = sources.length > 0 ? "move" : "copy";
                  if (dropTargetDir !== dest) setDropTargetDir(dest);
                },
                onDrop: (e) => void handleDropOnDir(e, resolveDropDestinationDir(node.path, false)),
                onContextMenu: (e) => openContextMenu(e, node.path, false),
                children: [
                  renderIndentGuides(node.depth),
                  /* @__PURE__ */ jsxs21(
                    "button",
                    {
                      ref: (el) => {
                        if (el) rowRefs.current.set(node.path, el);
                        else rowRefs.current.delete(node.path);
                      },
                      type: "button",
                      role: "treeitem",
                      "aria-selected": selectedPaths.has(node.path) || isActive || focusedPath === node.path,
                      "aria-level": node.depth + 1,
                      tabIndex: isFocused ? 0 : -1,
                      className: "ce-tree-row-main",
                      style: { paddingLeft: `${node.depth * 14 + 22}px` },
                      onFocus: () => setFocusedPath(node.path),
                      onClick: (e) => {
                        setFocusedPath(node.path);
                        if (e.metaKey || e.ctrlKey || e.shiftKey) {
                          const nextSel = resolveTreeSelection(
                            selectedPaths,
                            selectionAnchorRef.current,
                            visibleNodes.map((n) => n.path),
                            node.path,
                            { multi: e.metaKey || e.ctrlKey, range: e.shiftKey }
                          );
                          setSelectedPaths(nextSel.selected);
                          selectionAnchorRef.current = nextSel.anchor;
                          return;
                        }
                        setSelectedPaths(/* @__PURE__ */ new Set([node.path]));
                        selectionAnchorRef.current = node.path;
                        actions.openFileSurface(node.path, void 0, void 0, projectId);
                      },
                      title: node.path,
                      children: [
                        /* @__PURE__ */ jsx22(
                          FileCodeCorner,
                          {
                            size: 14,
                            className: `ce-file-icon ${fileAccentClass(node.name)}`,
                            "aria-hidden": "true"
                          }
                        ),
                        /* @__PURE__ */ jsx22("span", { className: "ce-row-label", children: node.name }),
                        fileDiag && (fileDiag.errors > 0 || fileDiag.warnings > 0) && /* @__PURE__ */ jsxs21("span", { className: "ce-tree-meta", children: [
                          fileDiag.errors > 0 && /* @__PURE__ */ jsx22(
                            "span",
                            {
                              className: "ce-diag-num ce-diag-num--error",
                              title: `${fileDiag.errors} errors`,
                              children: fileDiag.errors
                            }
                          ),
                          fileDiag.warnings > 0 && /* @__PURE__ */ jsx22(
                            "span",
                            {
                              className: "ce-diag-num ce-diag-num--warning",
                              title: `${fileDiag.warnings} warnings`,
                              children: fileDiag.warnings
                            }
                          )
                        ] }),
                        aiTouchedSet.has(node.path) && /* @__PURE__ */ jsx22("span", { className: "ce-ai-badge", title: t("explorer.aiBadgeTitle"), children: t("explorer.aiBadge") }),
                        badge && /* @__PURE__ */ jsx22(
                          "span",
                          {
                            className: `ce-git-letter ce-git-letter--${badge.tone}`,
                            title: `Git status: ${badge.code}`,
                            children: badge.code
                          }
                        )
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxs21("span", { className: "ce-row-actions", children: [
                    /* @__PURE__ */ jsx22(
                      "button",
                      {
                        type: "button",
                        className: "ce-icon-btn ce-icon-btn--sm",
                        "data-pinned": isPinned || void 0,
                        title: isPinned ? t("editor.unpin") : t("editor.pin"),
                        "aria-label": isPinned ? `Unpin ${node.name}` : `Pin ${node.name}`,
                        onClick: (e) => {
                          e.stopPropagation();
                          togglePin(node.path);
                        },
                        children: /* @__PURE__ */ jsx22(Pin, { size: 11, "aria-hidden": "true" })
                      }
                    ),
                    /* @__PURE__ */ jsx22(
                      "button",
                      {
                        type: "button",
                        className: "ce-icon-btn ce-icon-btn--sm",
                        title: `Rename ${node.name}`,
                        "aria-label": `Rename ${node.name}`,
                        onClick: (e) => {
                          e.stopPropagation();
                          startInlineRename(node.path, false);
                        },
                        children: /* @__PURE__ */ jsx22(Pencil, { size: 11, "aria-hidden": "true" })
                      }
                    )
                  ] })
                ]
              },
              node.path
            );
          })
        ]
      }
    ),
    tab === "files" && /* @__PURE__ */ jsxs21(Fragment13, { children: [
      /* @__PURE__ */ jsx22(
        OutlinePanel,
        {
          activePath: activeFilePath,
          activeContent: activeFilePath ? editorTabs.state.tabs.find((item) => item.path === activeFilePath)?.draftContent ?? "" : "",
          sdk,
          projectId,
          focusRequestSeq: outlineFocusSeq,
          onSelectSymbol: (sym) => {
            if (activeFilePath) {
              actions.openFileSurface(activeFilePath, sym.line, sym.column, projectId);
            }
          }
        }
      ),
      /* @__PURE__ */ jsx22(
        TimelinePanel,
        {
          activePath: activeFilePath,
          sdk,
          projectId,
          onOpenFile: (targetPath) => {
            actions.openFileSurface(targetPath, 1, 1, projectId);
          }
        }
      )
    ] }),
    tab === "pinned" && /* @__PURE__ */ jsx22(
      PinnedFilesList,
      {
        filteredPinned,
        aiTouchedFiles,
        needle,
        activeFilePath,
        setFilter,
        projectId,
        actions,
        gitMap,
        onTogglePin: togglePin
      }
    ),
    contextMenu && portalRoot && /* @__PURE__ */ jsx22(
      FileTreeContextMenu,
      {
        contextMenu,
        portalRoot,
        contextMenuRef,
        sdk,
        actions,
        projectId,
        clipboard,
        gitMap,
        selectedPaths,
        dirCacheRef,
        pinned,
        mutating,
        compareAnchorPath,
        setContextMenu,
        setCompareAnchorPath,
        togglePin,
        startInlineCreate,
        startInlineRename,
        requestDelete,
        requestBatchDelete,
        handleCut,
        handleCopy,
        handlePaste,
        handleDuplicate,
        handleFindInFolder,
        handleRevealInFileManager,
        handleOpenInTerminal,
        handleAddToChat,
        handleBatchAddToChat,
        handleAskAiPrompt,
        handleRunTestInTerminal,
        handleOpenCompare,
        handleCollapseSubfolders,
        handleRefreshFolder
      }
    ),
    pendingConfirm && portalRoot && /* @__PURE__ */ jsx22(
      FileTreeConfirmDialog,
      {
        pendingConfirm,
        portalRoot,
        mutating,
        confirmError,
        confirmDialogRef,
        confirmCancelRef,
        lastTriggerPathRef,
        setPendingConfirm,
        focusTreeRow,
        performDelete,
        performBatchDelete,
        performRename
      }
    ),
    compareModal && portalRoot && /* @__PURE__ */ jsx22(
      FileTreeCompareModal,
      {
        compareModal,
        portalRoot,
        sdk,
        compareCloseBtnRef,
        lastTriggerPathRef,
        focusTreeRow,
        setCompareModal,
        handleOpenCompare
      }
    )
  ] });
}

// examples/plugins/code-explorer-ide/src/client/ProblemsPanelSlot.tsx
import { useCallback as useCallback10, useMemo as useMemo15 } from "react";

// examples/plugins/code-explorer-ide/src/client/ProblemsDrawer.tsx
import { useMemo as useMemo14, useRef as useRef12, useState as useState14 } from "react";
import { jsx as jsx23, jsxs as jsxs22 } from "react/jsx-runtime";
var DRAWER_TABS = ["problems", "references"];
var FILTER_ORDER = ["all", "error", "warning"];
function splitDirAndName(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  const slashIdx = normalized.lastIndexOf("/");
  if (slashIdx < 0) return { dir: "", name: normalized };
  return { dir: normalized.slice(0, slashIdx + 1), name: normalized.slice(slashIdx + 1) };
}
var splitLinesCache = /* @__PURE__ */ new WeakMap();
function extractLineSnippet(tabContentByPath, filePath, lineNumber) {
  if (!tabContentByPath || lineNumber < 1) return null;
  const content = tabContentByPath.get(filePath);
  if (!content) return null;
  let perMap = splitLinesCache.get(tabContentByPath);
  if (!perMap) {
    perMap = /* @__PURE__ */ new Map();
    splitLinesCache.set(tabContentByPath, perMap);
  }
  let lines = perMap.get(filePath);
  if (!lines) {
    lines = content.split(/\r?\n/);
    perMap.set(filePath, lines);
  }
  const raw = lines[lineNumber - 1];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 160) : null;
}
function ProblemsDrawer({
  activeTab,
  onChangeTab,
  diagnostics,
  diagnosticsTruncated = false,
  currentFilePath,
  referencesState,
  tabContentByPath,
  onSelectDiagnostic,
  onSelectReference,
  onClose,
  embedded = false
}) {
  const { t } = usePluginI18n();
  const [filter, setFilter] = useState14("all");
  const drawerTabRefs = useRef12({
    problems: null,
    references: null
  });
  const filterTabRefs = useRef12({
    all: null,
    error: null,
    warning: null
  });
  const counts = useMemo14(() => {
    let errors = 0;
    let warnings = 0;
    for (const item of diagnostics) {
      if (item.severity === "error") errors += 1;
      else if (item.severity === "warning") warnings += 1;
    }
    return { total: diagnostics.length, errors, warnings };
  }, [diagnostics]);
  const groupedDiagnostics = useMemo14(() => {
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
  const groupedReferences = useMemo14(() => {
    const locs = referencesState?.locations ?? [];
    const map = /* @__PURE__ */ new Map();
    for (const loc of locs) {
      const list = map.get(loc.path) ?? [];
      list.push(loc);
      map.set(loc.path, list);
    }
    return [...map.entries()].sort(([a], [b]) => {
      if (a === currentFilePath) return -1;
      if (b === currentFilePath) return 1;
      return a.localeCompare(b);
    });
  }, [currentFilePath, referencesState]);
  const handleDrawerTabKeyDown = (event) => {
    const currentIndex = DRAWER_TABS.indexOf(activeTab);
    if (currentIndex < 0) return;
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % DRAWER_TABS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + DRAWER_TABS.length) % DRAWER_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = DRAWER_TABS.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      const nextTab = DRAWER_TABS[nextIndex];
      if (nextTab) {
        onChangeTab(nextTab);
        drawerTabRefs.current[nextTab]?.focus();
      }
    }
  };
  const handleFilterKeyDown = (event) => {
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
        filterTabRefs.current[nextFilter]?.focus();
      }
    }
  };
  const refCount = referencesState?.locations.length ?? 0;
  const problemTotalLabel = diagnosticsTruncated ? `${counts.total}+` : String(counts.total);
  const filterLabels = {
    all: t("problems.filterAll", { count: problemTotalLabel }),
    error: t("problems.filterErrors", { count: counts.errors }),
    warning: t("problems.filterWarnings", { count: counts.warnings })
  };
  return /* @__PURE__ */ jsxs22(
    "section",
    {
      className: embedded ? "ce-problems-drawer ce-problems-drawer--embedded" : "ce-problems-drawer",
      "aria-label": t("problems.ariaLabel"),
      onKeyDown: (event) => {
        if (!embedded && onClose && event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      },
      children: [
        /* @__PURE__ */ jsxs22("div", { className: "ce-problems-header", children: [
          /* @__PURE__ */ jsxs22("div", { className: "ce-toolbar-group", children: [
            /* @__PURE__ */ jsxs22(
              "div",
              {
                className: "ce-tabs",
                role: "tablist",
                "aria-label": t("problems.viewTabsAria"),
                onKeyDown: handleDrawerTabKeyDown,
                children: [
                  /* @__PURE__ */ jsx23(
                    "button",
                    {
                      ref: (el) => {
                        drawerTabRefs.current.problems = el;
                      },
                      type: "button",
                      role: "tab",
                      id: "ce-drawer-tab-problems",
                      "aria-selected": activeTab === "problems",
                      "aria-controls": "ce-drawer-tabpanel",
                      tabIndex: activeTab === "problems" ? 0 : -1,
                      className: "ce-btn",
                      "data-active": activeTab === "problems",
                      onClick: () => onChangeTab("problems"),
                      children: t("problems.tabProblems", { count: problemTotalLabel })
                    }
                  ),
                  /* @__PURE__ */ jsx23(
                    "button",
                    {
                      ref: (el) => {
                        drawerTabRefs.current.references = el;
                      },
                      type: "button",
                      role: "tab",
                      id: "ce-drawer-tab-references",
                      "aria-selected": activeTab === "references",
                      "aria-controls": "ce-drawer-tabpanel",
                      tabIndex: activeTab === "references" ? 0 : -1,
                      className: "ce-btn",
                      "data-active": activeTab === "references",
                      onClick: () => onChangeTab("references"),
                      children: t("problems.tabReferences", { count: refCount })
                    }
                  )
                ]
              }
            ),
            activeTab === "problems" && /* @__PURE__ */ jsx23(
              "div",
              {
                className: "ce-tabs",
                role: "tablist",
                "aria-label": t("problems.filterAria"),
                onKeyDown: handleFilterKeyDown,
                children: FILTER_ORDER.map((tab) => {
                  const active = filter === tab;
                  return /* @__PURE__ */ jsx23(
                    "button",
                    {
                      ref: (el) => {
                        filterTabRefs.current[tab] = el;
                      },
                      type: "button",
                      role: "tab",
                      id: `ce-problems-tab-${tab}`,
                      "aria-selected": active,
                      "aria-controls": "ce-drawer-tabpanel",
                      tabIndex: active ? 0 : -1,
                      className: "ce-btn",
                      "data-active": active,
                      onClick: () => setFilter(tab),
                      children: filterLabels[tab]
                    },
                    tab
                  );
                })
              }
            ),
            activeTab === "references" && referencesState && /* @__PURE__ */ jsx23(
              "span",
              {
                className: "ce-problems-origin",
                title: `${referencesState.path}:${referencesState.line}:${referencesState.column}`,
                children: `${basename(referencesState.path)}:${referencesState.line}:${referencesState.column}`
              }
            )
          ] }),
          !embedded && onClose ? /* @__PURE__ */ jsx23(
            "button",
            {
              type: "button",
              className: "ce-icon-btn",
              onClick: onClose,
              title: t("problems.closePanelTitle"),
              "aria-label": t("problems.closePanel"),
              children: /* @__PURE__ */ jsx23(X, { size: 12, "aria-hidden": "true" })
            }
          ) : null
        ] }),
        /* @__PURE__ */ jsx23(
          "div",
          {
            id: "ce-drawer-tabpanel",
            role: "tabpanel",
            "aria-labelledby": activeTab === "problems" ? "ce-drawer-tab-problems" : "ce-drawer-tab-references",
            className: "ce-problems-list",
            children: activeTab === "problems" ? groupedDiagnostics.length === 0 ? /* @__PURE__ */ jsx23("div", { className: "ce-problems-empty", children: t("problems.noProblemsInFilter") }) : groupedDiagnostics.map(([path, items]) => {
              const { dir, name } = splitDirAndName(path);
              return /* @__PURE__ */ jsxs22("div", { className: "ce-problems-group", children: [
                /* @__PURE__ */ jsxs22("div", { className: "ce-problems-group-header", title: path, children: [
                  /* @__PURE__ */ jsxs22("span", { className: "ce-problems-path", children: [
                    /* @__PURE__ */ jsx23("span", { className: "ce-problems-path-name", children: name }),
                    dir && /* @__PURE__ */ jsx23("span", { className: "ce-problems-path-dir", children: dir })
                  ] }),
                  /* @__PURE__ */ jsx23("span", { className: "ce-pill ce-pill--muted", children: items.length })
                ] }),
                items.map((item, idx) => /* @__PURE__ */ jsxs22(
                  "button",
                  {
                    type: "button",
                    className: "ce-problems-item",
                    onClick: () => onSelectDiagnostic(item),
                    children: [
                      /* @__PURE__ */ jsx23(
                        "span",
                        {
                          className: `ce-problems-icon ce-problems-icon--${item.severity}`,
                          "aria-hidden": "true",
                          children: item.severity === "error" ? /* @__PURE__ */ jsx23(CircleExclamationPoint, { size: 13 }) : item.severity === "warning" ? /* @__PURE__ */ jsx23(TriangleExclamationPoint, { size: 13 }) : /* @__PURE__ */ jsx23(Info, { size: 13 })
                        }
                      ),
                      /* @__PURE__ */ jsx23("span", { className: "ce-problems-message", children: item.message }),
                      (item.source || item.code !== void 0) && /* @__PURE__ */ jsx23("span", { className: "ce-problems-code", children: [item.source, item.code !== void 0 ? String(item.code) : ""].filter(Boolean).join(" ") }),
                      /* @__PURE__ */ jsx23("span", { className: "ce-problems-loc", children: `${item.line}:${item.column}` })
                    ]
                  },
                  `${item.path}:${item.line}:${item.column}:${idx}`
                ))
              ] }, path);
            }) : !referencesState ? /* @__PURE__ */ jsx23("div", { className: "ce-problems-empty", children: t("problems.referencesHint") }) : referencesState.loading ? /* @__PURE__ */ jsx23("div", { className: "ce-problems-empty", children: t("problems.searchingReferences") }) : referencesState.error ? /* @__PURE__ */ jsx23("div", { className: "ce-problems-empty", children: referencesState.error }) : groupedReferences.length === 0 ? /* @__PURE__ */ jsx23("div", { className: "ce-problems-empty", children: t("problems.noReferences") }) : groupedReferences.map(([path, locs]) => {
              const { dir, name } = splitDirAndName(path);
              return /* @__PURE__ */ jsxs22("div", { className: "ce-problems-group", children: [
                /* @__PURE__ */ jsxs22("div", { className: "ce-problems-group-header", title: path, children: [
                  /* @__PURE__ */ jsxs22("span", { className: "ce-problems-path", children: [
                    /* @__PURE__ */ jsx23("span", { className: "ce-problems-path-name", children: name }),
                    dir && /* @__PURE__ */ jsx23("span", { className: "ce-problems-path-dir", children: dir })
                  ] }),
                  /* @__PURE__ */ jsx23("span", { className: "ce-pill ce-pill--muted", children: locs.length })
                ] }),
                locs.map((loc, idx) => {
                  const snippet = extractLineSnippet(tabContentByPath, loc.path, loc.line);
                  return /* @__PURE__ */ jsxs22(
                    "button",
                    {
                      type: "button",
                      className: "ce-ref-item",
                      onClick: () => onSelectReference(loc),
                      children: [
                        /* @__PURE__ */ jsx23(Crosshair, { size: 12, className: "ce-ref-icon", "aria-hidden": "true" }),
                        snippet ? /* @__PURE__ */ jsx23("span", { className: "ce-ref-snippet", children: snippet }) : /* @__PURE__ */ jsx23("span", { className: "ce-ref-fallback", children: `Line ${loc.line}, Col ${loc.column}` }),
                        /* @__PURE__ */ jsx23("span", { className: "ce-problems-loc", children: `${loc.line}:${loc.column}` })
                      ]
                    },
                    `${loc.path}:${loc.line}:${loc.column}:${idx}`
                  );
                })
              ] }, path);
            })
          }
        )
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/ProblemsPanelSlot.tsx
import { jsx as jsx24 } from "react/jsx-runtime";
function ProblemsPanelSlot({ projectId, actions }) {
  const { diagnostics, truncated } = actions.useProjectDiagnostics(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const referencesPanel = actions.useReferencesPanel(projectId);
  const tabContentByPath = useMemo15(() => {
    const map = /* @__PURE__ */ new Map();
    for (const tab of editorTabs.state.tabs) {
      if (tab.loaded) {
        map.set(tab.path, tab.draftContent);
      }
    }
    return map;
  }, [editorTabs.state.tabs]);
  const handleSelectDiagnostic = useCallback10(
    (diag) => {
      actions.openFileSurface(diag.path, diag.line, diag.column, projectId);
    },
    [actions, projectId]
  );
  const handleSelectReference = useCallback10(
    (loc) => {
      actions.openFileSurface(loc.path, loc.line, loc.column, projectId);
    },
    [actions, projectId]
  );
  return /* @__PURE__ */ jsx24("div", { "data-plugin-id": PLUGIN_ID, className: "ce-bottom-slot", children: /* @__PURE__ */ jsx24(
    ProblemsDrawer,
    {
      embedded: true,
      activeTab: referencesPanel.activeTab,
      onChangeTab: referencesPanel.setActiveTab,
      diagnostics,
      diagnosticsTruncated: truncated,
      currentFilePath: editorTabs.state.activePath ?? "",
      referencesState: referencesPanel.referencesState,
      tabContentByPath,
      onSelectDiagnostic: handleSelectDiagnostic,
      onSelectReference: handleSelectReference
    }
  ) });
}

// examples/plugins/code-explorer-ide/src/client/QuickOpenPalette.tsx
import { useCallback as useCallback11, useEffect as useEffect14, useMemo as useMemo16, useRef as useRef13, useState as useState15 } from "react";
import { createPortal as createPortal6 } from "react-dom";

// examples/plugins/code-explorer-ide/src/client/quick-open-utils.ts
function parseQuickOpenQuery(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return { fileQuery: "" };
  if (trimmed.startsWith("@")) {
    return { fileQuery: "", symbolQuery: trimmed.slice(1).trim() };
  }
  const match = /^(.*?):(\d+)(?::(\d+))?$/u.exec(trimmed);
  if (!match) {
    return { fileQuery: trimmed };
  }
  const fileQuery = (match[1] ?? "").trim();
  const parsedLine = Number(match[2]);
  const parsedCol = match[3] !== void 0 ? Number(match[3]) : void 0;
  const line = Number.isFinite(parsedLine) && parsedLine >= 1 ? Math.trunc(parsedLine) : void 0;
  const column = parsedCol !== void 0 && Number.isFinite(parsedCol) && parsedCol >= 1 ? Math.trunc(parsedCol) : void 0;
  return {
    fileQuery,
    ...line !== void 0 ? { line } : {},
    ...column !== void 0 ? { column } : {}
  };
}
function isWordBoundary(target, index) {
  if (index === 0) return true;
  const prev = target.charCodeAt(index - 1);
  if (prev === 47 || prev === 92 || prev === 46 || prev === 45 || prev === 95 || prev === 32) {
    return true;
  }
  const curr = target.charCodeAt(index);
  if (prev >= 97 && prev <= 122 && curr >= 65 && curr <= 90) {
    return true;
  }
  return false;
}
function fuzzyMatchPath(query, targetPath) {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, matchedIndices: [] };
  const tLower = targetPath.toLowerCase();
  if (q.length > tLower.length) return null;
  const slashIdx = targetPath.lastIndexOf("/");
  const baseStart = slashIdx >= 0 ? slashIdx + 1 : 0;
  const baseLower = tLower.slice(baseStart);
  const matchFrom = (startOffset) => {
    const indices = [];
    let qi = 0;
    let score = 0;
    let prevMatch = -2;
    for (let ti = startOffset; ti < tLower.length && qi < q.length; ti += 1) {
      if (tLower.charCodeAt(ti) === q.charCodeAt(qi)) {
        indices.push(ti);
        score += 10;
        if (ti === prevMatch + 1) {
          score += 12;
        }
        if (isWordBoundary(targetPath, ti)) {
          score += 15;
        }
        if (ti >= baseStart) {
          score += 8;
        }
        prevMatch = ti;
        qi += 1;
      }
    }
    if (qi < q.length) return null;
    if (baseLower === q) score += 80;
    else if (baseLower.startsWith(q)) score += 45;
    else if (baseLower.includes(q)) score += 20;
    score -= Math.min(30, targetPath.length * 0.15);
    return { score, matchedIndices: indices };
  };
  const baseResult = matchFrom(baseStart);
  if (baseResult) {
    return {
      score: baseResult.score + 25,
      matchedIndices: baseResult.matchedIndices
    };
  }
  return matchFrom(0);
}
function splitHighlightSegments(text, matchedIndices) {
  if (!text) return [];
  if (matchedIndices.length === 0) return [{ text, hit: false }];
  const hitSet = new Set(matchedIndices);
  const segments = [];
  let buf = "";
  let currentHit = hitSet.has(0);
  for (let i = 0; i < text.length; i += 1) {
    const isHit = hitSet.has(i);
    if (isHit !== currentHit) {
      if (buf) segments.push({ text: buf, hit: currentHit });
      buf = text[i] ?? "";
      currentHit = isHit;
    } else {
      buf += text[i] ?? "";
    }
  }
  if (buf) segments.push({ text: buf, hit: currentHit });
  return segments;
}
function rankQuickOpenCandidates(input) {
  const limit = Math.max(1, Math.min(200, input.limit ?? 60));
  const openRank = /* @__PURE__ */ new Map();
  input.openPaths.forEach((p, idx) => {
    if (p && !openRank.has(p)) openRank.set(p, idx);
  });
  const pinnedSet = new Set(input.pinnedPaths);
  const uniquePaths = /* @__PURE__ */ new Set();
  for (const p of input.openPaths) if (p) uniquePaths.add(p);
  for (const p of input.pinnedPaths) if (p) uniquePaths.add(p);
  for (const p of input.gitStatusByPath.keys()) if (p) uniquePaths.add(p);
  for (const p of input.files) if (p) uniquePaths.add(p);
  const parsed = parseQuickOpenQuery(input.query);
  const fileQuery = parsed.fileQuery;
  const scored = [];
  for (const fullPath of uniquePaths) {
    const slashIdx = fullPath.lastIndexOf("/");
    const baseStart = slashIdx >= 0 ? slashIdx + 1 : 0;
    const base = fullPath.slice(baseStart);
    const dir = slashIdx >= 0 ? fullPath.slice(0, slashIdx) : "";
    const isOpen = openRank.has(fullPath);
    const isActive = input.activePath === fullPath;
    const isDirty = input.dirtyPaths.has(fullPath);
    const isPinned = pinnedSet.has(fullPath);
    const gitStatus = input.gitStatusByPath.get(fullPath);
    if (!fileQuery) {
      let emptyScore = 0;
      if (isActive) emptyScore += 1e3;
      else if (isOpen) emptyScore += 800 - (openRank.get(fullPath) ?? 0);
      if (isDirty) emptyScore += 40;
      if (isPinned) emptyScore += 300;
      if (gitStatus) emptyScore += 150;
      scored.push({
        path: fullPath,
        basename: base,
        dirPath: dir,
        score: emptyScore,
        basenameMatchedIndices: [],
        dirMatchedIndices: [],
        isOpen,
        isActive,
        isDirty,
        isPinned,
        ...gitStatus ? { gitStatus } : {}
      });
      continue;
    }
    const match = fuzzyMatchPath(fileQuery, fullPath);
    if (!match) continue;
    let finalScore = match.score;
    if (isOpen) finalScore += 25;
    if (isPinned) finalScore += 15;
    if (gitStatus) finalScore += 8;
    const dirIndices = [];
    const baseIndices = [];
    for (const idx of match.matchedIndices) {
      if (idx < slashIdx) dirIndices.push(idx);
      else if (idx >= baseStart) baseIndices.push(idx - baseStart);
    }
    scored.push({
      path: fullPath,
      basename: base,
      dirPath: dir,
      score: finalScore,
      basenameMatchedIndices: baseIndices,
      dirMatchedIndices: dirIndices,
      isOpen,
      isActive,
      isDirty,
      isPinned,
      ...gitStatus ? { gitStatus } : {}
    });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.path.localeCompare(b.path);
  });
  return scored.slice(0, limit);
}
function rankQuickOpenSymbols(symbols, symbolQuery, limit = 100) {
  const cappedLimit = Math.max(1, Math.min(250, limit));
  const q = symbolQuery.trim();
  if (!q) {
    return symbols.slice(0, cappedLimit).map((symbol) => ({
      symbol,
      score: 0,
      matchedIndices: []
    }));
  }
  const scored = [];
  for (const symbol of symbols) {
    const match = fuzzyMatchPath(q, symbol.name);
    if (!match) continue;
    scored.push({
      symbol,
      score: match.score,
      matchedIndices: match.matchedIndices
    });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.symbol.line !== b.symbol.line) return a.symbol.line - b.symbol.line;
    return a.symbol.name.localeCompare(b.symbol.name);
  });
  return scored.slice(0, cappedLimit);
}

// examples/plugins/code-explorer-ide/src/client/QuickOpenPalette.tsx
import { jsx as jsx25, jsxs as jsxs23 } from "react/jsx-runtime";
var workspaceIndexCache = /* @__PURE__ */ new Map();
var IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/iu.test(navigator.platform || "");
var SYMBOL_KIND_BADGE = {
  function: "fn",
  class: "cls",
  interface: "iface",
  type: "type",
  enum: "enum",
  method: "mtd",
  const: "const",
  heading: "H",
  property: "prop"
};
function isWorkbenchVisibleInDom2() {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]')
  );
}
function renderHighlighted(text, indices) {
  const segments = splitHighlightSegments(text, indices);
  return segments.map(
    (seg, i) => seg.hit ? /* @__PURE__ */ jsx25("mark", { className: "ce-qo-hit", children: seg.text }, i) : /* @__PURE__ */ jsx25("span", { children: seg.text }, i)
  );
}
function QuickOpenPalette({ projectId, sdk, actions }) {
  const { t } = usePluginI18n();
  const [open, setOpen] = useState15(false);
  const [query, setQuery] = useState15("");
  const [files, setFiles] = useState15([]);
  const [truncated, setTruncated] = useState15(false);
  const [loading, setLoading] = useState15(false);
  const [error, setError] = useState15("");
  const [gitMap, setGitMap] = useState15(() => /* @__PURE__ */ new Map());
  const [activeIndex, setActiveIndex] = useState15(0);
  const triggerRef = useRef13(null);
  const inputRef = useRef13(null);
  const listRef = useRef13(null);
  const fetchGenRef = useRef13(0);
  const prevProjectRef = useRef13(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const [pinnedPaths] = actions.usePinnedFiles(projectId);
  useEffect14(() => {
    if (prevProjectRef.current === projectId) return;
    prevProjectRef.current = projectId;
    fetchGenRef.current += 1;
    setOpen(false);
    setLoading(false);
    setFiles([]);
    setTruncated(false);
    setGitMap(/* @__PURE__ */ new Map());
    setError("");
    setQuery("");
    setActiveIndex(0);
  }, [projectId]);
  const loadWorkspaceIndex = useCallback11(async () => {
    const gen = ++fetchGenRef.current;
    const cached = projectId ? workspaceIndexCache.get(projectId) : void 0;
    if (cached) {
      setFiles([...cached.files]);
      setTruncated(cached.truncated);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");
    void sdk.worker.call("git.status", {}, { projectId }).then((gitRes) => {
      if (gen !== fetchGenRef.current) return;
      const nextGit = /* @__PURE__ */ new Map();
      if (Array.isArray(gitRes?.files)) {
        for (const entry of gitRes.files) {
          const p = String(entry?.path || "").trim();
          const st = String(entry?.workingTreeStatus || entry?.indexStatus || "").trim();
          if (p && st) nextGit.set(p, st);
        }
      }
      setGitMap(nextGit);
    }).catch(() => void 0);
    try {
      const filesRes = await sdk.worker.call(
        "fs.listAllFiles",
        { maxFiles: 5e3 },
        { projectId }
      );
      if (gen !== fetchGenRef.current) return;
      const nextFiles = Array.isArray(filesRes?.files) ? filesRes.files : [];
      const nextTruncated = Boolean(filesRes?.truncated);
      setFiles(nextFiles);
      setTruncated(nextTruncated);
      if (projectId) {
        workspaceIndexCache.delete(projectId);
        workspaceIndexCache.set(projectId, { files: nextFiles, truncated: nextTruncated });
        if (workspaceIndexCache.size > 16) {
          const oldestKey = workspaceIndexCache.keys().next().value;
          if (oldestKey !== void 0) workspaceIndexCache.delete(oldestKey);
        }
      }
    } catch (err) {
      if (gen !== fetchGenRef.current) return;
      if (!cached) {
        setError(err instanceof Error ? err.message : t("quickOpen.listFilesFailed"));
      }
    } finally {
      if (gen === fetchGenRef.current) setLoading(false);
    }
  }, [projectId, sdk]);
  const openPalette = useCallback11(
    (initialQuery = "") => {
      setOpen(true);
      setQuery(initialQuery);
      setActiveIndex(0);
      void loadWorkspaceIndex();
    },
    [loadWorkspaceIndex]
  );
  const closePalette = useCallback11((restoreFocus) => {
    setOpen(false);
    if (restoreFocus) {
      queueMicrotask(() => triggerRef.current?.focus());
    }
  }, []);
  useEffect14(() => {
    return actions.subscribeQuickOpen(() => {
      openPalette();
    });
  }, [actions, openPalette]);
  useEffect14(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "p") {
        if (!isWorkbenchVisibleInDom2()) return;
        event.preventDefault();
        event.stopPropagation();
        if (open) {
          closePalette(true);
        } else {
          openPalette("");
        }
        return;
      }
      if (isGoToLineShortcut(event)) {
        if (!isWorkbenchVisibleInDom2()) return;
        event.preventDefault();
        event.stopPropagation();
        openPalette(":");
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [closePalette, open, openPalette]);
  useEffect14(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (el.value === ":" || el.value === "@") {
        el.setSelectionRange(el.value.length, el.value.length);
      } else {
        el.select();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [open]);
  const openPaths = useMemo16(
    () => editorTabs.state.tabs.map((tab) => tab.path),
    [editorTabs.state.tabs]
  );
  const dirtyPaths = useMemo16(() => {
    const set = /* @__PURE__ */ new Set();
    for (const tab of editorTabs.state.tabs) {
      if (tab.isDirty) set.add(tab.path);
    }
    return set;
  }, [editorTabs.state.tabs]);
  const parsedQuery = useMemo16(() => parseQuickOpenQuery(query), [query]);
  const isSymbolMode = parsedQuery.symbolQuery !== void 0;
  const isLinePromptOnly = !isSymbolMode && query.trim() === ":";
  const activeTab = useMemo16(
    () => editorTabs.state.tabs.find((tab) => tab.path === editorTabs.state.activePath) ?? null,
    [editorTabs.state.activePath, editorTabs.state.tabs]
  );
  const activeSymbols = useMemo16(() => {
    if (!isSymbolMode || !activeTab) return [];
    return extractDocumentSymbols(activeTab.draftContent || activeTab.savedContent, activeTab.path);
  }, [activeTab, isSymbolMode]);
  const symbolItems = useMemo16(
    () => isSymbolMode ? rankQuickOpenSymbols(activeSymbols, parsedQuery.symbolQuery ?? "", 100) : [],
    [activeSymbols, isSymbolMode, parsedQuery.symbolQuery]
  );
  const items = useMemo16(
    () => isSymbolMode || isLinePromptOnly ? [] : rankQuickOpenCandidates({
      files,
      openPaths,
      activePath: editorTabs.state.activePath,
      dirtyPaths,
      pinnedPaths,
      gitStatusByPath: gitMap,
      query,
      limit: 60
    }),
    [
      isSymbolMode,
      isLinePromptOnly,
      files,
      openPaths,
      editorTabs.state.activePath,
      dirtyPaths,
      pinnedPaths,
      gitMap,
      query
    ]
  );
  useEffect14(() => {
    setActiveIndex(0);
  }, [query]);
  const resultCount = isSymbolMode ? symbolItems.length : items.length;
  const safeActiveIndex = resultCount > 0 ? Math.min(activeIndex, resultCount - 1) : 0;
  useEffect14(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector('[data-selected="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);
  const handleSelectItem = useCallback11(
    (item) => {
      actions.openFileSurface(item.path, parsedQuery.line, parsedQuery.column, projectId);
      closePalette(false);
    },
    [actions, closePalette, parsedQuery.column, parsedQuery.line, projectId]
  );
  const handleSelectSymbol = useCallback11(
    (item) => {
      if (!activeTab) return;
      actions.openFileSurface(activeTab.path, item.symbol.line, item.symbol.column, projectId);
      closePalette(false);
    },
    [actions, activeTab, closePalette, projectId]
  );
  const handleConfirm = useCallback11(() => {
    if (isSymbolMode) {
      const targetSym = symbolItems[safeActiveIndex] ?? symbolItems[0];
      if (targetSym) handleSelectSymbol(targetSym);
      return;
    }
    if (!parsedQuery.fileQuery && parsedQuery.line && editorTabs.state.activePath) {
      actions.openFileSurface(
        editorTabs.state.activePath,
        parsedQuery.line,
        parsedQuery.column,
        projectId
      );
      closePalette(false);
      return;
    }
    const target = items[safeActiveIndex] ?? items[0];
    if (target) {
      handleSelectItem(target);
    }
  }, [
    actions,
    safeActiveIndex,
    closePalette,
    editorTabs.state.activePath,
    handleSelectItem,
    handleSelectSymbol,
    isSymbolMode,
    items,
    parsedQuery.column,
    parsedQuery.fileQuery,
    parsedQuery.line,
    projectId,
    symbolItems
  ]);
  const handleDialogKeyDown = (event) => {
    if (event.key === "Tab") {
      const focusable = Array.from(
        event.currentTarget.querySelectorAll(
          'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (!active || active === first || !event.currentTarget.contains(active)) {
          event.preventDefault();
          last?.focus();
        }
      } else if (!active || active === last || !event.currentTarget.contains(active)) {
        event.preventDefault();
        first?.focus();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closePalette(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (resultCount > 0) setActiveIndex((safeActiveIndex + 1) % resultCount);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (resultCount > 0) setActiveIndex((safeActiveIndex - 1 + resultCount) % resultCount);
      return;
    }
    if (event.key === "Home") {
      if (resultCount > 0) {
        event.preventDefault();
        setActiveIndex(0);
      }
      return;
    }
    if (event.key === "End") {
      if (resultCount > 0) {
        event.preventDefault();
        setActiveIndex(resultCount - 1);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      handleConfirm();
    }
  };
  const shortcutLabel = IS_MAC ? "\u2318P" : "Ctrl+P";
  return /* @__PURE__ */ jsxs23("div", { "data-plugin-id": PLUGIN_ID, className: "ce-qo-anchor", children: [
    /* @__PURE__ */ jsxs23(
      "button",
      {
        ref: triggerRef,
        type: "button",
        className: "ce-qo-trigger",
        onClick: () => openPalette(""),
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        title: `${t("quickOpen.title")} (${shortcutLabel})`,
        children: [
          /* @__PURE__ */ jsx25(Search, { size: 12, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx25("span", { className: "ce-qo-trigger-label", children: t("quickOpen.trigger") }),
          /* @__PURE__ */ jsx25("kbd", { className: "ce-qo-kbd", children: shortcutLabel })
        ]
      }
    ),
    open && typeof document !== "undefined" && createPortal6(
      /* @__PURE__ */ jsx25(
        "div",
        {
          "data-plugin-id": PLUGIN_ID,
          className: "ce-qo-backdrop",
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) closePalette(true);
          },
          children: /* @__PURE__ */ jsxs23(
            "div",
            {
              className: "ce-qo-dialog",
              role: "dialog",
              "aria-modal": "true",
              "aria-label": t("quickOpen.title"),
              onKeyDown: handleDialogKeyDown,
              children: [
                /* @__PURE__ */ jsxs23("div", { className: "ce-qo-input-wrap", children: [
                  /* @__PURE__ */ jsx25(Search, { size: 14, className: "ce-qo-input-icon", "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx25(
                    "input",
                    {
                      ref: inputRef,
                      type: "text",
                      className: "ce-qo-input",
                      value: query,
                      onChange: (e) => setQuery(e.target.value),
                      placeholder: t("quickOpen.placeholder"),
                      role: "combobox",
                      "aria-expanded": open,
                      "aria-autocomplete": "list",
                      "aria-label": t("quickOpen.title"),
                      "aria-controls": "ce-qo-listbox",
                      "aria-activedescendant": resultCount > 0 ? `ce-qo-opt-${safeActiveIndex}` : void 0,
                      spellCheck: false
                    }
                  ),
                  query && /* @__PURE__ */ jsx25(
                    "button",
                    {
                      type: "button",
                      className: "ce-icon-btn ce-icon-btn--sm",
                      onClick: () => {
                        setQuery("");
                        inputRef.current?.focus();
                      },
                      "aria-label": t("quickOpen.clearQuery"),
                      title: t("quickOpen.clearQuery"),
                      children: /* @__PURE__ */ jsx25(X, { size: 12, "aria-hidden": "true" })
                    }
                  )
                ] }),
                error ? /* @__PURE__ */ jsx25("div", { className: "ce-qo-status ce-qo-status--error", role: "alert", children: error }) : /* @__PURE__ */ jsx25(
                  "div",
                  {
                    ref: listRef,
                    id: "ce-qo-listbox",
                    className: "ce-qo-list",
                    role: "listbox",
                    "aria-label": "Matching files",
                    children: isSymbolMode ? !activeTab ? /* @__PURE__ */ jsx25("div", { className: "ce-qo-empty", role: "status", children: t("quickOpen.symbolsNoFile") }) : symbolItems.length === 0 ? /* @__PURE__ */ jsx25("div", { className: "ce-qo-empty", role: "status", children: t("quickOpen.symbolsEmpty") }) : symbolItems.map((symItem, idx) => {
                      const selected = idx === safeActiveIndex;
                      return /* @__PURE__ */ jsxs23(
                        "button",
                        {
                          id: `ce-qo-opt-${idx}`,
                          type: "button",
                          role: "option",
                          "aria-selected": selected,
                          "data-selected": selected ? "true" : void 0,
                          className: "ce-qo-item",
                          onMouseEnter: () => setActiveIndex(idx),
                          onClick: () => handleSelectSymbol(symItem),
                          children: [
                            /* @__PURE__ */ jsx25("span", { className: "ce-qo-sym-kind", "data-kind": symItem.symbol.kind, children: SYMBOL_KIND_BADGE[symItem.symbol.kind] }),
                            /* @__PURE__ */ jsx25("span", { className: "ce-qo-item-main", children: /* @__PURE__ */ jsx25("span", { className: "ce-qo-item-name", children: renderHighlighted(symItem.symbol.name, symItem.matchedIndices) }) }),
                            /* @__PURE__ */ jsxs23("span", { className: "ce-qo-sym-line", children: [
                              ":",
                              symItem.symbol.line
                            ] })
                          ]
                        },
                        `${symItem.symbol.kind}:${symItem.symbol.name}:${symItem.symbol.line}`
                      );
                    }) : isLinePromptOnly && editorTabs.state.activePath ? /* @__PURE__ */ jsx25("div", { className: "ce-qo-empty", role: "status", children: t("quickOpen.goToLinePrompt", { path: editorTabs.state.activePath }) }) : loading && items.length === 0 ? /* @__PURE__ */ jsx25("div", { className: "ce-qo-empty", role: "status", children: t("quickOpen.indexing") }) : items.length === 0 ? /* @__PURE__ */ jsx25("div", { className: "ce-qo-empty", role: "status", children: parsedQuery.line && !parsedQuery.fileQuery && editorTabs.state.activePath ? t("quickOpen.jumpActive", {
                      line: parsedQuery.line,
                      path: editorTabs.state.activePath
                    }) : t("quickOpen.noMatches") }) : items.map((item, idx) => {
                      const selected = idx === safeActiveIndex;
                      return /* @__PURE__ */ jsxs23(
                        "button",
                        {
                          id: `ce-qo-opt-${idx}`,
                          type: "button",
                          role: "option",
                          "aria-selected": selected,
                          "data-selected": selected ? "true" : void 0,
                          className: "ce-qo-item",
                          onMouseEnter: () => setActiveIndex(idx),
                          onClick: () => handleSelectItem(item),
                          children: [
                            /* @__PURE__ */ jsx25(FileCode, { size: 13, className: "ce-qo-item-icon", "aria-hidden": "true" }),
                            /* @__PURE__ */ jsxs23("span", { className: "ce-qo-item-main", children: [
                              /* @__PURE__ */ jsx25("span", { className: "ce-qo-item-name", children: renderHighlighted(item.basename, item.basenameMatchedIndices) }),
                              item.dirPath && /* @__PURE__ */ jsx25("span", { className: "ce-qo-item-dir", children: renderHighlighted(item.dirPath, item.dirMatchedIndices) })
                            ] }),
                            /* @__PURE__ */ jsxs23("span", { className: "ce-qo-item-badges", children: [
                              item.isDirty && /* @__PURE__ */ jsx25("span", { className: "ce-pill ce-pill--dirty", children: t("quickOpen.unsaved") }),
                              item.isOpen && !item.isDirty && /* @__PURE__ */ jsx25("span", { className: "ce-pill ce-pill--muted", children: t("quickOpen.open") }),
                              item.isPinned && /* @__PURE__ */ jsx25(Pin, { size: 11, className: "ce-qo-pin-icon", "aria-label": "Pinned" }),
                              item.gitStatus && /* @__PURE__ */ jsx25("span", { className: "ce-qo-git-badge", children: item.gitStatus })
                            ] })
                          ]
                        },
                        item.path
                      );
                    })
                  }
                ),
                /* @__PURE__ */ jsxs23("div", { className: "ce-qo-footer", children: [
                  /* @__PURE__ */ jsx25("span", { children: isSymbolMode ? t("quickOpen.symbolsShown", { count: symbolItems.length }) : parsedQuery.line ? t("quickOpen.jumpLine", {
                    line: `${parsedQuery.line}${parsedQuery.column ? `:${parsedQuery.column}` : ""}`
                  }) : `${t("quickOpen.shown", { count: items.length })}${truncated ? t("quickOpen.capped") : ""}` }),
                  /* @__PURE__ */ jsxs23("span", { className: "ce-qo-footer-hints", children: [
                    /* @__PURE__ */ jsx25("kbd", { className: "ce-qo-kbd", children: "\u2191\u2193" }),
                    " ",
                    t("quickOpen.hintNav"),
                    " \xB7",
                    " ",
                    /* @__PURE__ */ jsx25("kbd", { className: "ce-qo-kbd", children: "\u21B5" }),
                    " ",
                    t("quickOpen.hintOpen"),
                    " \xB7",
                    " ",
                    /* @__PURE__ */ jsx25("kbd", { className: "ce-qo-kbd", children: "Esc" }),
                    " ",
                    t("quickOpen.hintClose")
                  ] })
                ] })
              ]
            }
          )
        }
      ),
      document.body
    )
  ] });
}

// examples/plugins/code-explorer-ide/src/client/WorkspaceSearchSurface.tsx
import { useCallback as useCallback12, useEffect as useEffect15, useMemo as useMemo17, useRef as useRef14, useState as useState16 } from "react";
import { jsx as jsx26, jsxs as jsxs24 } from "react/jsx-runtime";
var MAX_SEARCH_TEXTAREA_HEIGHT = 112;
function syncTextareaHeight(el) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, MAX_SEARCH_TEXTAREA_HEIGHT)}px`;
}
function renderPreviewWithReplace(preview, matchText, showReplace, replaceQuery, caseSensitive) {
  if (!matchText) {
    return /* @__PURE__ */ jsx26("span", { className: "ce-row-label", children: preview });
  }
  const normalizedLines = matchText.replace(/\r\n?/gu, "\n").split("\n");
  const firstLineMatch = normalizedLines[0] ?? "";
  const extraLines = normalizedLines.length - 1;
  const replacePreview = replaceQuery.replace(/\r\n?/gu, "\n").split("\n")[0] ?? "";
  const hay = caseSensitive ? preview : preview.toLowerCase();
  const needle = caseSensitive ? firstLineMatch : firstLineMatch.toLowerCase();
  const idx = firstLineMatch ? hay.indexOf(needle) : -1;
  if (idx < 0) {
    return /* @__PURE__ */ jsxs24("span", { className: "ce-row-label", children: [
      preview,
      extraLines > 0 ? /* @__PURE__ */ jsxs24("span", { className: "ce-search-multiline-badge", children: [
        "+",
        extraLines,
        "L"
      ] }) : null
    ] });
  }
  const before = preview.slice(0, idx);
  const actual = preview.slice(idx, idx + firstLineMatch.length);
  const after = preview.slice(idx + firstLineMatch.length);
  return /* @__PURE__ */ jsxs24("span", { className: "ce-row-label", children: [
    before,
    /* @__PURE__ */ jsx26("mark", { className: showReplace ? "ce-search-hit ce-search-hit--del" : "ce-search-hit", children: actual }),
    showReplace && replaceQuery !== "" ? /* @__PURE__ */ jsx26("ins", { className: "ce-search-hit ce-search-hit--ins", children: replacePreview }) : null,
    after,
    extraLines > 0 ? /* @__PURE__ */ jsxs24("span", { className: "ce-search-multiline-badge", children: [
      "+",
      extraLines,
      "L"
    ] }) : null
  ] });
}
function WorkspaceSearchSurface({
  projectId,
  sdk,
  actions,
  variant = "surface"
}) {
  const { t } = usePluginI18n();
  const searchPanel = actions.useWorkspaceSearch(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const {
    query,
    replaceQuery,
    caseSensitive,
    wholeWord,
    useRegex,
    includePattern,
    excludePattern,
    showReplace,
    showFilters,
    executedParams,
    result,
    error
  } = searchPanel.state;
  const [loading, setLoading] = useState16(false);
  const [replacing, setReplacing] = useState16(false);
  const [pendingReplaceAll, setPendingReplaceAll] = useState16(null);
  const [replaceSummary, setReplaceSummary] = useState16("");
  const [activeMatchIndex, setActiveMatchIndex] = useState16(-1);
  const searchGenRef = useRef14(0);
  const searchInputRef = useRef14(null);
  const replaceInputRef = useRef14(null);
  const resultsRef = useRef14(null);
  const queryRef = useRef14(query);
  queryRef.current = query;
  const confirmCancelRef = useRef14(null);
  const editorTabsRef = useRef14(editorTabs);
  editorTabsRef.current = editorTabs;
  useEffect15(() => {
    searchGenRef.current += 1;
    setLoading(false);
    setReplacing(false);
    setPendingReplaceAll(null);
    setReplaceSummary("");
    return () => {
      searchGenRef.current += 1;
    };
  }, [projectId]);
  const dirtyTabSet = useMemo17(() => {
    const set = /* @__PURE__ */ new Set();
    for (const tab of editorTabs.state.tabs) {
      if (tab.isDirty) set.add(tab.path);
    }
    return set;
  }, [editorTabs.state.tabs]);
  const isResultStale = Boolean(
    result && executedParams && (executedParams.query !== query.trim() || executedParams.caseSensitive !== caseSensitive || executedParams.wholeWord !== wholeWord || executedParams.useRegex !== useRegex || executedParams.includePattern !== includePattern.trim() || executedParams.excludePattern !== excludePattern.trim())
  );
  useEffect15(() => {
    if (isResultStale && pendingReplaceAll) {
      setPendingReplaceAll(null);
    }
  }, [isResultStale, pendingReplaceAll]);
  useEffect15(() => {
    syncTextareaHeight(searchInputRef.current);
  }, [query]);
  useEffect15(() => {
    if (showReplace) {
      syncTextareaHeight(replaceInputRef.current);
    }
  }, [replaceQuery, showReplace]);
  useEffect15(() => {
    if (!pendingReplaceAll) return;
    requestAnimationFrame(() => {
      confirmCancelRef.current?.focus();
    });
  }, [pendingReplaceAll]);
  const executeSearch = useCallback12(
    async (explicitQuery) => {
      const q = (explicitQuery ?? query).trim();
      if (!q) return;
      const gen = ++searchGenRef.current;
      setLoading(true);
      setPendingReplaceAll(null);
      searchPanel.setError("");
      try {
        const res = await sdk.worker.call(
          "search.grep",
          {
            query: q,
            caseSensitive,
            wholeWord,
            regex: useRegex,
            include: includePattern.trim() || void 0,
            exclude: excludePattern.trim() || void 0,
            maxMatches: 120
          },
          { projectId }
        );
        if (searchGenRef.current !== gen) return;
        searchPanel.setResult(res, {
          query: q,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern: includePattern.trim(),
          excludePattern: excludePattern.trim()
        });
      } catch (err) {
        if (searchGenRef.current !== gen) return;
        searchPanel.setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (searchGenRef.current === gen) {
          setLoading(false);
        }
      }
    },
    [caseSensitive, excludePattern, includePattern, query, sdk, searchPanel, useRegex, wholeWord]
  );
  const runSearch = (e) => {
    e?.preventDefault();
    setReplaceSummary("");
    void executeSearch();
  };
  const grouped = useMemo17(() => {
    const map = /* @__PURE__ */ new Map();
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    for (const m of matches) {
      const list = map.get(m.path) ?? [];
      list.push(m);
      map.set(m.path, list);
    }
    return [...map.entries()];
  }, [result]);
  const flatMatches = useMemo17(() => {
    const out = [];
    for (const [, list] of grouped) {
      for (const m of list) out.push(m);
    }
    return out;
  }, [grouped]);
  const flatMatchIndexByKey = useMemo17(() => {
    const map = /* @__PURE__ */ new Map();
    flatMatches.forEach((m, idx) => {
      map.set(`${m.path}:${m.line}:${m.column}`, idx);
    });
    return map;
  }, [flatMatches]);
  useEffect15(() => {
    setActiveMatchIndex(-1);
  }, [result, projectId]);
  useEffect15(() => {
    return actions.subscribeFocusSearch((opts) => {
      const input = searchInputRef.current;
      if (!input || input.offsetParent === null) return;
      if (opts?.showReplace) {
        searchPanel.setShowReplace(true);
        setPendingReplaceAll(null);
        if (queryRef.current.trim()) {
          requestAnimationFrame(() => {
            const rep = replaceInputRef.current;
            if (rep && rep.offsetParent !== null) {
              rep.focus();
              rep.select();
            } else {
              input.focus();
              input.select();
            }
          });
          return;
        }
      }
      input.focus();
      input.select();
    });
  }, [actions, searchPanel]);
  useEffect15(() => {
    if (activeMatchIndex < 0 || !resultsRef.current) return;
    const activeEl = resultsRef.current.querySelector('[data-active="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeMatchIndex]);
  const handleSearchKeyDown = useCallback12(
    (event, fromInput) => {
      if (pendingReplaceAll) return;
      if (fromInput && event.key === "Enter") {
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
          return;
        }
        if (activeMatchIndex < 0) {
          event.preventDefault();
          setReplaceSummary("");
          void executeSearch();
          return;
        }
      }
      if (fromInput && activeMatchIndex < 0 && (event.key === "ArrowUp" || event.key === "ArrowDown") && queryRef.current.includes("\n")) {
        return;
      }
      const nav = resolveListNavigationKey(event.key, activeMatchIndex, flatMatches.length);
      if (nav.action === "move") {
        event.preventDefault();
        setActiveMatchIndex(nav.nextIndex);
      } else if (nav.action === "select") {
        const match = flatMatches[nav.nextIndex];
        if (match) {
          event.preventDefault();
          actions.openFileSurface(match.path, match.line, match.column, projectId);
        }
      } else if (nav.action === "escape") {
        event.preventDefault();
        if (activeMatchIndex >= 0) {
          setActiveMatchIndex(-1);
          searchInputRef.current?.focus();
        } else {
          focusMonacoEditorInput();
        }
      }
    },
    [actions, activeMatchIndex, executeSearch, flatMatches, pendingReplaceAll, projectId]
  );
  const hasActiveFilters = Boolean(includePattern.trim() || excludePattern.trim());
  const totalMatches = result?.matches?.length ?? 0;
  const performReplace = useCallback12(
    async (options) => {
      const q = query.trim();
      if (!q || replacing || options.paths.length === 0) return;
      const liveDirtySet = new Set(
        editorTabsRef.current.state.tabs.filter((t2) => t2.isDirty).map((t2) => t2.path)
      );
      const liveSkip = new Set(options.skipPaths ?? []);
      const livePaths = [];
      for (const p of options.paths) {
        if (liveDirtySet.has(p)) liveSkip.add(p);
        else livePaths.push(p);
      }
      if (livePaths.length === 0) {
        const msg = t("search.skippedAllDirty");
        setPendingReplaceAll(null);
        setReplaceSummary(msg);
        sdk.ui.toast({ message: msg, tone: "warning", durationMs: 2800 });
        return;
      }
      const gen = ++searchGenRef.current;
      setReplacing(true);
      setPendingReplaceAll(null);
      searchPanel.setError("");
      try {
        const res = await sdk.worker.call(
          "search.replace",
          {
            query: q,
            replacement: replaceQuery,
            caseSensitive,
            wholeWord,
            regex: useRegex,
            paths: livePaths,
            skipPaths: [...liveSkip],
            singleMatch: options.singleMatch
          },
          { projectId }
        );
        if (searchGenRef.current !== gen) return;
        const currentTabs = editorTabsRef.current;
        for (const replaced of res.replacedFiles ?? []) {
          const openTab = getEditorTab(currentTabs.state, replaced.path);
          if (openTab && !openTab.isDirty) {
            currentTabs.markLoaded(replaced.path, replaced.content, {
              mtimeMs: replaced.mtimeMs,
              fileSize: replaced.fileSize,
              forceReload: true
            });
          }
        }
        const dirtySkippedSet = /* @__PURE__ */ new Set([
          ...liveSkip,
          ...(res.skippedFiles ?? []).filter((f) => f.reason === "dirty-tab").map((f) => f.path)
        ]);
        const otherSkippedCount = (res.skippedFiles ?? []).filter(
          (f) => f.reason !== "dirty-tab"
        ).length;
        const skipNotes = [];
        if (dirtySkippedSet.size > 0) {
          skipNotes.push(t("search.skipDirtyNote", { count: dirtySkippedSet.size }));
        }
        if (otherSkippedCount > 0) {
          skipNotes.push(t("search.skipOtherNote", { count: otherSkippedCount }));
        }
        const hasSkips = skipNotes.length > 0;
        const msg = hasSkips ? t("search.replacedWithSkips", {
          count: res.totalReplacements,
          files: res.replacedFiles.length,
          notes: skipNotes.join(", ")
        }) : t("search.replacedDone", {
          count: res.totalReplacements,
          files: res.replacedFiles.length
        });
        setReplaceSummary(msg);
        sdk.ui.toast({
          message: msg,
          tone: hasSkips ? "warning" : "info",
          durationMs: hasSkips ? 3400 : 2200
        });
        const refreshed = await sdk.worker.call(
          "search.grep",
          {
            query: q,
            caseSensitive,
            wholeWord,
            regex: useRegex,
            include: includePattern.trim() || void 0,
            exclude: excludePattern.trim() || void 0,
            maxMatches: 120
          },
          { projectId }
        );
        if (searchGenRef.current !== gen) return;
        searchPanel.setResult(refreshed, {
          query: q,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern: includePattern.trim(),
          excludePattern: excludePattern.trim()
        });
      } catch (err) {
        if (searchGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        searchPanel.setError(message);
        sdk.ui.toast({ message, tone: "error", durationMs: 3200 });
      } finally {
        if (searchGenRef.current === gen) {
          setReplacing(false);
        }
      }
    },
    [
      caseSensitive,
      excludePattern,
      includePattern,
      query,
      replaceQuery,
      replacing,
      sdk,
      searchPanel,
      useRegex,
      wholeWord
    ]
  );
  const handleRequestReplaceAll = () => {
    if (grouped.length === 0 || !query.trim() || replacing) return;
    const eligiblePaths = [];
    const dirtyPaths = [];
    let eligibleMatchCount = 0;
    for (const [filePath, list] of grouped) {
      if (dirtyTabSet.has(filePath)) {
        dirtyPaths.push(filePath);
      } else {
        eligiblePaths.push(filePath);
        eligibleMatchCount += list.length;
      }
    }
    setPendingReplaceAll({
      eligiblePaths,
      dirtyPaths,
      eligibleMatchCount,
      truncated: Boolean(result?.truncated),
      truncatedReason: result?.truncatedReason ?? null
    });
  };
  const handleReplaceSingleFile = (filePath) => {
    if (dirtyTabSet.has(filePath)) {
      const msg = t("search.skippedSingleDirty", { name: basename(filePath) });
      setReplaceSummary(msg);
      sdk.ui.toast({ message: msg, tone: "warning", durationMs: 2800 });
      return;
    }
    void performReplace({ paths: [filePath] });
  };
  const handleReplaceSingleMatch = (match) => {
    if (dirtyTabSet.has(match.path)) {
      const msg = t("search.skippedSingleDirty", { name: basename(match.path) });
      setReplaceSummary(msg);
      sdk.ui.toast({ message: msg, tone: "warning", durationMs: 2800 });
      return;
    }
    void performReplace({
      paths: [match.path],
      singleMatch: {
        line: match.line,
        column: match.column,
        expectedText: match.matchText
      }
    });
  };
  return /* @__PURE__ */ jsxs24(
    "div",
    {
      "data-plugin-id": PLUGIN_ID,
      className: variant === "sidebar" ? "ce-surface ce-surface--sidebar-search" : "ce-surface",
      children: [
        /* @__PURE__ */ jsxs24("form", { className: "ce-search-form", onSubmit: runSearch, children: [
          /* @__PURE__ */ jsxs24("div", { className: "ce-search-row", children: [
            /* @__PURE__ */ jsx26(
              "button",
              {
                type: "button",
                className: "ce-icon-btn ce-search-toggle-replace",
                "aria-expanded": showReplace,
                "aria-label": t("search.toggleReplace"),
                title: t("search.toggleReplace"),
                onClick: () => {
                  searchPanel.setShowReplace(!showReplace);
                  setPendingReplaceAll(null);
                },
                children: showReplace ? /* @__PURE__ */ jsx26(ChevronDown, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx26(ChevronRight, { size: 13, "aria-hidden": "true" })
              }
            ),
            /* @__PURE__ */ jsx26(
              "textarea",
              {
                ref: searchInputRef,
                rows: 1,
                className: "ce-input ce-input--search ce-input--multiline",
                value: query,
                onChange: (e) => {
                  setActiveMatchIndex(-1);
                  searchPanel.setQuery(e.target.value);
                },
                onKeyDown: (e) => handleSearchKeyDown(e, true),
                placeholder: t("search.placeholder"),
                "aria-label": t("search.placeholder"),
                "aria-activedescendant": activeMatchIndex >= 0 ? `ce-search-match-${activeMatchIndex}` : void 0,
                spellCheck: false
              }
            )
          ] }),
          showReplace && /* @__PURE__ */ jsxs24("div", { className: "ce-search-row ce-search-row--replace", children: [
            /* @__PURE__ */ jsx26(
              "textarea",
              {
                ref: replaceInputRef,
                rows: 1,
                className: "ce-input ce-input--replace ce-input--multiline",
                value: replaceQuery,
                onChange: (e) => searchPanel.setReplaceQuery(e.target.value),
                placeholder: t("search.replacePlaceholder"),
                "aria-label": t("search.replacePlaceholder"),
                spellCheck: false
              }
            ),
            /* @__PURE__ */ jsxs24(
              "button",
              {
                type: "button",
                className: "ce-btn ce-btn-outline ce-search-replace-all-btn",
                disabled: replacing || loading || grouped.length === 0 || !query.trim() || isResultStale,
                onClick: handleRequestReplaceAll,
                title: isResultStale ? t("search.replaceStaleTitle") : t("search.replaceAllTitle"),
                children: [
                  /* @__PURE__ */ jsx26(ReplaceAll, { size: 12, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx26("span", { children: t("search.replaceAll") })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ jsxs24("div", { className: "ce-search-controls", children: [
            /* @__PURE__ */ jsxs24("div", { className: "ce-search-flags", children: [
              /* @__PURE__ */ jsx26(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-outline ce-search-flag-btn",
                  "data-active": caseSensitive,
                  "aria-pressed": caseSensitive,
                  onClick: () => searchPanel.setCaseSensitive(!caseSensitive),
                  title: t("search.caseSensitive"),
                  children: "Aa"
                }
              ),
              /* @__PURE__ */ jsx26(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-outline ce-search-flag-btn",
                  "data-active": wholeWord,
                  "aria-pressed": wholeWord,
                  onClick: () => searchPanel.setWholeWord(!wholeWord),
                  title: t("search.wholeWord"),
                  children: /* @__PURE__ */ jsx26("span", { className: "ce-search-word-glyph", children: "ab" })
                }
              ),
              /* @__PURE__ */ jsx26(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-outline ce-search-flag-btn",
                  "data-active": useRegex,
                  "aria-pressed": useRegex,
                  onClick: () => searchPanel.setUseRegex(!useRegex),
                  title: t("search.regex"),
                  children: ".*"
                }
              ),
              /* @__PURE__ */ jsx26(
                "button",
                {
                  type: "button",
                  className: "ce-btn ce-btn-outline ce-search-flag-btn",
                  "data-active": showFilters || hasActiveFilters,
                  "aria-expanded": showFilters,
                  "aria-label": t("search.toggleFilters"),
                  onClick: () => searchPanel.setShowFilters(!showFilters),
                  title: t("search.toggleFilters"),
                  children: /* @__PURE__ */ jsx26(Funnel, { size: 11, "aria-hidden": "true" })
                }
              )
            ] }),
            /* @__PURE__ */ jsxs24(
              "button",
              {
                type: "submit",
                className: "ce-btn ce-btn-primary",
                disabled: loading || replacing || !query.trim(),
                children: [
                  /* @__PURE__ */ jsx26(Search, { size: 12, "aria-hidden": "true" }),
                  loading ? t("search.searching") : t("search.searchBtn")
                ]
              }
            )
          ] }),
          showFilters && /* @__PURE__ */ jsxs24("div", { className: "ce-search-filters", children: [
            /* @__PURE__ */ jsxs24("label", { className: "ce-search-filter-field", children: [
              /* @__PURE__ */ jsx26("span", { className: "ce-search-filter-label", children: t("search.filesToInclude") }),
              /* @__PURE__ */ jsx26(
                "input",
                {
                  type: "text",
                  className: "ce-input ce-input--filter",
                  value: includePattern,
                  onChange: (e) => searchPanel.setIncludePattern(e.target.value),
                  placeholder: t("search.includePlaceholder"),
                  spellCheck: false
                }
              )
            ] }),
            /* @__PURE__ */ jsxs24("label", { className: "ce-search-filter-field", children: [
              /* @__PURE__ */ jsx26("span", { className: "ce-search-filter-label", children: t("search.filesToExclude") }),
              /* @__PURE__ */ jsx26(
                "input",
                {
                  type: "text",
                  className: "ce-input ce-input--filter",
                  value: excludePattern,
                  onChange: (e) => searchPanel.setExcludePattern(e.target.value),
                  placeholder: t("search.excludePlaceholder"),
                  spellCheck: false
                }
              )
            ] })
          ] })
        ] }),
        pendingReplaceAll && /* @__PURE__ */ jsxs24(
          "div",
          {
            className: "ce-replace-confirm",
            role: "alertdialog",
            "aria-label": t("search.confirmReplaceAria"),
            onKeyDown: (e) => {
              if (e.key === "Escape" && !replacing) {
                e.stopPropagation();
                setPendingReplaceAll(null);
              }
            },
            children: [
              /* @__PURE__ */ jsxs24("div", { className: "ce-replace-confirm-hdr", children: [
                /* @__PURE__ */ jsx26(TriangleExclamationPoint, { size: 13, className: "ce-dialog-warn-icon", "aria-hidden": "true" }),
                /* @__PURE__ */ jsx26("span", { children: pendingReplaceAll.eligiblePaths.length > 0 ? t("search.confirmReplaceTitle", {
                  matches: pendingReplaceAll.eligibleMatchCount,
                  files: pendingReplaceAll.eligiblePaths.length
                }) : t("search.confirmReplaceAllDirty") })
              ] }),
              pendingReplaceAll.truncated && /* @__PURE__ */ jsx26("p", { className: "ce-replace-confirm-note", children: t("search.confirmReplaceCapped", {
                reason: pendingReplaceAll.truncatedReason === "maxFiles" ? t("search.cappedReasonFiles") : t("search.cappedReasonMatches"),
                files: pendingReplaceAll.eligiblePaths.length
              }) }),
              pendingReplaceAll.dirtyPaths.length > 0 && /* @__PURE__ */ jsxs24("div", { className: "ce-replace-confirm-dirty", children: [
                /* @__PURE__ */ jsx26("strong", { children: t("search.confirmReplaceSkipping", { count: pendingReplaceAll.dirtyPaths.length }) }),
                /* @__PURE__ */ jsxs24("ul", { className: "ce-dialog-dirty-list", children: [
                  pendingReplaceAll.dirtyPaths.slice(0, 5).map((p) => /* @__PURE__ */ jsx26("li", { children: p }, p)),
                  pendingReplaceAll.dirtyPaths.length > 5 && /* @__PURE__ */ jsx26("li", { children: t("search.confirmReplaceMore", {
                    count: pendingReplaceAll.dirtyPaths.length - 5
                  }) })
                ] })
              ] }),
              /* @__PURE__ */ jsxs24("div", { className: "ce-replace-confirm-actions", children: [
                /* @__PURE__ */ jsx26(
                  "button",
                  {
                    ref: confirmCancelRef,
                    type: "button",
                    className: "ce-btn ce-btn-outline",
                    disabled: replacing,
                    onClick: () => setPendingReplaceAll(null),
                    children: t("explorer.cancel")
                  }
                ),
                /* @__PURE__ */ jsx26(
                  "button",
                  {
                    type: "button",
                    className: "ce-btn ce-btn-primary",
                    disabled: replacing || pendingReplaceAll.eligiblePaths.length === 0,
                    onClick: () => void performReplace({
                      paths: pendingReplaceAll.eligiblePaths,
                      skipPaths: pendingReplaceAll.dirtyPaths
                    }),
                    children: replacing ? t("search.replacing") : t("search.confirmReplaceBtn")
                  }
                )
              ] })
            ]
          }
        ),
        error && /* @__PURE__ */ jsx26("div", { className: "ce-error", role: "alert", children: error }),
        replaceSummary && !error && /* @__PURE__ */ jsx26("div", { className: "ce-search-replace-status", role: "status", children: replaceSummary }),
        result ? /* @__PURE__ */ jsx26("div", { className: "ce-search-summary", children: `${t("search.summary", {
          matches: totalMatches,
          files: grouped.length,
          scanned: result.scannedFiles || 0
        })}${result.truncated ? t("search.summaryCapped") : ""}${isResultStale ? t("search.summaryStale") : ""}` }) : /* @__PURE__ */ jsx26("div", { className: "ce-search-summary", children: t("search.tip") }),
        /* @__PURE__ */ jsx26(
          "div",
          {
            ref: resultsRef,
            className: "ce-search-results",
            onKeyDown: (e) => handleSearchKeyDown(e, false),
            children: grouped.map(([filePath, list]) => {
              const isFileDirty = dirtyTabSet.has(filePath);
              return /* @__PURE__ */ jsxs24("div", { className: "ce-search-group", children: [
                /* @__PURE__ */ jsxs24("div", { className: "ce-search-group-hdr", title: filePath, children: [
                  /* @__PURE__ */ jsx26("span", { className: "ce-search-group-path", children: filePath }),
                  /* @__PURE__ */ jsxs24("span", { className: "ce-search-group-right", children: [
                    isFileDirty && /* @__PURE__ */ jsx26("span", { className: "ce-pill ce-pill--dirty", title: t("search.unsavedFileTitle"), children: t("search.unsaved") }),
                    /* @__PURE__ */ jsx26("span", { className: "ce-pill ce-pill--muted", children: list.length }),
                    showReplace && /* @__PURE__ */ jsx26(
                      "button",
                      {
                        type: "button",
                        className: "ce-icon-btn ce-icon-btn--sm",
                        disabled: replacing || isFileDirty || isResultStale,
                        title: isFileDirty ? t("search.saveBeforeReplaceTitle") : t("search.replaceInFileTitle", { name: basename(filePath) }),
                        "aria-label": t("search.replaceInFileAria", { path: filePath }),
                        onClick: () => handleReplaceSingleFile(filePath),
                        children: /* @__PURE__ */ jsx26(ReplaceAll, { size: 11, "aria-hidden": "true" })
                      }
                    )
                  ] })
                ] }),
                list.map((m) => {
                  const matchKey = `${m.path}:${m.line}:${m.column}`;
                  const flatIdx = flatMatchIndexByKey.get(matchKey) ?? -1;
                  const isActive = flatIdx >= 0 && flatIdx === activeMatchIndex;
                  return /* @__PURE__ */ jsxs24("div", { className: "ce-search-match-row", children: [
                    /* @__PURE__ */ jsxs24(
                      "button",
                      {
                        id: flatIdx >= 0 ? `ce-search-match-${flatIdx}` : void 0,
                        type: "button",
                        className: "ce-row ce-search-match",
                        "data-active": isActive ? "true" : void 0,
                        "aria-current": isActive ? "true" : void 0,
                        onMouseEnter: () => {
                          if (flatIdx >= 0) setActiveMatchIndex(flatIdx);
                        },
                        onClick: () => {
                          if (flatIdx >= 0) setActiveMatchIndex(flatIdx);
                          actions.openFileSurface(m.path, m.line, m.column, projectId);
                        },
                        children: [
                          /* @__PURE__ */ jsx26("span", { className: "ce-search-line", children: `:${m.line}` }),
                          renderPreviewWithReplace(
                            m.preview,
                            m.matchText,
                            showReplace,
                            replaceQuery,
                            caseSensitive
                          )
                        ]
                      }
                    ),
                    showReplace && /* @__PURE__ */ jsx26(
                      "button",
                      {
                        type: "button",
                        className: "ce-icon-btn ce-icon-btn--sm ce-search-match-replace-btn",
                        disabled: replacing || isFileDirty || isResultStale,
                        title: isFileDirty ? t("search.saveBeforeReplaceTitle") : t("search.replaceMatchTitle", { line: m.line }),
                        "aria-label": t("search.replaceMatchAria", { path: m.path, line: m.line }),
                        onClick: () => handleReplaceSingleMatch(m),
                        children: /* @__PURE__ */ jsx26(Replace, { size: 11, "aria-hidden": "true" })
                      }
                    )
                  ] }, matchKey);
                })
              ] }, filePath);
            })
          }
        )
      ]
    }
  );
}

// examples/plugins/code-explorer-ide/src/client/index.tsx
import { jsx as jsx27 } from "react/jsx-runtime";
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
var quickOpenListeners = /* @__PURE__ */ new Set();
var focusSearchListeners = /* @__PURE__ */ new Set();
var focusOutlineListeners = /* @__PURE__ */ new Set();
var revealInExplorerListeners = /* @__PURE__ */ new Set();
var EMPTY_DIAGNOSTICS = {
  diagnostics: [],
  lspDiagnostics: [],
  truncated: false
};
function buildMergedProjectDiagnostics(lspDiagnostics, editorDiagnosticsByPath) {
  if (editorDiagnosticsByPath.size === 0) return lspDiagnostics;
  const merged = [...lspDiagnostics];
  const seen = new Set(
    lspDiagnostics.map((d) => `${d.path}:${d.line}:${d.column}:${d.severity}:${d.message}`)
  );
  for (const items of editorDiagnosticsByPath.values()) {
    for (const item of items) {
      const key = `${item.path}:${item.line}:${item.column}:${item.severity}:${item.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }
  return merged;
}
function diagnosticsListEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (!x || !y || x.path !== y.path || x.line !== y.line || x.column !== y.column || x.endLine !== y.endLine || x.endColumn !== y.endColumn || x.severity !== y.severity || x.message !== y.message || x.source !== y.source || x.code !== y.code) {
      return false;
    }
  }
  return true;
}
var EMPTY_REFERENCES_PANEL = {
  activeTab: "problems",
  referencesState: null
};
var EMPTY_WORKSPACE_SEARCH = {
  query: "",
  replaceQuery: "",
  caseSensitive: false,
  wholeWord: false,
  useRegex: false,
  includePattern: "",
  excludePattern: "",
  showReplace: false,
  showFilters: false,
  executedParams: null,
  result: null,
  error: ""
};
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
  async function updatePinnedList(projectId, updater) {
    const scope = scopeKey(projectId);
    const current = pinnedByProject.get(scope) ?? [];
    const next = updater(current);
    if (next === current) return;
    pinnedByProject.set(scope, next);
    for (const fn of pinnedListeners) fn(scope, next);
    try {
      await sdk.storage.put(PINNED_STORAGE_KEY, next, scope);
    } catch {
    }
  }
  function usePinnedFiles(projectId) {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState17(() => ({
      scope,
      value: pinnedByProject.get(scope) ?? []
    }));
    const pinned = entry.scope === scope ? entry.value : pinnedByProject.get(scope) ?? [];
    useEffect16(() => {
      let alive = true;
      setEntry({ scope, value: pinnedByProject.get(scope) ?? [] });
      const onChange = (changedScope, nextList) => {
        if (alive && changedScope === scope) setEntry({ scope, value: nextList });
      };
      pinnedListeners.add(onChange);
      void loadPinned(projectId);
      return () => {
        alive = false;
        pinnedListeners.delete(onChange);
      };
    }, [projectId, scope]);
    const toggle = useCallback13(
      (filePath) => {
        void togglePinned(projectId, filePath);
      },
      [projectId]
    );
    return [pinned, toggle];
  }
  const diagChannels = /* @__PURE__ */ new Map();
  function publishDiagChannel(channel) {
    channel.snapshot = {
      diagnostics: buildMergedProjectDiagnostics(
        channel.lspDiagnostics,
        channel.editorDiagnosticsByPath
      ),
      lspDiagnostics: channel.lspDiagnostics,
      truncated: channel.truncated
    };
    for (const listener of channel.listeners) listener(channel.snapshot);
  }
  function getOrCreateDiagChannel(projectId) {
    const existing = diagChannels.get(projectId);
    if (existing) return existing;
    const channel = {
      lspDiagnostics: [],
      editorDiagnosticsByPath: /* @__PURE__ */ new Map(),
      truncated: false,
      snapshot: EMPTY_DIAGNOSTICS,
      listeners: /* @__PURE__ */ new Set(),
      unsubscribe: null,
      disposed: false
    };
    diagChannels.set(projectId, channel);
    const diagApi = sdk.workbench?.diagnostics;
    if (diagApi) {
      const pushedPaths = /* @__PURE__ */ new Set();
      void diagApi.list({ projectId, limit: 200 }).then((res) => {
        if (channel.disposed || !res.ok) return;
        const preserved = pushedPaths.size > 0 ? channel.lspDiagnostics.filter((item) => pushedPaths.has(item.path)) : [];
        const freshFromList = pushedPaths.size > 0 ? res.data.diagnostics.filter((item) => !pushedPaths.has(item.path)) : res.data.diagnostics;
        channel.lspDiagnostics = [...freshFromList, ...preserved];
        channel.truncated = Boolean(res.data.truncated);
        publishDiagChannel(channel);
      }).catch(() => void 0);
      channel.unsubscribe = diagApi.onDidChange(
        (event) => {
          if (channel.disposed) return;
          pushedPaths.add(event.path);
          channel.lspDiagnostics = mergeFileDiagnostics(
            channel.lspDiagnostics,
            event.path,
            event.diagnostics
          );
          publishDiagChannel(channel);
        },
        { projectId }
      );
    }
    return channel;
  }
  function reportEditorDiagnostics(projectId, filePath, diagnostics) {
    if (!projectId || !filePath) return;
    const channel = getOrCreateDiagChannel(projectId);
    const prev = channel.editorDiagnosticsByPath.get(filePath) ?? [];
    if (diagnosticsListEqual(prev, diagnostics)) return;
    if (diagnostics.length === 0) {
      channel.editorDiagnosticsByPath.delete(filePath);
    } else {
      channel.editorDiagnosticsByPath.set(filePath, diagnostics);
    }
    publishDiagChannel(channel);
  }
  function releaseDiagChannelIfIdle(projectId) {
    const channel = diagChannels.get(projectId);
    if (!channel || channel.listeners.size > 0) return;
    channel.disposed = true;
    channel.unsubscribe?.();
    channel.unsubscribe = null;
    diagChannels.delete(projectId);
  }
  cleanupDisposables.push(() => {
    for (const channel of diagChannels.values()) {
      channel.disposed = true;
      channel.unsubscribe?.();
    }
    diagChannels.clear();
  });
  function useProjectDiagnostics(projectId) {
    const scope = scopeKey(projectId);
    const readCurrent = () => projectId ? diagChannels.get(projectId)?.snapshot ?? EMPTY_DIAGNOSTICS : EMPTY_DIAGNOSTICS;
    const [entry, setEntry] = useState17(() => ({ scope, value: readCurrent() }));
    const snapshot = entry.scope === scope ? entry.value : readCurrent();
    useEffect16(() => {
      if (!projectId) {
        setEntry({ scope, value: EMPTY_DIAGNOSTICS });
        return;
      }
      const channel = getOrCreateDiagChannel(projectId);
      setEntry({ scope, value: channel.snapshot });
      const listener = (next) => setEntry({ scope, value: next });
      channel.listeners.add(listener);
      return () => {
        channel.listeners.delete(listener);
        releaseDiagChannelIfIdle(projectId);
      };
    }, [projectId, scope]);
    return snapshot;
  }
  const groupsByProject = /* @__PURE__ */ new Map();
  const tabsListeners = /* @__PURE__ */ new Set();
  const tabsHydratedScopes = /* @__PURE__ */ new Set();
  const tabsAutoOpenedScopes = /* @__PURE__ */ new Set();
  const tabsLoadPromises = /* @__PURE__ */ new Map();
  let tabsStoreDisposed = false;
  function getGroupsState(projectId) {
    return groupsByProject.get(scopeKey(projectId)) ?? createEmptyEditorGroupsState();
  }
  function projectGroupsToTabsState(groupsState) {
    const activeGroup = getActiveGroup(groupsState);
    const tabs = getGroupTabEntries(groupsState, activeGroup);
    return groupsState.recentlyClosed && groupsState.recentlyClosed.length > 0 ? { tabs, activePath: activeGroup.activePath, recentlyClosed: groupsState.recentlyClosed } : { tabs, activePath: activeGroup.activePath };
  }
  function persistGroupsState(scope, state) {
    if (tabsStoreDisposed) return;
    const payload = serializeEditorGroups(state);
    void Promise.resolve(sdk.storage?.put?.(OPEN_TABS_STORAGE_KEY, payload, scope)).catch(
      () => void 0
    );
  }
  function loadPersistedTabs(projectId) {
    const scope = scopeKey(projectId);
    if (tabsHydratedScopes.has(scope)) return Promise.resolve();
    const existingPromise = tabsLoadPromises.get(scope);
    if (existingPromise) return existingPromise;
    const task = (async () => {
      try {
        const item = await sdk.storage?.get?.(OPEN_TABS_STORAGE_KEY, scope);
        if (tabsStoreDisposed) return;
        const persisted = parsePersistedEditorGroups(item?.value);
        tabsHydratedScopes.add(scope);
        const current = groupsByProject.get(scope) ?? createEmptyEditorGroupsState();
        const currentOpenPaths = getAllOpenPaths(current);
        if (persisted) {
          const merged = hydrateEditorGroups(current, persisted);
          const mergedOpenPaths = getAllOpenPaths(merged);
          if (merged !== current) {
            groupsByProject.set(scope, merged);
            for (const listener of tabsListeners) listener(scope, merged);
          }
          if (currentOpenPaths.length > 0) {
            persistGroupsState(scope, merged);
          } else {
            const activePath = getActiveGroup(merged).activePath;
            if (activePath && mergedOpenPaths.length > 0 && !tabsAutoOpenedScopes.has(scope)) {
              tabsAutoOpenedScopes.add(scope);
              sdk.ui.openSurface({
                surfaceId: "code-viewer",
                resourceKey: CODE_EDITOR_RESOURCE_KEY,
                title: "Code Editor",
                params: { path: activePath, ...projectId ? { projectId } : {} }
              });
            }
          }
        } else if (currentOpenPaths.length > 0) {
          persistGroupsState(scope, current);
        }
      } catch {
        tabsHydratedScopes.add(scope);
      } finally {
        tabsLoadPromises.delete(scope);
      }
    })();
    tabsLoadPromises.set(scope, task);
    return task;
  }
  function updateGroupsState(projectId, updater) {
    const scope = scopeKey(projectId);
    const prev = groupsByProject.get(scope) ?? createEmptyEditorGroupsState();
    const next = updater(prev);
    if (next === prev) return;
    groupsByProject.set(scope, next);
    for (const listener of tabsListeners) listener(scope, next);
    if (editorGroupsPersistenceKey(prev) !== editorGroupsPersistenceKey(next)) {
      scheduleWatchPathsSync(projectId, next);
      if (tabsHydratedScopes.has(scope)) {
        persistGroupsState(scope, next);
      } else {
        void loadPersistedTabs(projectId);
      }
    }
  }
  function useEditorTabs(projectId) {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState17(() => ({ scope, value: getGroupsState(projectId) }));
    const groupsState = entry.scope === scope ? entry.value : getGroupsState(projectId);
    const state = useMemo18(() => projectGroupsToTabsState(groupsState), [groupsState]);
    useEffect16(() => {
      let alive = true;
      setEntry({ scope, value: getGroupsState(projectId) });
      const listener = (changedScope, next) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      };
      tabsListeners.add(listener);
      void loadPersistedTabs(projectId);
      ensureAiTouchedChannel(projectId);
      scheduleWatchPathsSync(projectId, getGroupsState(projectId));
      return () => {
        alive = false;
        tabsListeners.delete(listener);
      };
    }, [projectId, scope]);
    return useMemo18(
      () => ({
        state,
        groupsState,
        openTab: (filePath, revealLine, revealColumn, range) => updateGroupsState(
          projectId,
          (prev) => openFileInGroup(prev, filePath, { revealLine, revealColumn, range })
        ),
        setActiveTab: (filePath) => updateGroupsState(projectId, (prev) => openFileInGroup(prev, filePath)),
        clearExternalChange: (filePath) => updateGroupsState(projectId, (prev) => clearBufferExternalChange(prev, filePath)),
        markLoaded: (filePath, content, options) => updateGroupsState(
          projectId,
          (prev) => markBufferLoaded(prev, filePath, content, options)
        ),
        updateStat: (filePath, options) => updateGroupsState(projectId, (prev) => updateBufferStat(prev, filePath, options)),
        updateDraft: (filePath, nextDraft) => updateGroupsState(projectId, (prev) => updateBufferDraft(prev, filePath, nextDraft)),
        markSaved: (filePath, savedContent, options) => updateGroupsState(
          projectId,
          (prev) => markBufferSaved(prev, filePath, savedContent, options)
        ),
        closeTab: (filePath, cursor) => updateGroupsState(
          projectId,
          (prev) => closeTabInGroup(prev, prev.activeGroupId, filePath, cursor)
        ),
        reopenLastClosedTab: () => {
          let reopenedPath = null;
          updateGroupsState(projectId, (prev) => {
            const res = reopenLastClosedTabInActiveGroup(prev);
            reopenedPath = res.reopenedPath;
            return res.state;
          });
          return reopenedPath;
        },
        cycleTab: (direction) => updateGroupsState(projectId, (prev) => cycleTabInActiveGroup(prev, direction)),
        activateTabByIndex: (oneBasedIndex) => updateGroupsState(
          projectId,
          (prev) => activateTabByIndexInActiveGroup(prev, oneBasedIndex)
        ),
        closeOtherTabs: (keepPath) => updateGroupsState(
          projectId,
          (prev) => closeOtherTabsInGroup(prev, prev.activeGroupId, keepPath)
        ),
        closeTabsToRight: (anchorPath) => updateGroupsState(
          projectId,
          (prev) => closeTabsToRightInGroup(prev, prev.activeGroupId, anchorPath)
        ),
        closeCleanTabs: () => updateGroupsState(projectId, (prev) => closeCleanTabsInGroup(prev, prev.activeGroupId)),
        renamePath: (fromPath, toPath) => {
          updateGroupsState(projectId, (prev) => renamePathAcrossGroups(prev, fromPath, toPath));
          navHistoryStore.remapPath(projectId, fromPath, toPath);
        },
        closeByPrefix: (targetPath) => {
          updateGroupsState(projectId, (prev) => closePathsByPrefixAcrossGroups(prev, targetPath));
          navHistoryStore.prunePath(projectId, targetPath);
        },
        findDirtyByPrefix: (targetPath) => findDirtyBuffersByPrefix(getGroupsState(projectId), targetPath).map((buf) => ({
          ...buf,
          revealSeq: 0
        })),
        focusGroup: (groupId) => updateGroupsState(projectId, (prev) => focusGroup(prev, groupId)),
        focusAdjacentGroup: (direction) => updateGroupsState(projectId, (prev) => focusAdjacentGroup(prev, direction)),
        splitGroup: (groupId, orientation, filePath) => updateGroupsState(projectId, (prev) => splitGroup(prev, groupId, orientation, filePath)),
        closeGroup: (groupId) => updateGroupsState(projectId, (prev) => closeGroup(prev, groupId)),
        openTabInGroup: (groupId, filePath, revealLine, revealColumn, range) => updateGroupsState(
          projectId,
          (prev) => openFileInGroup(prev, filePath, { groupId, revealLine, revealColumn, range })
        ),
        closeTabInGroup: (groupId, filePath, cursor) => updateGroupsState(projectId, (prev) => closeTabInGroup(prev, groupId, filePath, cursor)),
        closeOtherTabsInGroup: (groupId, keepPath) => updateGroupsState(projectId, (prev) => closeOtherTabsInGroup(prev, groupId, keepPath)),
        closeTabsToRightInGroup: (groupId, anchorPath) => updateGroupsState(
          projectId,
          (prev) => closeTabsToRightInGroup(prev, groupId, anchorPath)
        ),
        closeCleanTabsInGroup: (groupId) => updateGroupsState(projectId, (prev) => closeCleanTabsInGroup(prev, groupId)),
        moveTabBetweenGroups: (fromGroupId, toGroupId, filePath, targetIndex) => updateGroupsState(
          projectId,
          (prev) => moveTabBetweenGroups(prev, fromGroupId, toGroupId, filePath, targetIndex)
        ),
        resizeBranch: (branchId, sizes) => updateGroupsState(projectId, (prev) => resizeBranch(prev, branchId, sizes))
      }),
      [groupsState, projectId, state]
    );
  }
  const navHistoryStore = createEditorNavigationHistoryStore();
  function useNavigationHistory(projectId) {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState17(() => ({ scope, value: navHistoryStore.getState(projectId) }));
    const state = entry.scope === scope ? entry.value : navHistoryStore.getState(projectId);
    useEffect16(() => {
      let alive = true;
      setEntry({ scope, value: navHistoryStore.getState(projectId) });
      const unsub = navHistoryStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) {
          setEntry({ scope, value: next });
        }
      });
      return () => {
        alive = false;
        unsub();
      };
    }, [projectId, scope]);
    return useMemo18(
      () => ({
        state,
        backTarget: peekBackTarget(state),
        forwardTarget: peekForwardTarget(state),
        recordOrigin: (origin, target) => navHistoryStore.recordOrigin(projectId, origin, target),
        goBack: (current) => navHistoryStore.goBack(projectId, current),
        goForward: (current) => navHistoryStore.goForward(projectId, current),
        prunePath: (deletedPath) => navHistoryStore.prunePath(projectId, deletedPath),
        remapPath: (fromPath, toPath) => navHistoryStore.remapPath(projectId, fromPath, toPath),
        rollbackOrigin: (direction, originPath) => navHistoryStore.rollbackOrigin(projectId, direction, originPath),
        isRecordingSuppressed: () => navHistoryStore.isRecordingSuppressed(),
        runWithoutRecording: (fn) => navHistoryStore.runWithoutRecording(fn)
      }),
      [projectId, state]
    );
  }
  const refsStore = new ProjectScopedStore(EMPTY_REFERENCES_PANEL);
  const searchStore = new ProjectScopedStore(EMPTY_WORKSPACE_SEARCH);
  const aiTouchedStore = new ProjectScopedStore([]);
  const aiTouchedFetchedScopes = /* @__PURE__ */ new Set();
  const aiTouchedSubscribedScopes = /* @__PURE__ */ new Set();
  const aiTouchedRevisions = /* @__PURE__ */ new Map();
  const MAX_AUTO_SYNC_FILE_BYTES = 2 * 1024 * 1024;
  const aiTouchedUnsubscribers = /* @__PURE__ */ new Map();
  const externalSyncGens = /* @__PURE__ */ new Map();
  const watchSyncTimers = /* @__PURE__ */ new Map();
  const scheduleWatchPathsSync = (projectId, state) => {
    if (tabsStoreDisposed) return;
    const key = scopeKey(projectId);
    const prevTimer = watchSyncTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);
    const paths = getAllOpenPaths(state);
    const timer = setTimeout(() => {
      watchSyncTimers.delete(key);
      if (tabsStoreDisposed) return;
      void sdk.worker.call("fs.setWatchedFiles", { paths }, { projectId }).catch(() => void 0);
    }, 120);
    watchSyncTimers.set(key, timer);
  };
  const syncOpenTabsFromDisk = (projectId, rawPaths) => {
    if (tabsStoreDisposed || !Array.isArray(rawPaths) || rawPaths.length === 0) return;
    const key = scopeKey(projectId);
    const uniquePaths = /* @__PURE__ */ new Set();
    for (const raw of rawPaths) {
      if (typeof raw !== "string") continue;
      const normalized = raw.replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "");
      if (normalized) uniquePaths.add(normalized);
    }
    if (uniquePaths.size === 0) return;
    const currentGroups = getGroupsState(projectId);
    for (const filePath of uniquePaths) {
      const buf = currentGroups.buffers[filePath];
      if (!buf) continue;
      const genKey = `${key}::${filePath}`;
      const nextGen = (externalSyncGens.get(genKey) ?? 0) + 1;
      externalSyncGens.set(genKey, nextGen);
      void sdk.worker.call("fs.stat", { path: filePath }, { projectId }).then(
        async (st) => {
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          const liveBuf = getGroupsState(projectId).buffers[filePath];
          if (!liveBuf) return;
          const mtimeMs = typeof st?.mtimeMs === "number" && Number.isFinite(st.mtimeMs) ? st.mtimeMs : void 0;
          const fileSize = st?.size !== void 0 ? Number(st.size) || 0 : 0;
          if (liveBuf.loaded && mtimeMs !== void 0 && liveBuf.mtimeMs !== void 0 && Math.abs(mtimeMs - liveBuf.mtimeMs) < 1) {
            return;
          }
          if (liveBuf.isDirty || fileSize > MAX_AUTO_SYNC_FILE_BYTES) {
            updateGroupsState(
              projectId,
              (prev) => markBufferExternalChange(prev, filePath, "modified")
            );
            return;
          }
          const readRes = await sdk.worker.call(
            "fs.readFile",
            { path: filePath },
            { projectId }
          );
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          const freshContent = String(readRes?.content ?? "");
          updateGroupsState(projectId, (prev) => {
            const latest = prev.buffers[filePath];
            if (!latest) return prev;
            if (latest.isDirty) {
              return markBufferExternalChange(prev, filePath, "modified");
            }
            if (latest.loaded && latest.savedContent === freshContent && mtimeMs === latest.mtimeMs) {
              return prev;
            }
            return markBufferLoaded(prev, filePath, freshContent, {
              mtimeMs,
              fileSize,
              forceReload: false
            });
          });
        },
        () => {
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          updateGroupsState(
            projectId,
            (prev) => markBufferExternalChange(prev, filePath, "deleted")
          );
        }
      );
    }
  };
  const bumpAiTouchedRev = (key) => {
    const next = (aiTouchedRevisions.get(key) ?? 0) + 1;
    aiTouchedRevisions.set(key, next);
    return next;
  };
  const ensureAiTouchedChannel = (projectId) => {
    const key = scopeKey(projectId);
    if (!aiTouchedFetchedScopes.has(key)) {
      aiTouchedFetchedScopes.add(key);
      const fetchRev = aiTouchedRevisions.get(key) ?? 0;
      void sdk.worker.call("activity.getAiTouchedFiles", {}, { projectId }).then((res) => {
        if (!aiTouchedFetchedScopes.has(key)) return;
        if ((aiTouchedRevisions.get(key) ?? 0) !== fetchRev) return;
        const files = res?.files;
        if (Array.isArray(files)) {
          aiTouchedStore.update(projectId, () => files);
        }
      }).catch(() => {
        aiTouchedFetchedScopes.delete(key);
      });
    }
    if (!aiTouchedSubscribedScopes.has(key)) {
      aiTouchedSubscribedScopes.add(key);
      void sdk.worker.onEvent(
        (evt) => {
          if (evt.event === "workspace.aiTouched") {
            const payload = evt.payload;
            const files = payload?.files;
            if (Array.isArray(files)) {
              bumpAiTouchedRev(key);
              aiTouchedStore.update(projectId, () => files);
            }
            const latestPaths = payload?.latestPaths;
            if (Array.isArray(latestPaths) && latestPaths.length > 0) {
              syncOpenTabsFromDisk(projectId, latestPaths);
            }
            return;
          }
          if (evt.event === "workspace.filesChanged") {
            const payload = evt.payload;
            const changedPaths = (payload?.changes ?? []).map((item) => item?.path).filter((p) => typeof p === "string" && p.length > 0);
            if (changedPaths.length > 0) {
              syncOpenTabsFromDisk(projectId, changedPaths);
            }
          }
        },
        { projectId }
      ).then((unsub) => {
        if (!aiTouchedSubscribedScopes.has(key)) {
          unsub();
          return;
        }
        const prev = aiTouchedUnsubscribers.get(key);
        prev?.();
        aiTouchedUnsubscribers.set(key, unsub);
      }).catch(() => {
        aiTouchedSubscribedScopes.delete(key);
      });
    }
  };
  cleanupDisposables.push(() => {
    aiTouchedFetchedScopes.clear();
    aiTouchedSubscribedScopes.clear();
    aiTouchedRevisions.clear();
    externalSyncGens.clear();
    for (const timer of watchSyncTimers.values()) clearTimeout(timer);
    watchSyncTimers.clear();
    aiTouchedStore.clear();
    for (const unsub of aiTouchedUnsubscribers.values()) {
      try {
        unsub();
      } catch {
      }
    }
    aiTouchedUnsubscribers.clear();
  });
  const useAiTouchedFiles = (projectId) => {
    const key = scopeKey(projectId);
    const [entry, setEntry] = useState17(() => ({
      scope: key,
      value: aiTouchedStore.get(projectId)
    }));
    const files = entry.scope === key ? entry.value : aiTouchedStore.get(projectId);
    useEffect16(() => {
      ensureAiTouchedChannel(projectId);
      setEntry({ scope: key, value: aiTouchedStore.get(projectId) });
      return aiTouchedStore.subscribe((changedScope, next) => {
        if (changedScope === key) setEntry({ scope: key, value: next });
      });
    }, [key, projectId]);
    return files;
  };
  const clearAiTouchedFiles = async (projectId) => {
    const key = scopeKey(projectId);
    bumpAiTouchedRev(key);
    aiTouchedStore.update(projectId, () => []);
    try {
      await sdk.worker.call("activity.clearAiTouchedFiles", {}, { projectId });
    } catch {
      aiTouchedFetchedScopes.delete(key);
    }
  };
  function useReferencesPanel(projectId) {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState17(() => ({ scope, value: refsStore.get(projectId) }));
    const state = entry.scope === scope ? entry.value : refsStore.get(projectId);
    useEffect16(() => {
      let alive = true;
      setEntry({ scope, value: refsStore.get(projectId) });
      return refsStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      });
    }, [projectId, scope]);
    const setActiveTab = useCallback13(
      (tab) => {
        refsStore.update(
          projectId,
          (prev) => prev.activeTab === tab ? prev : { ...prev, activeTab: tab }
        );
      },
      [projectId]
    );
    const setReferencesState = useCallback13(
      (nextRefs) => {
        refsStore.update(projectId, (prev) => ({
          ...prev,
          referencesState: nextRefs
        }));
      },
      [projectId]
    );
    return useMemo18(
      () => ({
        activeTab: state.activeTab,
        referencesState: state.referencesState,
        setActiveTab,
        setReferencesState
      }),
      [state.activeTab, state.referencesState, setActiveTab, setReferencesState]
    );
  }
  function useWorkspaceSearch(projectId) {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState17(() => ({ scope, value: searchStore.get(projectId) }));
    const state = entry.scope === scope ? entry.value : searchStore.get(projectId);
    useEffect16(() => {
      let alive = true;
      setEntry({ scope, value: searchStore.get(projectId) });
      return searchStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      });
    }, [projectId, scope]);
    const setQuery = useCallback13(
      (query) => {
        searchStore.update(projectId, (prev) => prev.query === query ? prev : { ...prev, query });
      },
      [projectId]
    );
    const setReplaceQuery = useCallback13(
      (replaceQuery) => {
        searchStore.update(
          projectId,
          (prev) => prev.replaceQuery === replaceQuery ? prev : { ...prev, replaceQuery }
        );
      },
      [projectId]
    );
    const setCaseSensitive = useCallback13(
      (caseSensitive) => {
        searchStore.update(
          projectId,
          (prev) => prev.caseSensitive === caseSensitive ? prev : { ...prev, caseSensitive }
        );
      },
      [projectId]
    );
    const setWholeWord = useCallback13(
      (wholeWord) => {
        searchStore.update(
          projectId,
          (prev) => prev.wholeWord === wholeWord ? prev : { ...prev, wholeWord }
        );
      },
      [projectId]
    );
    const setUseRegex = useCallback13(
      (useRegex) => {
        searchStore.update(
          projectId,
          (prev) => prev.useRegex === useRegex ? prev : { ...prev, useRegex }
        );
      },
      [projectId]
    );
    const setIncludePattern = useCallback13(
      (includePattern) => {
        searchStore.update(
          projectId,
          (prev) => prev.includePattern === includePattern ? prev : { ...prev, includePattern }
        );
      },
      [projectId]
    );
    const setExcludePattern = useCallback13(
      (excludePattern) => {
        searchStore.update(
          projectId,
          (prev) => prev.excludePattern === excludePattern ? prev : { ...prev, excludePattern }
        );
      },
      [projectId]
    );
    const setShowReplace = useCallback13(
      (showReplace) => {
        searchStore.update(
          projectId,
          (prev) => prev.showReplace === showReplace ? prev : { ...prev, showReplace }
        );
      },
      [projectId]
    );
    const setShowFilters = useCallback13(
      (showFilters) => {
        searchStore.update(
          projectId,
          (prev) => prev.showFilters === showFilters ? prev : { ...prev, showFilters }
        );
      },
      [projectId]
    );
    const setResult = useCallback13(
      (result, executedParams) => {
        searchStore.update(projectId, (prev) => ({
          ...prev,
          result,
          ...executedParams !== void 0 ? { executedParams } : {}
        }));
      },
      [projectId]
    );
    const setError = useCallback13(
      (error) => {
        searchStore.update(projectId, (prev) => prev.error === error ? prev : { ...prev, error });
      },
      [projectId]
    );
    return useMemo18(
      () => ({
        state,
        setQuery,
        setReplaceQuery,
        setCaseSensitive,
        setWholeWord,
        setUseRegex,
        setIncludePattern,
        setExcludePattern,
        setShowReplace,
        setShowFilters,
        setResult,
        setError
      }),
      [
        state,
        setQuery,
        setReplaceQuery,
        setCaseSensitive,
        setWholeWord,
        setUseRegex,
        setIncludePattern,
        setExcludePattern,
        setShowReplace,
        setShowFilters,
        setResult,
        setError
      ]
    );
  }
  cleanupDisposables.push(() => {
    pinnedByProject.clear();
    pinnedListeners.clear();
    tabsStoreDisposed = true;
    groupsByProject.clear();
    tabsListeners.clear();
    tabsHydratedScopes.clear();
    tabsAutoOpenedScopes.clear();
    tabsLoadPromises.clear();
    refsStore.clear();
    searchStore.clear();
  });
  const actions = {
    openFileSurface(filePath, highlightLine, highlightColumn, projectId) {
      if (projectId !== void 0) {
        updateGroupsState(
          projectId,
          (prev) => openFileInGroup(prev, filePath, {
            revealLine: highlightLine,
            revealColumn: highlightColumn
          })
        );
      }
      sdk.ui.openSurface({
        surfaceId: "code-viewer",
        resourceKey: CODE_EDITOR_RESOURCE_KEY,
        title: "Code Editor",
        params: {
          path: filePath,
          ...projectId ? { projectId } : {},
          ...highlightLine ? { highlightLine } : {},
          ...highlightColumn ? { highlightColumn } : {}
        }
      });
    },
    openDiffSurface(filePath) {
      void executeOpenDiffDelegation(sdk.commands?.execute, sdk.ui.toast, filePath);
    },
    openSearchSurface() {
      sdk.ui.openSurface({
        surfaceId: "workspace-search",
        resourceKey: "workspace-search",
        title: "Code Search"
      });
    },
    usePinnedFiles,
    renamePinnedPath(projectId, fromPath, toPath) {
      void updatePinnedList(projectId, (prev) => remapPinnedPaths(prev, fromPath, toPath));
    },
    removePinnedByPrefix(projectId, targetPath) {
      void updatePinnedList(projectId, (prev) => removePinnedByPrefix(prev, targetPath));
    },
    useProjectDiagnostics,
    reportEditorDiagnostics,
    useEditorTabs,
    useNavigationHistory,
    useReferencesPanel,
    useWorkspaceSearch,
    subscribeQuickOpen(listener) {
      quickOpenListeners.add(listener);
      return () => {
        quickOpenListeners.delete(listener);
      };
    },
    subscribeFocusSearch(listener) {
      focusSearchListeners.add(listener);
      return () => {
        focusSearchListeners.delete(listener);
      };
    },
    subscribeFocusOutline(listener) {
      focusOutlineListeners.add(listener);
      return () => {
        focusOutlineListeners.delete(listener);
      };
    },
    revealPathInExplorer(filePath) {
      if (!filePath) return;
      sdk.ui.focusSlot?.("ide-sidebar", "explorer");
      for (const listener of revealInExplorerListeners) {
        try {
          listener(filePath);
        } catch {
        }
      }
    },
    subscribeRevealInExplorer(listener) {
      revealInExplorerListeners.add(listener);
      return () => {
        revealInExplorerListeners.delete(listener);
      };
    },
    useAiTouchedFiles,
    clearAiTouchedFiles
  };
  const renderFileTree = (props) => /* @__PURE__ */ jsx27(FileTreeSidebar, { ...props, sdk, actions });
  const renderSidebarSearch = (props) => /* @__PURE__ */ jsx27(
    WorkspaceSearchSurface,
    {
      projectId: props.projectId,
      sdk,
      actions,
      variant: "sidebar"
    }
  );
  const renderExtensionsSidebar = (props) => /* @__PURE__ */ jsx27(ExtensionsSidebar, { ...props, sdk });
  const renderProblemsPanel = (props) => /* @__PURE__ */ jsx27(ProblemsPanelSlot, { ...props, actions });
  const renderBranchStatus = (props) => /* @__PURE__ */ jsx27(BranchStatusBar, { ...props, sdk, actions });
  const renderQuickOpen = (props) => /* @__PURE__ */ jsx27(QuickOpenPalette, { ...props, sdk, actions });
  const renderCodeViewer = (props) => /* @__PURE__ */ jsx27(CodeViewerSurface, { ...props, sdk, actions });
  const renderWorkspaceSearch = (props) => /* @__PURE__ */ jsx27(
    WorkspaceSearchSurface,
    {
      projectId: props.projectId,
      sdk,
      actions,
      variant: "surface"
    }
  );
  const initialLocale = resolvePluginLocale();
  const slotLabel = (key) => formatPluginMessage(initialLocale, key);
  const emitFocusListeners = (listeners) => {
    const notify = () => {
      for (const listener of listeners) {
        try {
          listener();
        } catch {
        }
      }
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };
  const triggerFocusSearch = (showReplace = false) => {
    const focused = sdk.ui.focusSlot?.("ide-sidebar", "workspace-search");
    if (!focused) {
      actions.openSearchSurface();
    }
    const notify = () => {
      for (const listener of focusSearchListeners) {
        try {
          listener({ showReplace });
        } catch {
        }
      }
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };
  const triggerFocusOutline = () => {
    sdk.ui.focusSlot?.("ide-sidebar", "file-tree");
    emitFocusListeners(focusOutlineListeners);
  };
  if (typeof window !== "undefined") {
    const onGlobalKeyDown = (event) => {
      const action = matchIdeShortcut(event, void 0, sdk.workbench.getShortcutPreferences?.());
      if (!action || !isWorkbenchVisibleInDom() || isModalDialogOpenInDom()) return;
      event.preventDefault();
      event.stopPropagation();
      if (action === "focus-search") {
        triggerFocusSearch(false);
      } else if (action === "focus-replace") {
        triggerFocusSearch(true);
      } else if (action === "focus-outline") {
        triggerFocusOutline();
      } else if (action === "focus-explorer") {
        sdk.ui.focusSlot?.("ide-sidebar", "file-tree");
      } else if (action === "focus-problems") {
        sdk.ui.focusSlot?.("ide-bottom-panel", "problems");
      } else if (action === "focus-extensions") {
        sdk.ui.focusSlot?.("ide-sidebar", "editor-extensions");
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown, true);
    cleanupDisposables.push(() => {
      window.removeEventListener("keydown", onGlobalKeyDown, true);
    });
  }
  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: "file-tree",
      slot: "ide-sidebar",
      title: slotLabel("slot.explorer"),
      label: slotLabel("slot.explorer"),
      icon: "file-text",
      order: 10,
      keepAlive: true,
      projectScoped: true,
      render: renderFileTree
    }),
    sdk.ui.registerSlot({
      id: "workspace-search",
      slot: "ide-sidebar",
      title: slotLabel("slot.search"),
      label: slotLabel("slot.search"),
      icon: "search",
      order: 20,
      keepAlive: true,
      projectScoped: true,
      render: renderSidebarSearch
    }),
    sdk.ui.registerSlot({
      id: "editor-extensions",
      slot: "ide-sidebar",
      title: slotLabel("slot.extensions"),
      label: slotLabel("slot.extensions"),
      icon: "blocks",
      order: 30,
      keepAlive: true,
      projectScoped: true,
      render: renderExtensionsSidebar
    }),
    sdk.ui.registerSlot({
      id: "problems",
      slot: "ide-bottom-panel",
      title: slotLabel("slot.problemsFull"),
      label: slotLabel("slot.problems"),
      icon: "panel-bottom",
      order: 10,
      keepAlive: true,
      projectScoped: true,
      render: renderProblemsPanel
    }),
    sdk.ui.registerSlot({
      id: "branch-status",
      slot: "status-bar",
      title: slotLabel("slot.branchStatus"),
      order: 30,
      render: renderBranchStatus
    }),
    sdk.ui.registerSlot({
      id: "quick-open",
      slot: "ide-header-actions",
      title: slotLabel("slot.quickOpen"),
      order: 10,
      render: renderQuickOpen
    }),
    sdk.ui.registerSurface({
      id: "code-viewer",
      title: slotLabel("surface.codeViewer"),
      icon: "file-text",
      singleton: true,
      hostGroup: "ide-main",
      render: renderCodeViewer
    }),
    sdk.ui.registerSurface({
      id: "workspace-search",
      title: slotLabel("surface.workspaceSearch"),
      icon: "search",
      singleton: true,
      hostGroup: "ide-main",
      render: renderWorkspaceSearch
    }),
    sdk.ui.registerCommand({
      id: "open-diff",
      title: "Code Explorer: Open Git Diff",
      run: () => actions.openDiffSurface("")
    }),
    sdk.ui.registerCommand({
      id: "open-search",
      title: "Code Explorer: Search in Workspace",
      run: () => triggerFocusSearch(false)
    }),
    sdk.ui.registerCommand({
      id: "open-replace",
      title: "Code Explorer: Replace in Workspace",
      run: () => triggerFocusSearch(true)
    }),
    sdk.ui.registerCommand({
      id: "focus-outline",
      title: "Code Explorer: Go to Symbol in Outline",
      run: () => triggerFocusOutline()
    }),
    sdk.ui.registerCommand({
      id: "quick-open",
      title: "Code Explorer: Quick Open File",
      run: () => {
        for (const listener of quickOpenListeners) {
          try {
            listener();
          } catch {
          }
        }
      }
    })
  );
}
function deactivate() {
  quickOpenListeners.clear();
  focusSearchListeners.clear();
  focusOutlineListeners.clear();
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
