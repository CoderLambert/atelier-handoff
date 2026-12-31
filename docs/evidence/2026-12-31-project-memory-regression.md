# ATELIER-66 · 回归基线差集

Node 26.13.1，基线 origin/main@d0f90e40；用 git archive 独立快照、相同依赖及仓内测试入口重跑所有失败文件。逐项核对文件名和用例名，不将既有失败记为全绿。

## backend: 16 个基线同名失败，新增 0

- `tests/api-studio-data-models.test.ts :: ✖ P5-02, P5-03 & P5-05: Client store schema lifecycle & SSR rendering of SchemaEditorView, Sidebar schemas mode & DocView $ref chips`
- `tests/api-studio-p0.test.ts :: ✖ P6 Static Contracts & UI: i18n zh/en symmetry, ScopeDefaults secret rollback & SSR render`
- `tests/api-studio-p1.test.ts :: ✖ P7 UI smoke render: MockExpectationsPanel & DatasetRunModal render cleanly with host UI kit`
- `tests/api-studio-ssrf-and-security.test.ts :: ✖ DocView and TryItDrawer render OpenAPI docMeta (auth, grouped params, multi-status responses, schema, live response) cleanly via SSR`
- `tests/api-studio-ssrf-and-security.test.ts :: ✖ Step 3.5: OpenAPI version/servers extraction, multi-server URL swap, redacted multi-lang code samples, request cookies, and SSR UI`
- `tests/check-runner.test.ts :: ✖ shared SourceSnapshot caches AST parses and reports single-file syntax errors without swallowing other checks`
- `tests/code-explorer-ide-p0-3.test.ts :: ✖ P0-3 static contract: manifest, CSS tokens, zero native dialogs, and Monaco editorActionRequest wiring`
- `tests/html-acceptance.test.ts :: ✖ blocks document navigation, scripts and loopback resources`
- `tests/html-acceptance.test.ts :: ✖ incomplete or blank layouts cannot pass geometry even without an offline requirement`
- `tests/html-acceptance.test.ts :: ✖ measures static screen overflow and every page in a mixed paper size PDF`
- `tests/html-acceptance.test.ts :: ✖ recognizes relative CSS, alternate image sources, script uncertainty and embedded data`
- `tests/multiline-search.test.ts :: ✖ WorkspaceSearchSurface uses textarea for search and replace inputs so multiline paste is preserved`
- `tests/project-rules.test.ts :: ✖ real project E2E: atelier-handoff repository loads real unconditional rules on turn 1 and dynamically injects frontend/api/component-ui then desktop rules via real SDK`
- `tests/terminal-api.test.ts :: ✖ paired HTTP plus WebSocket starts one real shell and reconnects without replaying input`
- `tests/timeline-panel.test.ts :: ✖ FileTreeSidebar mounts TimelinePanel alongside OutlinePanel`
- `tests/workbench-plugins-security.test.ts :: ✖ createPluginHostTerminalAdapter spawns plugin PTY without leaking host secrets from process.env`

## frontend: 22 个基线同名失败，新增 0

- `frontend/src/components/code/__tests__/code-highlighter.test.ts :: ✖ CodeViewer hides JSON tree controls for scalar JSON and JsonTreeView caps huge arrays`
- `frontend/src/components/code/__tests__/code-highlighter.test.ts :: ✖ CodeViewer renders highlighted formatted JSON with Tree/Pretty controls and JsonTreeView renders collapsible nodes`
- `frontend/src/components/code/__tests__/schema-viewer.test.ts :: ✖ SchemaViewer renders structured field chips, falsy defaults/examples, duplicate enums, and root truncation`
- `frontend/src/features/chat/context/__tests__/usage-popover.test.tsx :: ✖ ContextUsagePopover degrades cleanly to session-only totals without context sample`
- `frontend/src/features/chat/context/__tests__/usage-popover.test.tsx :: ✖ ContextUsagePopover marks warning, danger, and stale states via data attributes`
- `frontend/src/features/chat/context/__tests__/usage-popover.test.tsx :: ✖ ContextUsagePopover renders calibrated models-dev cost without tilde`
- `frontend/src/features/chat/context/__tests__/usage-popover.test.tsx :: ✖ ContextUsagePopover renders compact tokens, percent, cost, and cache hit in trigger`
- `frontend/src/features/chat/messages/__tests__/actions.test.ts :: ✖ fork affordance requires both an anchored message and an integration callback`
- `frontend/src/features/chat/messages/__tests__/actions.test.ts :: ✖ rewind is independent from fork and requires a valid anchor, callback and later messages`
- `frontend/src/features/chat/messages/__tests__/queue.test.ts :: ✖ a stale queue head can be withdrawn but not resumed or inserted`
- `frontend/src/features/chat/messages/__tests__/queue.test.ts :: ✖ authorization changes surface review in place of ordinary queue resume`
- `frontend/src/features/chat/messages/__tests__/queue.test.ts :: ✖ queue distinguishes waiting, sending and unknown delivery, retaining withdraw for unknown`
- `frontend/src/features/chat/messages/__tests__/queue.test.ts :: ✖ queue only enables insert for an available active run in the same session`
- `frontend/src/features/chat/messages/__tests__/queue.test.ts :: ✖ queue renders FIFO text, full-text disclosure, errors, withdraw and paused resume controls`
- `frontend/src/features/chat/messages/__tests__/queue.test.ts :: ✖ queue shows server-selected insertion actions with an accessible priority stop description`
- `frontend/src/features/chat/transcript/__tests__/turn-parts-mentions.test.ts :: ✖ renderMentionText renders file paths as badges while keeping @alice and .. traversal mentions as plain text`
- `frontend/src/features/inspector/__tests__/browser-approval.test.ts :: ✖ desktop browser keeps project opt-in behind settings and separate from human handoff`
- `frontend/src/features/inspector/__tests__/browser-approval.test.ts :: ✖ desktop browser shows one contextual authorization status without blocking human takeover`
- `frontend/src/features/inspector/__tests__/diff-view.test.ts :: ✖ BOM, CRLF and missing final newlines remain explicit and HTML is escaped`
- `frontend/src/features/tickets/__tests__/tickets-board.test.tsx :: ✖ TicketCard marks dragging state, tabular timestamp, and compact stage segments`
- `frontend/src/features/tickets/__tests__/tickets-board.test.tsx :: ✖ TicketColumn renders collapsed vertical rail when done column is collapsed`
- `frontend/src/features/tickets/__tests__/tickets-board.test.tsx :: ✖ TicketColumn renders quick-add button in backlog header and contextual empty hint`
