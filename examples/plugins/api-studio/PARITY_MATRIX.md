# API Studio vs. Apifox — Reference Parity Matrix

- **Reference Target**: Apifox Workbench (`image_b15bad.png`), Apifox Public API Hub (`github.apifox.cn`, `image_b1508a.jpg`), and Apifox Official Documentation (`docs.apifox.com/send-request`, `docs.apifox.com/validate-response`, `docs.apifox.com/pre-post-processors`, `docs.apifox.com/response-and-cookie`).
- **Current Build**: `examples/plugins/api-studio` on branch `feat/workbench-plugin-system` (Sprint 1 `P1-01` ~ `P1-05` + `P2-01` & Sprint 2 `P2-02` ~ `P2-06` verified, full-screen route `/plugins/community.api-studio`).
- **Last Audited**: 2026-12-19 (Sprint 2 Phase 4 Independent Acceptance — Approved).

---

## 1. Observable Benchmark Summary

| Workflow Area | Apifox Observable Signals | API Studio Current Signals | Primary Bottleneck |
| :--- | :--- | :--- | :--- |
| **Workspace Shell & IA** | Per-endpoint 4-view switcher (`调试 \| 设计 \| 文档预览 \| Mock`) inside tab; right-aligned environment selector; compact bottom bar (`文档模式 \| 调试模式`, Cookie Manager). | Slim TopBar + right-aligned Env selector + per-tab switcher (`调试 \| 文档预览 \| Mock`; `设计` tracked in `P3-01`) + compact BottomBar (`文档模式 \| 调试模式`, sidebar toggle, Cookie Manager trigger, Mock status). | `设计` visual schema editor (`P3-01`) pending in Sprint 3 (`P2-02` Cookie Manager modal verified). |
| **Address Bar & Params** | Single unified capsule: colored Method + read-only BaseURL chip + editable Path + split `发送 v` & `保存 v`; borderless 4-column table (`参数名 \| 参数值 \| 类型 \| 说明`) with auto-append ghost row and dynamic-value wand. | Unified `.as-url-capsule` (colored Method + BaseURL chip with server popover/detach + editable Path + split `发送 ▾` & `保存`) and shared borderless 4-column `ParamGrid` with auto-append ghost row & dynamic-value wand (`{{$uuid}}`, `{{$timestamp}}`, env vars). | Aligned for Sprint 1 (`P1-02`, `P1-03` verified). |
| **Request Lifecycle** | 8 request sub-tabs: `Params`, `Body`, `Headers`, `Cookies`, `Auth`, `前置操作`, `后置操作`, `设置`. | All 8 sub-tabs implemented: `Params`, `Headers`, `Cookies`, `Auth`, `Body`, `前置操作`, `提取与断言`, `设置` (`P2-02`, `P2-03`, `P2-04` verified). | Aligned for Sprint 2; visual contract designer (`P3-01`) & saved test cases (`P3-02`) pending in Sprint 3. |
| **Response & Validation** | Header bar with `校验响应` toggle + expected status dropdown (`Response (201) v`); `Actual Request` tab; line-numbered/foldable/searchable Pretty JSON; vertical/horizontal split toggle; 1-click extract response to schema/example. | `校验响应` Switch + expected status dropdown, redacted `Actual Request` tab, draggable splitter + split toggle, `JsonTreeViewer` (line numbers, node folding, `Ctrl+F` search, `Pretty`/`Raw` toggle, 2500-line/depth-20 caps), and 1-click `提取为响应定义` (`P1-05`, `P2-01`, `P2-05` verified). | Full JSON Schema validation bounds (`P3-04`) pending in Sprint 3. |
| **Sidebar Directory** | Plain-text colored short methods (`GET/POST/DEL/PUT/PAT`), folder counts, strikethrough grey `deprecated` endpoints, filter funnel + compact `+` menu. | Plain-text colored short methods, folder counts, grey strikethrough `deprecated` styling, filter funnel popover, compact `+` create menu (`P1-04` verified); virtualization for 500+ endpoints pending in `P4-02`. | Virtualized rendering for 500+ endpoints pending in Sprint 4 (`P4-02`). |
| **API Hub & Scale** | Full official OpenAPI specs (e.g., GitHub REST API with hundreds of endpoints grouped by tag). | 6 bundled offline sample templates (2-4 endpoints each in `hub-templates.ts`). | Cannot browse or test real public APIs out of the box (Sprint 4 `P4-01`). |

---

## 2. Atomic Parity Matrix

> **Legend**:
> - **Status**: `Gap` (missing) | `Partial` (backend or basic UI exists, interaction/polish behind) | `Aligned` (matches bar) | `Ready for QA` | `Verified` | `unverified` (not directly observed)
> - **Decision**: `Pending` (awaiting Phase 2 user scope lock) | `Must-Match` | `Intentional-Divergence` | `Defer`

### Group A — Workspace Shell, Sidebar & Address Bar (Highest Visual/UX Impact)

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Recommended Decision | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P1-01` | TopBar & Per-Tab Mode Switcher | Per-endpoint mode switcher (`调试 \| 文档预览 \| Mock \| 设计`) inside the active tab; right-aligned Env selector; slim TopBar + bottom status bar (`文档模式 \| 调试模式`, Cookie Manager). | Slim `TopBar.tsx`, per-tab `subView` switcher (`调试 \| 文档预览 \| Mock`, persisted per tab), and `BottomBar.tsx` (`文档模式 \| 调试模式`, sidebar toggle, Cookie Manager trigger, Mock status). Note: `设计` sub-view is tracked under Sprint 3 `P3-01`; Cookie Manager modal under Sprint 2 `P2-02`. | High | `Must-Match` | `Must-Match` | Verified |
| `P1-02` | Unified Capsule Address Bar | Single bordered capsule: colored Method dropdown + read-only grey BaseURL chip (auto-bound to active Env/Server) + editable Path input + split `发送` / `保存` buttons. | `.as-url-capsule` in `RequestEditor.tsx` with colored Method selector, read-only BaseURL chip (server popover + clean detach when `baseUrl` is empty), editable Path preventing double-origin paste, and split `发送 ▾` / `保存` actions. | High | `Must-Match` | `Must-Match` | Verified |
| `P1-03` | Borderless 4-Column Param Table | Query, Path, and Header editors share a clean 4-column grid (`参数名 \| 参数值 \| 类型 \| 说明`) with inline check dot, required `*`, auto-append ghost row (no `+ Add Row`), and dynamic-value wand (`{{$uuid}}`, `{{$timestamp}}`, env vars). | Shared `ParamGrid.tsx` for Path/Query/Headers with 4 columns, required `*`, auto-append ghost row with seamless focus transfer, and dynamic-value wand popover (`{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, active env vars with masked secrets). | Critical | `Must-Match` | `Must-Match` | Verified |
| `P1-04` | Sidebar Tree Visual Density & Filters | Plain-text colored short methods (`GET/POST/DEL/PUT/PAT`), folder endpoint counts, grey strikethrough for `deprecated: true`, filter funnel (method/deprecated/tag), compact `+` create menu (HTTP/WS/SSE/GraphQL/Folder). | `Sidebar.tsx` renders plain-text colored short methods (`GET/POST/DEL/PUT/PAT/OPT/HEAD`), folder counts, grey strikethrough `deprecated` endpoints, method/deprecated filter funnel popover, and compact `+` create menu with `Escape` focus restoration. | High | `Must-Match` | `Must-Match` | Verified |
| `P1-05` | Response Header & Split Layout | Response header has `校验响应` on/off toggle + expected response status dropdown (`Response (200/201/400)`); draggable splitter + vertical/horizontal split layout toggle. | `ResponseViewer.tsx` + `index.tsx` + `http-executor.ts`: `校验响应` Switch + expected status dropdown bound to `docMeta.responses` (omitting status tag on unmatched fallback), draggable splitter (`pointermove`/`pointerup`/`pointercancel` + unmount cleanup + double-click reset + keyboard arrows), and vertical/horizontal split toggle. | High | `Must-Match` | `Must-Match` | Verified |

### Group B — Complete Debugging & Verification Loop

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Recommended Decision | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P2-01` | Actual Request Tab | Response pane includes `实际请求` tab showing exact final outbound URL, resolved headers, cookies, and body (with secrets redacted) for troubleshooting. | `http-executor.ts` + `redaction.ts` + `ResponseViewer.tsx`: `实际请求` tab displays redacted final outbound URL, headers, cookies (values always `***REDACTED***`), and body (recursive JSON, malformed/unclosed JSON, form-urlencoded & headerless KV scrubbing), including cross-origin redirect hops and network/timeout errors. | High | `Must-Match` | `Must-Match` | Verified |
| `P2-02` | Cookies Tab & Global Cookie Jar | Dedicated `Cookies` request sub-tab + bottom Cookie Manager; auto-persists `Set-Cookie` per domain/path and attaches matching cookies to subsequent requests. | `shared/cookie-jar.ts` + `CookieManagerModal.tsx` + `CookiesTabPanel` + `http-executor.ts` + `worker/index.ts`: RFC domain/path/Secure/Max-Age matching, cross-origin redirect isolation with same-origin cookie preservation, `state.sync` validation & 500-entry cap, and strict cookie value redaction across all outputs. | High | `Must-Match` | `Must-Match` | Verified |
| `P2-03` | Pre-Request Operations (`前置操作`) | Dedicated `前置操作` tab supporting ordered visual steps (set/compute variable, wait/delay, or trigger prerequisite endpoint like login) before sending. | `PreRequestTabPanel` + `http-executor.ts`: declarative sandbox-safe `setVar` / `wait` / `runEndpoint` pipeline (no `eval`/`new Function`), depth-1 & self-cycle guard, secret-downgrade prevention, aggregate time budget, and blocked-result state preservation. | High | `Must-Match` | `Must-Match` | Verified |
| `P2-04` | Request Settings Tab (`设置`) | Per-endpoint `设置` tab: timeout ms, follow redirects toggle, SSL verification note/toggle, URL encoding mode. | `RequestSettingsTabPanel` + `http-executor.ts` + `template.ts`: per-endpoint `timeoutMs` (onBlur/Enter clamping `[500, 9000]`), `followRedirects` + `maxRedirects` (`0..10`), `encodePath` (with `?`/`#`/CRLF/`..` injection & traversal hardening when disabled), `useCookieJar` toggle, and TLS/SSL runtime note. | Medium | `Must-Match` | `Must-Match` | Verified |
| `P2-05` | Code-Grade Response Viewer | Pretty JSON/XML viewer with line numbers, collapsible nodes, inline search (`Ctrl+F`), and 1-click "提取为响应示例 / 响应定义" into the endpoint's OpenAPI spec. | `JsonTreeViewer.tsx` + `ResponseViewer.tsx` + `schema-engine.ts`: line numbers, collapsible JSON nodes, inline `Ctrl+F` search with match navigation, `Pretty`/`Raw` toggle, depth-20/2500-line safety caps, and 1-click `提取为响应定义` (`inferJsonSchemaFromValue` with `__proto__` safety). | High | `Must-Match` | `Must-Match` | Verified |
| `P2-06` | Doc-Mode Try-It Card Polish | Clean white document view with flat single-line response field rows (`name` + `type <format>` + right-aligned `必需`) and floating right `在线运行` card with compact `+ Query / + Header / + Cookie / + Body` chips. | `DocView.tsx` + `TryItDrawer.tsx` + `styles.css`: flat single-line response field rows (including `allOf` property merging) and floating `在线运行` card with compact `+ Query` / `+ Header` / `+ Cookie` / `+ Body` pill chips that auto-collapse when their last row is removed. | High | `Must-Match` | `Must-Match` | Verified |

### Group C — Design-First Contract Authoring & Test Cases

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Recommended Decision | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P3-01` | Per-Endpoint `设计` View | Visual editor inside endpoint tab for path, summary, tags, deprecated flag, param types/required/examples, and request/response JSON Schema; edits sync live to Doc & Validator. | Schema and `docMeta` are read-only once imported from OpenAPI; no visual schema/contract editor. | High | `Must-Match` | `Must-Match` | Gap |
| `P3-02` | Save as Case (`保存为用例`) | Save multiple named test cases under a single endpoint (e.g., Success / Missing Param / Unauthorized) without mutating the base API spec; runnable in collection runner. | Only 1 active state per endpoint; saving overwrites the endpoint directly. | Medium | `Must-Match` | `Must-Match` | Gap |
| `P3-03` | Spec Drift Highlighting | Modifying param structure in Run mode highlights drift from API spec in orange with 1-click `复原` or `保存到文档`. | No drift detection between active request and `docMeta`. | Medium | `Defer` | `Defer` | Gap |
| `P3-04` | Full Schema Validation Rules | Validates status, format, required, type, nullable, enum, min/max, multipleOf, minLength/maxLength, regex pattern, array min/maxItems, and `additionalProperties` toggle. | `schema-engine.ts` covers required, type, and enum; missing string/number/array bounds and `additionalProperties` toggle. | Medium | `Must-Match` | `Must-Match` | Partial |

### Group D — API Hub Scale & Intentional Divergences

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Recommended Decision | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P4-01` | Real Official OpenAPI Hub Specs | Full official OpenAPI specs (GitHub, OpenAI, Stripe, Anthropic) with complete endpoint catalogs. | `hub-templates.ts` ships 2-4 hand-written sample endpoints per template. | High | `Must-Match` | `Must-Match` | Partial |
| `P4-02` | Large Collection Virtualization | Smooth browsing and search across 500-1000+ endpoints grouped by folders/tags. | `Sidebar.tsx` renders all expanded endpoints directly in DOM; unverified above 200 endpoints. | Medium | `Must-Match` | `Must-Match` | unverified |
| `P4-03` | Atelier AI & Security Advantages | Apifox offers cloud AI/MCP features tied to cloud accounts; JS pre/post scripts run with broad local access. | API Studio runs 100% local-first inside Atelier with encrypted host Secret Vault, strict SSRF/DNS-rebinding guards, built-in GraphQL Schema Explorer, SSE LLM TTFT/delta streaming, and direct Atelier Chat/Agent integration. | — | `Intentional-Divergence` | `Intentional-Divergence` | Aligned |
| `P4-04` | Cloud Team Collaboration / DB Connectors / Enterprise SSO | Apifox includes cloud team sync, Git branches, MySQL/Redis/MongoDB connectors, CI runners, and SSO (`unverified` in interactive UI; observed via docs). | Local-first single-developer workbench plugin; out of scope for Tier 2 plugin. | — | `Defer` | `Defer` | unverified |

---

## 3. Unverified Areas (Requires Live Probing Before Implementing)

- Visual Schema Designer (`设计` view) drag-and-drop field reordering and `$ref` model picker micro-interactions (`unverified` — observed only in docs index, not interactively clicked).
- OAuth 2.0 interactive PKCE / Authorization Code flow UI (`unverified`).
- Sidebar rendering performance with 1,000+ endpoints (`unverified` on current API Studio build).

## 4. Lessons Learned

- **Ghost-row focus transfer (`P1-03`)**: Promoting a trailing blank ghost row into a keyed row without transferring DOM focus traps the caret in the empty ghost `<input>`, splitting multi-character typing into 1 row per character. Always track a `pendingFocusRef` (`rowId` + `field`) and restore focus/caret position in `useEffect` after row promotion.
- **Outbound wire body redaction (`P2-01`)**: Scrubbing only vault secret values and `application/x-www-form-urlencoded` bodies misses literal sensitive keys (`password`, `token`, `api_key`, etc.) in JSON, malformed/truncated JSON, and headerless `key=value` bodies. Always apply recursive JSON redaction + malformed-JSON/KV regex fallback unconditionally on outbound wire snapshots.
- **Fallback schema status labeling (`P1-05`)**: When an explicit `expectedResponseStatus` is not found in `docMeta.responses` and validation falls back to a default `endpoint.responseSchema`, never label the result with the unfound expected status code—omit `statusCode` so the UI never misreports `Schema OK (201)` against a generic/200 schema.
- **Tablist & popover accessibility**: Never nest `<button>` elements inside a `role="tab"` container (split select and close actions into sibling `<button>` elements), implement roving `tabIndex` + `ArrowLeft`/`ArrowRight`/`Home`/`End` on every tablist, and restore focus to trigger buttons on `Escape` dismissal.
- **Sandboxed Chromium visual sign-off**: When container Chromium policies block `http://127.0.0.1` navigation, bundling a lightweight IIFE preview and injecting it via CDP `Page.setDocumentContent` + `Page.captureScreenshot` provides deterministic 2x light/dark real-DOM visual verification.
- **WHATWG URL `%2E%2E` dot-segment normalization (`P2-04`)**: Percent-encoding `..` to `%2E%2E` does NOT prevent path traversal under WHATWG `new URL(...)`, which explicitly normalizes `%2e` dot-segments. When `encodePath: false` allows literal `/`, strip `..` (and `%2e` variants) path segments outright while escaping `?`, `#`, ``, `
`, and `\`.
- **Pre-request secret downgrade guard (`P2-03`)**: Allowing declarative `setVar` steps to copy `{{secretVar}}` into a `secret: false` variable leaks encrypted vault values into plaintext state. Always promote to secret storage when `step.value` references a `secretKey`, contains a known secret substring, or targets a sensitive variable name (`isSensitiveEnvKey`).
- **Prototype-safe schema inference & bounded tree rendering (`P2-05`)**: Always populate inferred `properties` via `Object.defineProperty` to avoid `__proto__` prototype mutation on untrusted JSON payloads, and bound recursive tree renderers (`MAX_JSON_TREE_DEPTH`, `MAX_JSON_TREE_LINES`) so large 512 KB responses never freeze the DOM.
