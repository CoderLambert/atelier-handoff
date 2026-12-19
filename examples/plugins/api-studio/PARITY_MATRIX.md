# API Studio vs. Apifox — Reference Parity Matrix

- **Reference Target**: Apifox Workbench (`image_b15bad.png`), Apifox Public API Hub (`github.apifox.cn`, `image_b1508a.jpg`), and Apifox Official Documentation (`docs.apifox.com/send-request`, `docs.apifox.com/validate-response`, `docs.apifox.com/pre-post-processors`, `docs.apifox.com/response-and-cookie`).
- **Current Build**: `examples/plugins/api-studio` on branch `feat/workbench-plugin-system` (HEAD `6600f201`, full-screen route `/plugins/community.api-studio`).
- **Last Audited**: 2026-12-19 (Phase 1 — Live & Documentation Discovery).

---

## 1. Observable Benchmark Summary

| Workflow Area | Apifox Observable Signals | API Studio Current Signals | Primary Bottleneck |
| :--- | :--- | :--- | :--- |
| **Workspace Shell & IA** | Per-endpoint 4-view switcher (`调试 \| 设计 \| 文档预览 \| Mock`) inside tab; right-aligned environment selector; compact bottom bar (`文档模式 \| 调试模式`, Cookie Manager). | TopBar packs 10+ controls (`文档/调试`, Hub, Env, Import, Export, WS, SSE, Mock, Settings); Doc/Debug switch is global, not per-endpoint. | Visual clutter in TopBar; switching modes breaks flow; no per-endpoint Design/Mock view. |
| **Address Bar & Params** | Single unified capsule: colored Method + read-only BaseURL chip + editable Path + split `发送 v` & `保存 v`; borderless 4-column table (`参数名 \| 参数值 \| 类型 \| 说明`) with auto-append ghost row and dynamic-value wand. | Separate Method `<select>` + full-URL `<input>`; bordered input rows without column headers, type, or description; manual `+ Add Row` button. | Highest daily friction; feels like a basic form instead of an API IDE. |
| **Request Lifecycle** | 8 request sub-tabs: `Params`, `Body`, `Headers`, `Cookies`, `Auth`, `前置操作`, `后置操作`, `设置`. | 5 sub-tabs: `Params`, `Headers`, `Auth`, `Body`, `提取与断言`. Missing `Cookies`, `前置操作`, `设置`. | Cannot manage Cookie Jar, pre-request dependencies, or per-request timeout/redirect rules. |
| **Response & Validation** | Header bar with `校验响应` toggle + expected status dropdown (`Response (201) v`); `Actual Request` tab; line-numbered/foldable/searchable Pretty JSON; vertical/horizontal split toggle; 1-click extract response to schema/example. | Grey status strip (`OpenAPI Schema Linked`) without toggle or status picker; no `Actual Request` tab; no line numbers or JSON folding; fixed vertical split. | Hard to debug exact outbound HTTP wire payload or validate non-200 response contracts. |
| **Sidebar Directory** | Plain-text colored short methods (`GET/POST/DEL/PUT/PAT`), folder counts, strikethrough grey `deprecated` endpoints, filter funnel + compact `+` menu. | Colored pill badges on methods, no filter funnel, no deprecated strikethrough styling, flat rendering without virtualization for 500+ endpoints. | Low scan speed on medium/large OpenAPI collections. |
| **API Hub & Scale** | Full official OpenAPI specs (e.g., GitHub REST API with hundreds of endpoints grouped by tag). | 6 bundled offline sample templates (2-4 endpoints each in `hub-templates.ts`). | Cannot browse or test real public APIs out of the box. |

---

## 2. Atomic Parity Matrix

> **Legend**:
> - **Status**: `Gap` (missing) | `Partial` (backend or basic UI exists, interaction/polish behind) | `Aligned` (matches bar) | `Ready for QA` | `Verified` | `unverified` (not directly observed)
> - **Decision**: `Pending` (awaiting Phase 2 user scope lock) | `Must-Match` | `Intentional-Divergence` | `Defer`

### Group A — Workspace Shell, Sidebar & Address Bar (Highest Visual/UX Impact)

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Recommended Decision | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P1-01` | TopBar & Per-Tab Mode Switcher | Per-endpoint mode switcher (`调试 \| 文档预览 \| Mock \| 设计`) inside the active tab; right-aligned Env selector; slim TopBar + bottom status bar (`文档模式 \| 调试模式`, Cookie Manager). | `TopBar.tsx` crowds 10+ controls in one row; global Doc/Debug toggle; no bottom status bar. | High | `Must-Match` | `Must-Match` | Gap |
| `P1-02` | Unified Capsule Address Bar | Single bordered capsule: colored Method dropdown + read-only grey BaseURL chip (auto-bound to active Env/Server) + editable Path input + split `发送` / `保存` buttons. | `RequestEditor.tsx` renders separate Method `<select>` and full-URL `<input>`. | High | `Must-Match` | `Must-Match` | Gap |
| `P1-03` | Borderless 4-Column Param Table | Query, Path, and Header editors share a clean 4-column grid (`参数名 \| 参数值 \| 类型 \| 说明`) with inline check dot, required `*`, auto-append ghost row (no `+ Add Row`), and dynamic-value wand (`{{$uuid}}`, `{{$timestamp}}`, env vars). | `RequestEditor.tsx` uses stacked bordered inputs (`Key`, `Value`), no type/description columns, manual `+ Add Row` button. | Critical | `Must-Match` | `Must-Match` | Partial |
| `P1-04` | Sidebar Tree Visual Density & Filters | Plain-text colored short methods (`GET/POST/DEL/PUT/PAT`), folder endpoint counts, grey strikethrough for `deprecated: true`, filter funnel (method/deprecated/tag), compact `+` create menu (HTTP/WS/SSE/GraphQL/Folder). | `Sidebar.tsx` uses colored pill badges; lacks deprecated strikethrough and filter funnel; WS/SSE live only in TopBar modals. | High | `Must-Match` | `Must-Match` | Partial |
| `P1-05` | Response Header & Split Layout | Response header has `校验响应` on/off toggle + expected response status dropdown (`Response (200/201/400)`); draggable splitter + vertical/horizontal split layout toggle. | `RequestEditor.tsx` / `ResponseViewer.tsx` shows static `OpenAPI Schema Linked` bar; cannot toggle validation or pick target status schema; vertical-only layout. | High | `Must-Match` | `Must-Match` | Partial |

### Group B — Complete Debugging & Verification Loop

| ID | Module | Reference Behavior (Observable Evidence) | Current State | Gap Severity | Recommended Decision | Decision | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P2-01` | Actual Request Tab | Response pane includes `实际请求` tab showing exact final outbound URL, resolved headers, cookies, and body (with secrets redacted) for troubleshooting. | `http-executor.ts` builds final URL/headers/body and `redactedCurl`, but `ResponseViewer.tsx` has no dedicated `实际请求` tab. | High | `Must-Match` | `Must-Match` | Partial |
| `P2-02` | Cookies Tab & Global Cookie Jar | Dedicated `Cookies` request sub-tab + bottom Cookie Manager; auto-persists `Set-Cookie` per domain/path and attaches matching cookies to subsequent requests. | `ResponseViewer.tsx` parses `Set-Cookie` for display only; no `Cookies` request tab or persistent Cookie Jar. | High | `Must-Match` | `Must-Match` | Partial |
| `P2-03` | Pre-Request Operations (`前置操作`) | Dedicated `前置操作` tab supporting ordered visual steps (set/compute variable, wait/delay, or trigger prerequisite endpoint like login) before sending. | Only post-response `提取与断言` exists in `RequestEditor.tsx` and `http-executor.ts`. | High | `Must-Match` | `Must-Match` | Gap |
| `P2-04` | Request Settings Tab (`设置`) | Per-endpoint `设置` tab: timeout ms, follow redirects toggle, SSL verification note/toggle, URL encoding mode. | Timeout and redirect limits are hardcoded in `http-executor.ts` with no per-endpoint UI controls. | Medium | `Must-Match` | `Must-Match` | Gap |
| `P2-05` | Code-Grade Response Viewer | Pretty JSON/XML viewer with line numbers, collapsible nodes, inline search (`Ctrl+F`), and 1-click "提取为响应示例 / 响应定义" into the endpoint's OpenAPI spec. | `ResponseViewer.tsx` renders plain `<pre>` text without line numbers, folding, inline search, or 1-click extract-to-spec. | High | `Must-Match` | `Must-Match` | Partial |
| `P2-06` | Doc-Mode Try-It Card Polish | Clean white document view with flat single-line response field rows (`name` + `type <format>` + right-aligned `必需`) and floating right `在线运行` card with compact `+ Query / + Header / + Cookie / + Body` chips. | `DocView.tsx` and `TryItDrawer.tsx` were designed for narrow dock panes; heavy nested borders and all form sections expanded by default. | High | `Must-Match` | `Must-Match` | Partial |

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

- *(Will be populated during Phase 3 & Phase 4 acceptance passes.)*
