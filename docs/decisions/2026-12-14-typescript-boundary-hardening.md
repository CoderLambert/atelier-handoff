# TypeScript 边界与类型纪律加固

## 问题与范围

2026-12-14 对 `desktop/ server/ shared/ frontend/src/ packages/ scripts/ tests/` 下 1,523 个 TS/TSX/MTS/CTS 文件做 AST 扫描，排除测试与构建产物后确认：

- 前端 `api<T>()` 的响应边界没有运行时校验：`frontend/src/api/client.ts` 只做 `response.json() as Promise<T>`，`use-query/` 中约 90 处调用直接把 `T` 当可信数据。服务端与 Desktop RPC 已有 `safeParse` 边界（`desktop/host/rpc/core.mts`），前端是唯一缺口。
- 15 处 `t(key as never)` 只因 i18n 的严格字面量 key 而使用双重断言；动态 key 实际来自共享常量，运行时仍然安全，但没有校验入口。
- 20 余处 `(error as NodeJS.ErrnoException).code`、`parsed as Record<string, unknown>`、`as unknown as` 绕过类型系统；其中部分可通过类型守卫或已有 schema 消除。
- 闭合联合 switch 缺少 `never` 穷尽检查（`shared/actions/panels.ts`、`permission-tier.ts`、schedules 的 timing/状态分支等），新增变体时编译器不会报错。
- 99 处非空断言中少数确实承担了边界校验之后的“最后一次断言”，另有若干是未经校验的 `files[0]!`、`suggestions!`。
- 生产代码没有结构化日志，服务端多处 `console.error` 只输出字符串。

本次范围是**在不改变业务行为的前提下统一加固边界**：前端响应解析、i18n 动态 key、强转清理、穷尽检查、高风险断言与门禁。`Run`/`Session`/`Snapshot`/`Bootstrap` 这类深聚合契约的完整 schema 化会触发大范围服务端契约改造，本次只对已有或可低成本补齐的域（Git、Ticket、Schedule、Workspace、工具绑定、Provider 测试）落地，其余以显式遗留清单锁定。

## 查阅来源

仓库内已运行的权威实现（已读源码）：

- `desktop/host/rpc/core.mts:87-105`：`procedure.input.safeParse` / `procedure.output.safeParse`，确认“边界一次解析”的既有模式。
- `frontend/src/use-query/sessions/use-plan-revision.ts`：`api<unknown>` + `planRevisionDetailSchema.parse`，确认前端已有局部正确写法。
- `shared/workspace/workspace-layout.ts`、`shared/git/worktree-root.ts`、`shared/schedules.ts`、`shared/tickets/types.ts`：已有 Zod schema，可直接复用。
- `scripts/checks/import-boundaries.mts:343-369`：现有 AST 门禁仅禁止 `any` 与 `@ts-ignore`，未检查 `as`、`as never` 或响应解析。

外部资料（核对版本语义，未在本机运行）：

- Zod v4 文档 <https://zod.dev/api>：`z.ZodType<T>` 注解 schema、`parse`/`safeParse` 行为。
- i18next 文档 <https://www.i18next.com/overview/typescript>：严格 key 类型下动态 key 需要类型断言或运行时收窄。
- TypeScript 手册 <https://www.typescriptlang.org/docs/handbook/2/narrowing.html>：`in`/`typeof` 收窄与 `never` 穷尽检查。
- TanStack Query 文档 <https://tanstack.com/query/latest/docs/framework/react/guides/query-functions>：`queryFn` 中 `signal` 的取消语义。

## 候选对比

1. **全局响应 schema 注册表（按路径匹配）**：调用点无需改动，但路径模式与类型参数容易漂移，且无法让编译器要求新端点登记 schema。排除。
2. **把 `api<T>` 改为只接受 schema（破坏式迁移全部 90 处）**：需要先为 `Run`/`Session`/`Snapshot` 等深聚合补齐 schema，改造面覆盖服务端与桌面 RPC，超出本次可验证范围。排除为本次全量方案，保留为后续方向。
3. **重载 + 局部迁移 + 遗留预算清单（采用）**：
   - `api(path, { schema })` 返回 `z.infer`；`api(path)` 返回 `unknown`；尚未迁移的调用显式标记为 `apiLegacy`。
   - 已有 schema 的域立即迁移；深聚合与其余调用先保留在 `scripts/checks/type-safety-legacy.json`，门禁按文件计数阻止新增债务。
   - 每次迁移一个域就下调对应计数，清单只减不增。
4. **仅靠 `// eslint-disable` 或注释约束**：不可执行，排除。

i18n 采用“运行时查目录再调用类型化 `t`”的单一入口，而不是继续在调用点写 `as never`；强转按“优先 schema/守卫，确实不可表达才保留并登记”处理。

## 结论与理由

- `shared/errors.ts` 增加 `assertNever` 与结构化的 `isErrnoException`，作为共享零依赖助手。
- `frontend/src/api/client.ts` 增加 schema 重载：有 schema 时 `schema.parse`，无 schema 时返回 `unknown`；`bootstrap` 的聚合响应暂留内部泛型并记录为后续项。
- 新增 `translateDynamic(namespace, key)` 与 `translateUiMessage('namespace:key')`：先用共享目录做 `Object.hasOwn` 收窄，再读取已校验词条并复用 i18next 的 interpolator；i18next 类型化 `t` 无法接受运行时 key 联合，此实现避免断言且保持插值行为。key 不在目录时原样返回并保持现有降级行为。
- Git、Ticket、Provider 测试、Schedule、Workspace/Worktree、工具绑定等响应改为 schema + `z.infer`；其余深聚合进入遗留清单。
- 非空断言：本次修复闭包内失效收窄、`find`/正则结果、`Map.get` 前置判断缺失等高风险点；其余 34 个文件按现状登记计数，门禁只允许减少或持平。
- 门禁扩展：新增 `npm run check:type-safety`（`scripts/checks/type-safety.mts`），禁止 `as never`，按文件计数约束 `as unknown as`、非空断言与 `apiLegacy`；预算清单为 `scripts/checks/type-safety-legacy.json`。
- 结构化日志本次不做全局替换：现有 `console` 仍分散在桌面/服务端子进程，直接替换会改变日志采集格式；记录为后续独立决策，本次只修正错误日志丢失 `code`/`message` 的局部问题。

## 验证和回退条件

验证：

- `npm run check:architecture`、`npm run check:query`、`npm run check:type-safety`、`npx tsc --noEmit`。
- 受影响域的单测（`node --test` 或仓库脚本）与前端构建。
- 新增门禁在故意加入超出预算的 `apiLegacy` / `as unknown as` / 非空断言，或任意 `as never` 时应失败；移除后应通过（`tests/type-safety-check.test.ts` 覆盖检测与预算逻辑）。
- `npx prettier --check` 仅针对改动文件。

回退：

- 任一 schema 在真实响应上误报（字段缺失、可空性不一致）时，先修 schema 或将该端点移入遗留清单，不关闭门禁。
- 若 i18n 动态入口导致缺 key 显示变化，恢复调用点断言并记录例外。
- 若性能敏感端点因深拷贝解析出现可观测退化，改为 `safeParse` + 局部懒解析并记录基准。

## 落地进展与最终状态

后续批次已完成全仓收尾，并将棘轮预算收紧至最终基线（`scripts/checks/type-safety-legacy.json`）：

- **`nonNullAssertions`**：99 → **0**（全仓清零锁死）。
- **`apiLegacy` 与 `bootstrap`**：`apiLegacy` 从 58 → **0** 并删除导出（AST 门禁与单测继续保留以防回流）；`frontend/src/api/client.ts` 移除 `requestJson<T>` 泛型强转，`bootstrap()` 使用 `bootstrapSchema` 校验完整引导快照，内部 CSRF 续期通过 `csrfResponseSchema` 单独校验。
- **`doubleAssertions`**：降至 **2 处**，均为已核验的第三方 `.d.ts` 边界：
  - `desktop/channels/telegram/callback-codec.mts`（1 处）：`grammy/web` 运行时使用原生 Web `AbortSignal`，而其发布声明引用 `abort-controller` Node shim。
  - `server/modules/runs/side-chat/discussion-sdk.ts`（1 处）：兼容代理可能返回精简 Anthropic SSE 帧（已补 `canEmitStreamEvent` 嵌套对象防空守卫，并移除 `orderedBlocks` / `BetaMessage` 两处双断言）。
- **审计沉淀的响应 schema 约束**（已同步写入 `.claude/rules/api.md` 与 `AGENTS.md`）：响应实体统一采用前向兼容的 `z.looseObject` 结构型 wire schema，不复用表单提交约束，且对带本地化错误映射的 hook 保持 `z.ZodError` 文案归一化。
