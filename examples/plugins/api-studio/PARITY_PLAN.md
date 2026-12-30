# API Studio — Apifox Parity Master Implementation Plan

- **Governing Matrix**: `examples/plugins/api-studio/PARITY_MATRIX.md`
- **Workflow Skill**: `reference-parity-sync` (Phase 3 Implementation + Phase 4 Independent Side-by-Side Acceptance)
- **Target Branch**: `feat/workbench-plugin-system` (never push directly to `origin/main`)
- **Baseline Commit**: `6600f201` (Full-screen route `/plugins/community.api-studio` + Apifox-style Path Params + 45/45 tests green)

---

## 1. Core Architectural & Product Decisions (Locked Before Coding)

1. **Per-Endpoint Sub-View Architecture (No Global Mode Thrash)**
   - Move view switching (`调试 | 文档预览 | Mock | 设计`) **inside the active endpoint workspace** right beneath the request tab strip, mirroring Apifox's workbench mental model.
   - Keep a slim TopBar (Brand + Search/Command + Import/Hub + Environment Selector on the far right) and add a compact Bottom Status Bar (`文档模式 | 调试模式` quick toggle, Sidebar collapse, Cookie Manager, Local Mock status).
   - **Invariant**: Switching between `调试`, `文档预览`, `Mock`, and `设计` on the same tab must preserve unsaved draft edits in `store.ts` without losing form state.

2. **BaseURL + Path Separation in the Unified Capsule Address Bar**
   - When the active environment has `baseUrl` OR the endpoint's collection has `servers[0]` (and `ep.url` starts with that origin or `{{baseUrl}}`), display the origin as a **read-only grey chip** inside the left side of the URL capsule (`https://api.github.com`) and the editable pathname (`/repos/{owner}/{repo}`) on the right.
   - If the user pastes a full `http(s)://...` URL into the path input, automatically replace the full `ep.url` cleanly (no double-origin bug like `https://a.comhttps://b.com`).
   - Clicking the BaseURL chip opens a quick popover to switch between Collection `servers` or active Environment `baseUrl`.

3. **Borderless 4-Column Parameter Grid (Unified Across Query / Path / Headers)**
   - Replace stacked bordered `<Input>` rows with a single reusable `<ParamGrid>` component:
     - Columns: `[Enabled]` | `参数名` | `参数值` | `类型` (`string` / `integer` / `number` / `boolean` / `array`) | `说明` | `[Actions]`.
     - **Auto-Append Ghost Row**: Remove the `+ Add Row` button for Query & Headers; typing into the trailing blank ghost row automatically appends a new blank row.
     - **Path Params Section**: Derived live from `syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters)`; key cell is read-only with red `*` required indicator; values support `{{var}}` and dynamic-value wand.
     - **Dynamic Value Wand (魔棒)**: Clicking the wand icon inside any value cell opens a lightweight popover to insert `{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, or any variable from the active environment (masked if secret).

4. **Security & Redaction Invariants (Zero Regressions)**
   - **Actual Request Tab (`P2-01`)**: Constructed inside `worker/http-executor.ts` _after_ template/path resolution and Cookie attachment, then scrubbed via `redactUrl`, `redactKeyValueRows`, and `redactSecretsInString` before crossing IPC back to the client. Vault secrets must **never** appear in plaintext in `Actual Request`.
   - **Cookie Jar (`P2-02`)**: Persisted in plugin storage scoped per workspace with domain/path matching (`HttpOnly` / `Secure` / `Expires` / `Max-Age` aware). Cookie values are always treated as sensitive and redacted in history, cURL, exports, and `Actual Request`.
   - **Pre-Request Operations (`P2-03`)**: Declarative, sandbox-safe visual pipeline (`setVar`, `wait`, `runEndpoint` with max depth 1 cycle guard) — **no `eval()` / arbitrary unsandboxed `new Function()`** in the plugin worker.
   - **Official API Hub Remote Fetch (`P4-01`)**: Reuses `fetchRemoteSpecSafely` with strict SSRF, DNS rebinding, 3xx hop re-validation, and configurable size cap (raise safely to 12 MiB for large official specs like GitHub REST API while keeping 9s–15s timeout and memory guard).

5. **Host Shared Component Reuse & Theme Compatibility**
   - Reuse Atelier host UI primitives (`Button`, `Input`, `Select`, `Tabs`, `SchemaViewer`, `CodeViewer`) and CSS custom properties (`--bg-primary`, `--bg-secondary`, `--border-color`, `--text-primary`, `--accent-color`) so all 6 built-in light/dark themes remain high-contrast and consistent.

---

## 2. Four-Sprint Execution Roadmap

### Sprint 1 — Workspace Shell, Capsule Address Bar, 4-Column Param Grid & Actual Request (Highest Daily UX Impact)

- **Matrix IDs**: `P1-01`, `P1-02`, `P1-03`, `P1-04`, `P1-05`, `P2-01`
- **Target Files**:
  - `shared/types.ts`: Add `type?: string` to `KeyValueRow`; add `actualRequest?: ActualRequestSnapshot` to `HttpResponseRecord`; add `validationEnabled?: boolean` & `expectedResponseStatus?: string` to `ApiEndpoint` (or tab UI state).
  - `worker/http-executor.ts`: Capture redacted `actualRequest` (final method, URL, headers, cookies, body) right before `fetchImpl`; support `validationEnabled === false` bypass and `expectedResponseStatus` lookup against `docMeta.responses`.
  - `client/components/ParamGrid.tsx` _(new)_: Shared borderless 4-column table (`参数名 | 参数值 | 类型 | 说明`), auto-append ghost row, Path/Query/Header modes, and Dynamic Value Wand popover.
  - `client/components/TopBar.tsx` & `client/App.tsx`: Slim TopBar, right-aligned Env selector, per-tab sub-mode bar (`调试 | 文档预览 | Mock`), and new `BottomBar` (`文档模式 | 调试模式`, sidebar toggle, Mock status, Cookie Manager trigger).
  - `client/components/RequestEditor.tsx`: Unified capsule address bar (Method + BaseURL chip + Path + split `发送 / 保存`), `<ParamGrid>` integration, draggable splitter + vertical/horizontal layout toggle.
  - `client/components/Sidebar.tsx`: Plain-text colored short methods (`GET/POST/DEL/PUT/PAT`), folder counts, grey strikethrough for `deprecated: true`, filter funnel (method / deprecated), compact `+` create menu (HTTP / GraphQL / WS / SSE / Folder).
  - `client/components/ResponseViewer.tsx`: Top header with `校验响应` toggle + expected status dropdown (`Response (200) v`), plus new **实际请求 (`Actual Request`)** tab.
  - `client/styles.css` & `client/i18n.ts`: Clean table borders, capsule focus ring, short method colors, zh/en i18n keys.
- **Sprint 1 Tests & Acceptance**:
  - Unit tests in `tests/api-studio-core.test.ts` for `actualRequest` redaction (vault secrets, Bearer/API-Key/Cookie scrubbed), `validationEnabled` toggle, and status-specific schema selection (`200` vs `201` vs `400`).
  - Phase 4: Build plugins (`npm run build:plugins && npm run check:plugins`), run `npm run check`, capture headless Chromium screenshots of API Studio (light & dark) side-by-side against `image_b15bad.png`, and run `independent-code-review` + `ui-ux-interaction-audit`.

### Sprint 2 — Complete Debugging Loop & Full-Screen Doc/Try-It Polish

- **Matrix IDs**: `P2-02`, `P2-03`, `P2-04`, `P2-05`, `P2-06`
- **Target Files**:
  - `shared/types.ts` & `shared/cookie-jar.ts` _(new)_: Domain/path/expiry cookie matching, `Set-Cookie` ingestion, manual CRUD, and redaction.
  - `worker/http-executor.ts` & `worker/index.ts`: Per-endpoint `settings` (`timeoutMs`, `followRedirects`, `encodePath`), Cookie Jar auto-attach + auto-save, declarative `preProcessors` (`setVar`, `wait`, `runEndpoint` with cycle guard).
  - `client/components/RequestEditor.tsx`: Add `Cookies`, `前置操作`, and `设置` sub-tabs.
  - `client/components/Modals.tsx`: Add Cookie Manager modal (linked from BottomBar & Cookies tab).
  - `client/components/ResponseViewer.tsx`: Line-numbered, foldable, searchable JSON/XML viewer + 1-click **"提取为响应示例 / 响应定义"** button.
  - `client/components/DocView.tsx` & `client/components/TryItDrawer.tsx`: Wide-screen pure-white doc layout with flat single-line response field rows + floating right `在线运行` card with compact `+ Query / + Header / + Cookie / + Body` chips (aligned to `image_b1508a.jpg`).
- **Sprint 2 Tests & Acceptance**:
  - Unit tests for Cookie Jar domain/path/expiry/Secure matching & redaction, `preProcessors` cycle guard & secret scrubbing, and `settings` timeout/redirect enforcement.
  - Phase 4 side-by-side screenshot audit against `image_b1508a.jpg` + `independent-code-review`.

### Sprint 3 — Design-First Contract Authoring, Multi-Case & Full Schema Validator

- **Matrix IDs**: `P3-01`, `P3-02`, `P3-04`
- **Target Files**:
  - `shared/types.ts`: Add `ApiEndpointCase` (`id`, `name`, `pathParams`, `params`, `headers`, `body`, `assertions`) on `ApiEndpoint.cases`.
  - `shared/schema-engine.ts`: Expand validator to support `minLength`/`maxLength`, `pattern` (ReDoS-safe bounded regex), `minimum`/`maximum`/`multipleOf`, `minItems`/`maxItems`, `nullable`, and configurable `additionalProperties` toggle.
  - `client/components/DesignView.tsx` _(new)_: Per-endpoint `设计` view (edit path, summary, tags, deprecated, parameter definitions, and visual JSON Schema builder synced live to `docMeta`, `requestSchema`, and `responseSchema`).
  - `client/components/Sidebar.tsx` & `client/components/RequestEditor.tsx`: `保存为用例` action + expandable case sub-items under each endpoint + Collection Runner support for running saved cases.
- **Sprint 3 Tests & Acceptance**:
  - Unit tests for all new JSON Schema constraints + ReDoS safety + Case CRUD & runner execution.
  - Phase 4 visual & independent code review.

### Sprint 4 — Official Full OpenAPI Hub & Large-Collection Scale

- **Matrix IDs**: `P4-01`, `P4-02`
- **Target Files**:
  - `shared/hub-templates.ts`: Add verified official full OpenAPI spec URLs (GitHub REST API, OpenAI, Stripe, Anthropic, Swagger Petstore) with dual mode: **"拉取官方完整规范"** (cached locally via `fetchRemoteSpecSafely`) + **"导入离线精简示例"** fallback.
  - `worker/index.ts`: Safe streaming/size-capped fetch (up to 12 MiB with timeout & SSRF/DNS-rebinding checks) + incremental tag grouping.
  - `client/components/Sidebar.tsx`: Collapsible tag groups + windowed/virtualized rendering and debounced search so 1,000+ endpoints open and filter smoothly at 60fps.
- **Sprint 4 Tests & Acceptance**:
  - Stress test with 1,000+ synthetic endpoints verifying import speed, search latency, and zero UI freeze.
  - Phase 4 visual & independent code review.

---

## 3. Phase 4 Mandatory Exit Gate (Every Sprint)

Before any `PARITY_MATRIX.md` item may flip from `Ready for QA` to `Verified`:

1. `export PATH="$HOME/.local/node24/bin:$PATH"`
2. `npm run build:plugins && npm run check:plugins`
3. `node --test --import tsx tests/api-studio-core.test.ts` (all tests green, including new regression tests)
4. `npm run check:headers && npm run check && npm run build`
5. Real-DOM headless Chromium screenshot compared side-by-side against Apifox reference screenshots (`ui-ux-interaction-audit`).
6. Isolated read-only `independent-code-review` subagent pass with **Approve** verdict.
7. Update `PARITY_MATRIX.md` statuses + `Lessons Learned` in the same commit before pushing to `origin/feat/workbench-plugin-system`.
