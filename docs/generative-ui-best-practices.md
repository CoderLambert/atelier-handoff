# 生成式 UI 最佳实践指南：`json-render` 与 `A2UI`

本文系统整理了 **Vercel Labs `json-render`** 与 **Google `A2UI`（Agent-to-User Interface）** 两套主流声明式生成式 UI（Generative UI）体系的核心最佳实践，涵盖架构原则、工程细节、选型决策，以及与 Atelier 工作台现有 `render_ui` 实现的对照与演进建议。

---

## 1. 背景与定位总览

两者都奉行**声明式、受限组件目录（Catalog-constrained）**路线——模型永远不直接生成可执行 HTML/JSX/JS，而是输出符合白名单契约的结构化 JSON，由客户端安全地映射为本地原生组件。但它们解决的层级不同：

| 维度           | `json-render`（Vercel Labs）                                                                                                                | `A2UI`（Google，Apache 2.0，v1.0）                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **核心定位**   | **渲染引擎与开发框架（SDK 层）**：面向应用内嵌 AI UI 的全栈工具链                                                                           | **开放传输协议（Protocol 层）**：面向跨平台、跨信任边界的 Agent UI 标准                          |
| **核心抽象**   | `Schema` + `Catalog`（Zod）+ `Registry` + 扁平 `Spec`（`{ root, elements, state }`）                                                        | `Surface` 生命周期（`createSurface` / `updateComponents` / `updateDataModel` / `deleteSurface`） |
| **流式传输**   | **SpecStream**：JSONL 承载 RFC 6902 JSON Patch + RFC 6901 JSON Pointer                                                                      | JSONL / SSE 承载 Surface 增量消息，组件树与数据模型独立流式推送                                  |
| **状态与联动** | 内置 `$state` / `$bindState`、内置校验器、`watch` 级联联动                                                                                  | 客户端维护独立 Data Model，组件通过 JSON Pointer 绑定数据路径                                    |
| **典型渲染端** | React、Vue、Svelte、Solid、React Native、Ink、PDF、Email、Slack/Teams 等                                                                    | Web、Android Jetpack Compose（Material 3）、Flutter、Angular                                     |
| **互操作关系** | 官方提供 [A2UI 集成](https://json-render.dev/docs/a2ui) 与 [AG-UI 集成](https://json-render.dev/docs/ag-ui)，可直接作为 A2UI 的客户端渲染器 | 可与 MCP（Resources/Tools）及 A2A 协议组合，向下对接任意符合 Catalog 的客户端渲染器              |

---

## 2. 跨框架通用最佳实践

无论采用 `json-render` 还是 `A2UI`，以下四条底线原则直接决定生成式 UI 的稳定性、成本与安全性。

### 2.1 克制使用 UI：明确「何时不用生成式 UI」

- **适用场景**：结构化对比（表格/多方案卡片）、多步骤收集信息（表单/向导/审批）、高后果操作确认（预约、下单、发布、配置变更）、实时指标与图表展示。
- **反模式（不要用 UI）**：开放式解释、概念问答、长篇写作、简单两三句话就能说清的答复。强行把纯文字包进 `Card + Heading + Text` 只会增加 Token 消耗、拉高首字延迟，还会打断用户的阅读流。
- **落地方式**：在系统提示词中明确告知模型「仅当交互或结构化展示明显优于 Markdown 时才调用 UI 工具」。

### 2.2 Catalog 词汇表克制与 Token 预算控制

- **为什么重要**：整个 Catalog 的组件定义和属性 Schema 都会进入系统提示词。组件越多、嵌套属性越深，不仅上下文成本越高，模型在相似组件间犹豫或幻觉的概率也越大（[LogRocket](https://blog.logrocket.com/vercel-json-render-dynamic-ui/)、[Callstack](https://www.callstack.com/blog/building-apps-where-ai-generates-the-ui)）。
- **最佳实践**：
  1. **控制核心组件规模**：优先提供 15–30 个高内聚语义组件（如 `Card`、`Metric`、`Table`、`Tabs`、`Select`），避免暴露底层 CSS/排版原语（如任意 `padding`/`color`/`className`）。
  2. **样式收口到设计系统**：把品牌色、间距、暗色模式、无障碍属性全部收敛在客户端组件实现里，只向模型暴露有限的语义枚举（例如 `variant: "info" | "warning" | "error"`）。
  3. **按场景裁剪 Catalog**：复杂应用可按任务域（数据分析、表单收集、审批流）派生子 Catalog，而不是把全站组件一次塞给模型。

### 2.3 扁平图结构（Flat Adjacency List / DAG）优于深层嵌套树

- **为什么重要**：LLM 生成深层嵌套 JSON 时容易丢失闭合括号，且在流式输出阶段，外层节点未闭合前很难做局部渲染和增量 Patch。
- **最佳实践**：
  - 将组件树表达为「`root` ID + 扁平 `elements` 字典（每个节点通过 `children: string[]` 引用子节点）」。
  - 渲染前做有向无环图（DAG）校验：检测孤儿节点、循环引用、未知组件名、重复 ID。
  - **流式交互防护**：在流式传输尚未完成前，对渲染中的表单和按钮禁用交互（如利用原生 `inert` 属性或只读态），避免用户在 Spec 半成品上误点触发不完整 Action。

### 2.4 能力白名单与运行时二次鉴权（Capability-based Security）

- **永远不信任模型输出**：哪怕模型被提示词约束了，仍可能因为 Prompt Injection 或幻觉生成越权参数、恶意 URL（如 `javascript:`）或伪造动作名。
- **三层防线**：
  1. **Schema 静态校验**：渲染前用 Zod/JSON Schema 过滤未知组件与非法 Props，非法节点静默降级或丢弃，绝不直接抛给 UI 布局引擎崩溃整页。
  2. **Action 白名单声明**：只允许触发 Catalog 明确声明的命名动作（如 `open_url`、`submit_form`），禁止透传任意代码或脚本。
  3. **宿主机/服务端二次鉴权**：客户端处理器或后端 API 在真正执行写入、发消息、开链接、调文件等操作前，必须重新校验协议白名单（如仅允许 `https://`）、路径边界、用户权限及防重复点击。

---

## 3. `json-render` 最佳实践详解

### 3.1 Schema 与 Catalog 契约驱动（Single Source of Truth）

- **核心机制**：通过 `@json-render/core` 的 `defineSchema` 和 `defineCatalog` 用 Zod 声明组件 Props、子槽位（`slots`）和可执行动作（`actions`），再由渲染端 `Registry` 逐一绑定实际组件实现（[Catalog 文档](https://json-render.dev/docs/catalog)、[Custom Schema 文档](https://json-render.dev/docs/custom-schema)）。
- **最佳实践**：
  - **写好每个组件与动作的 `description`**：模型不仅看类型，更依赖 `description` 判断使用时机（例如注明「`Metric` 仅用于单一核心 KPI，不要塞长段落」或「`Button` 绑定 `submit` 动作时需与表单字段位于同一容器内」）。
  - **严格区分容器与叶子节点**：只有容器组件声明 `slots`（如 `slots: ["default"]`），防止模型把子节点错误挂到 `Text` 或 `Badge` 下。
  - **用 `catalog.prompt()` 自动生成提示词**：不要手写与代码分离的提示词文档。通过 `catalog.prompt({ customRules: [...] })` 从同一份 Zod 定义自动推导提示词，确保 Schema 演进时提示词零漂移。

### 3.2 按场景区分生成模式：Inline Mode vs Standalone Mode

官方明确区分两种生成模式（[Generation Modes 文档](https://json-render.dev/docs/generation-modes)）：

- **Inline Mode（对话内嵌模式）**：适合 Chat / Copilot 助手。模型正常输出 Markdown 文本，在需要结构化展示或交互时穿插 Spec 流，通过 `createJsonRenderTransform` 将文本流与 JSONL Patch 流分离渲染。
- **Standalone Mode（独立画布/全页模式）**：适合仪表盘生成器、动态表单、低代码工作台。模型只输出纯 JSONL Spec，不混杂对话寒暄，最大化吞吐与确定性。
- **实践建议**：不要在需要全屏稳定渲染的场景使用 Inline Mode（容易混入多余解释文字破坏布局），也不要在日常问答场景强行套用 Standalone Mode。

### 3.3 流式增量渲染与多轮 Patch（SpecStream）

- **核心机制**：`json-render` 采用 **SpecStream**（基于 RFC 6902 JSON Patch 与 RFC 6901 JSON Pointer 的 JSONL 流），每行一个最小原子操作（`add` / `replace` / `remove` / `move` / `copy` / `test`），客户端用 `createSpecStreamCompiler` 边收边编译（[Streaming 文档](https://json-render.dev/docs/streaming)、[Deska `@json-render/core` 实践](https://deska.dev/skills/vercel-labs/json-render/core)）。
- **最佳实践**：
  1. **先发骨架、再填数据**：提示词引导模型先输出 `/root` 和顶层布局容器，再依次追加子卡片与具体数据行，让用户 1 秒内看到渐进骨架而非空白等待。
  2. **多轮修改传 `initialSpec` 增量 Patch**：当用户说「把图表改成折线图」或「把第二列隐藏」时，传入上一轮的 `initialSpec`，让模型仅输出几行 `replace` / `remove` Patch，而不是整棵树重新生成——既省 Token 又避免界面整体闪烁。

### 3.4 状态绑定、表单校验与 Watchers 级联联动

- **数据绑定（[Data Binding 文档](https://json-render.dev/docs/data-binding)）**：
  - 使用 RFC 6901 JSON Pointer 区分只读引用 `{ "$state": "/filters/region" }` 与双向绑定 `{ "$bindState": "/form/email" }`。
  - 将初始数据与展示组件解耦，统一放在 `spec.state` 中，方便多组件共享同一数据源。
- **声明式校验（[Validation 文档](https://json-render.dev/docs/validation)）**：
  - 优先复用内置校验器（`required`、`email`、`minLength`、`maxLength`、`pattern`、`min`、`max`、`numeric`、`url`、`matches`、`equalTo`、`lessThan`、`greaterThan`、`requiredIf`），结合 `validateOn`（`change` / `blur` / `submit`）控制反馈时机。
  - 利用 `$state` 做跨字段校验（如确认密码、结束日期晚于开始日期），把确定性校验留在客户端完成，不必回传 LLM。
- **Watchers 级联联动（[Watchers 文档](https://json-render.dev/docs/watchers)）**：
  - 对存在上下游依赖的控件（例如「选国家 → 刷新城市列表」「切换时间范围 → 重新拉取图表数据」），在元素上配置 `watch` 监听状态路径并直接触发客户端/API Action，**避免每次联动都触发一次完整的 LLM 推理往返**。

### 3.5 容错校验与无损自动修复

- **核心机制**：在渲染或落库前调用 `validateSpec` 与 `autoFixSpec`（[Skybridge 实战案例](https://docs.skybridge.tech/examples/generative-ui)）。
- **最佳实践**：
  - **区分无损修复与有损修复**：`autoFixSpec` 会将修复动作划分为 lossless（如补齐可推断的默认结构）和 lossy（如裁剪悬空引用节点）。在严格业务场景下传入 `{ lossy: false }`，避免静默删掉关键业务字段；遇到不可无损修复的 Spec 时，优先降级为结构化文本摘要或触发一次带错误详情的重试。

### 3.6 多端复用、MCP Apps 与静态代码导出

- **一次 Spec、多端渲染**：同一套 `@json-render/core` Catalog 可对接 React、Vue、Svelte、Solid、React Native/Expo、Ink 终端、React Email、React PDF、Chat SDK（Slack/Teams/Discord）等渲染器（[官方示例集](https://json-render.dev/examples)）。
- **MCP Apps 生态封装**：使用 `@json-render/mcp`（`createMcpApp`、`registerJsonRenderTool`、`useJsonRenderApp`）可将业务 Catalog 直接暴露为 MCP App，供 Claude、ChatGPT、Cursor、VS Code 等宿主直接渲染（[`@json-render/mcp` API](https://json-render.dev/docs/api/mcp)）。
- **无运行时代码导出**：当 AI 生成的界面需要沉淀为长期维护的静态页面或组件代码时，使用 `@json-render/codegen` 导出标准框架代码，移除运行时依赖（[Code Export 文档](https://json-render.dev/docs/code-export)）。

---

## 4. `A2UI` 最佳实践详解

### 4.1 Surface 生命周期与「组件树 / 数据模型」彻底分离

A2UI（v1.0 于 2026 年 11 月发布，[Exaful 解读](https://www.exaful.com/blog/a2ui-google-agent-driven-ui-protocol)）将一次 UI 交互建模为独立的 **Surface**，并通过四类核心协议消息管理生命周期（[CopilotKit A2UI 文档](https://docs.copilotkit.ai/generative-ui/a2ui)）：

1. **`createSurface`**：初始化画布并完成客户端 Catalog 能力协商（Negotiation）。
2. **`updateComponents`**：以扁平邻接表形式下发或增量更新组件结构。
3. **`updateDataModel`**：基于 JSON Pointer 独立推送或局部更新数据模型。
4. **`deleteSurface`**：任务结束时显式回收画布资源。

- **最佳实践**：把「界面骨架」和「业务数据」拆开推送。后端工具拉取到新数据（例如实时航班价格、股票行情、审批状态）时，只发 `updateDataModel`，不重发组件树，能显著降低带宽占用并避免原生 UI 重建导致的焦点丢失或滚动跳动。

### 4.2 Dynamic Schema vs Fixed Schema 分级策略

A2UI 推崇按业务确定性选择 Schema 生成策略（[CopilotKit A2UI 文档](https://docs.copilotkit.ai/generative-ui/a2ui)）：

- **Fixed Schema（固定模板 + 动态数据）**：对于高频、强规范的业务卡片（订单确认、机票卡片、诊所预约、付款明细），提前手写并缓存标准 A2UI 组件模板，LLM 或工具只负责通过 `updateDataModel` 填入数据。**延迟最低、一致性 100%、几乎零布局幻觉**。
- **Dynamic Schema（动态组装结构 + 数据）**：仅在长尾、探索性或用户需求高度开放的场景下，让 Agent 动态生成 `updateComponents` 结构。
- **经验法则**：生产系统通常应保持 **70%–80% Fixed Schema + 20%–30% Dynamic Schema**，而不是把所有界面都交给 LLM 从零拼装。

### 4.3 与 MCP 和 A2A 结合的三层动态度架构

Google 在 [A2UI + MCP Apps 官方架构指南](https://developers.googleblog.com/a2ui-and-mcp-apps/) 中给出了按动态程度分层的标准模式，用来替代体验割裂的 iframe 嵌入：

| 层级                 | 协议组合                  | 适用场景                                     | 核心收益                                           |
| -------------------- | ------------------------- | -------------------------------------------- | -------------------------------------------------- |
| **L1 静态/规范型**   | `A2UI over MCP Resources` | 隐私协议、固定设置页、标准帮助卡片           | 零 LLM 合成开销、可缓存、原生宿主样式              |
| **L2 模板/参数化型** | `A2UI over MCP Tools`     | 工具结果视图（查询表单、检索卡片、单据预览） | 绑定工具入参与返回值，无 iframe 样式割裂与高度抖动 |
| **L3 开放生成型**    | `A2UI over A2A`           | 跨组织/多 Agent 协作的开放式任务流           | 远程 Agent 只发意图与结构，宿主端统一渲染和治理    |

### 4.4 防御式原生渲染与稀疏数组保护

在移动端（如 Android Jetpack Compose Material 3）和跨端原生渲染器中，A2UI 官方强调**防御式渲染（Defensive Rendering）**（[Android Developers A2UI 指南](https://developer.android.com/develop/ui/compose/agentic/render-surfaces)）：

- **非法 Props 前置拦截**：模型或远程 Agent 传入的缺失字段、越界数值、未知枚举必须在解析层完成过滤或回退默认值，绝不能透传到底层原生布局引擎引发崩溃。
- **稀疏数组 OOM 防护**：当 Agent 通过 JSON Pointer 写入超大索引（例如 `/items/1000000`）时，禁止按最大下标分配连续数组；应使用自适应稀疏 Map 存储列表数据，防止单个异常消息打爆客户端内存。
- **主题与无障碍由宿主接管**：Agent 不指定像素级字体/颜色，由客户端自动继承系统主题（如 Material 3 动态配色）、字号缩放与屏幕阅读器语义。

### 4.5 跨信任边界的零信任安全模型

- 当 UI 来自第三方远程 Agent（A2A 场景）时，宿主客户端视所有入站 A2UI 消息为**不可信输入**。
- **最佳实践**：
  - 仅在 `createSurface` 阶段向外部 Agent 暴露最小化 Catalog 能力集。
  - 所有高风险用户动作（支付、授权、外链跳转、数据提交）均由宿主客户端弹窗二次确认并独立签名，外部 Agent 无法绕过宿主安全边界。

---

## 5. 选型决策指南

| 你的目标场景                                                    | 推荐方案                               | 理由                                                                            |
| --------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| **自有 Web / Electron / React 应用内嵌 AI 交互 UI**             | 优先 **`json-render`**                 | TypeScript + Zod 类型安全极佳，接入成本低，内置 SpecStream、表单校验与 Watchers |
| **需要同一套规范输出到 Web + 邮件 + PDF + Slack/终端**          | 优先 **`json-render`**                 | 多端官方渲染器开箱即用，且支持 `@json-render/codegen` 导出静态代码              |
| **构建跨组织多 Agent 平台（A2A）或原生 Android/Flutter 客户端** | 优先 **`A2UI`**                        | 协议中立、Apache 2.0 开放标准、Surface 生命周期与跨信任边界设计成熟             |
| **既想兼容 A2UI 开放协议，又想在前端用成熟的 React 渲染工具链** | **`A2UI` 协议 + `json-render` 渲染器** | `json-render` 官方支持自定义 Schema 消费 A2UI，可兼得开放协议与前端开发体验     |

---

## 6. 对 Atelier 工作台的对照与演进建议

结合 Atelier 当前 `feat/chat-json-render` 分支的实现（`shared/ui-catalog/catalog.ts`、`server/modules/runs/mcp-tools/ui-tools.ts`、`.claude/rules/genui.md`），对照上述最佳实践的现状与后续可演进项如下：

### 6.1 已落地的最佳实践

| 实践项                 | Atelier 当前实现                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Catalog 词汇表克制** | 精简收敛为 **24 个语义组件**（6 布局 + 11 展示/数据 + 7 交互/表单）与 **4 个白名单动作**（`send_reply`、`copy_text`、`open_url`、`open_file`），无任意 HTML/CSS 注入。 |
| **扁平 DAG 校验**      | `shared/ui-catalog/validate.ts` 在渲染前校验结构合法性与组件白名单。                                                                                                   |
| **流式解析与防误触**   | `shared/ui-catalog/streaming.ts` 配合 `streamingStateStore` 支持流式局部 JSON 解析，并在流式阶段通过原生 React 19 `inert` 禁用未就绪表单与按钮。                       |
| **表单校验与防连点**   | 客户端完成必填/格式校验与提交防重，避免无效往返。                                                                                                                      |
| **工具与权限边界**     | `mcp__atelier__render_ui` 仅注册于主会话运行（子 Agent 禁用），降低不可控嵌套输出风险；扩展规范沉淀在 `.claude/rules/genui.md`。                                       |

### 6.2 后续可演进方向（按性价比排序）

1. **引入高频场景的 Fixed Schema 预置模板（借鉴 A2UI）**
   - 对工作台高频出现的任务（如 Git Diff 审核卡片、多方案选择确认单、命令执行风险审批卡），封装预置 Spec 模板或专用工具参数，让模型只填结构化数据而非每次重拼布局树，进一步降低延迟与 Token 消耗。
2. **支持多轮局部增量 Patch（借鉴 `json-render` SpecStream）**
   - 当用户围绕同一张已渲染卡片提出微调（如「加一列」「筛选失败项」）时，基于既有 Spec 做 JSON Patch 增量更新，而不是整卡重绘。
3. **补齐客户端级联联动（借鉴 `json-render` Watchers）**
   - 当表单存在明显的前后字段联动（例如切换环境后动态刷新可选配置项或预览命令）时，优先在客户端状态层触发本地联动或轻量查询，减少不必要的 LLM 整轮调用。
4. **细化扩展工作台 Action 时的安全分层**
   - 后续如新增与工作台深度联动的 Action（如创建 Ticket、切换 Worktree、触发脚本），坚持「前端只派发命名意图 → 后端/Electron 主进程统一做路径/权限校验与确认拦截」的 IPC 式白名单模式，避免在 UI 规格中暴露底层执行细节。
5. **保持协议演进弹性**
   - 如果未来 Atelier 需要接入外部 MCP Apps 或远程 A2A Agent 返回的 UI，可直接复用 `json-render` 的自定义 Schema 能力做一层 A2UI 适配，无需推翻现有 24 个基础组件的渲染实现。

---

## 7. 参考资料

- **Vercel Labs `json-render`**
  - [Catalog 文档](https://json-render.dev/docs/catalog)
  - [Specs 文档](https://json-render.dev/docs/specs)
  - [Custom Schema & Renderer 文档](https://json-render.dev/docs/custom-schema)
  - [Generation Modes 文档](https://json-render.dev/docs/generation-modes)
  - [Streaming（SpecStream）文档](https://json-render.dev/docs/streaming)
  - [Data Binding 文档](https://json-render.dev/docs/data-binding)
  - [Validation 文档](https://json-render.dev/docs/validation)
  - [Watchers 文档](https://json-render.dev/docs/watchers)
  - [`@json-render/mcp` API 文档](https://json-render.dev/docs/api/mcp)
  - [Code Export 文档](https://json-render.dev/docs/code-export)
  - [A2UI 集成文档](https://json-render.dev/docs/a2ui) / [AG-UI 集成文档](https://json-render.dev/docs/ag-ui)
  - [官方示例集](https://json-render.dev/examples)
- **Google `A2UI`**
  - [Google Developers Blog: A2UI and MCP Apps](https://developers.googleblog.com/a2ui-and-mcp-apps/)
  - [Android Developers: Render A2UI surfaces in Jetpack Compose](https://developer.android.com/develop/ui/compose/agentic/render-surfaces)
  - [CopilotKit: A2UI Generative UI Guide](https://docs.copilotkit.ai/generative-ui/a2ui)
  - [Exaful: A2UI Explained](https://www.exaful.com/blog/a2ui-google-agent-driven-ui-protocol)
- **社区实践与对比分析**
  - [Snowplow: json-render explained](https://signals.snowplow.io/learning/generative-ui/json-render-explained)
  - [LogRocket: Exploring Vercel's JSON Render](https://blog.logrocket.com/vercel-json-render-dynamic-ui/)
  - [Callstack: Building Apps Where AI Generates the UI](https://www.callstack.com/blog/building-apps-where-ai-generates-the-ui)
  - [Deska: `@json-render/core` Skill Reference](https://deska.dev/skills/vercel-labs/json-render/core)
  - [Skybridge: Generative UI Example](https://docs.skybridge.tech/examples/generative-ui)
  - [Vercel's json-render vs. Google's A2UI (Medium)](https://dipjyotimetia.medium.com/vercels-json-render-vs-google-s-a2ui-the-head-to-head-6f213cf1a23b)
  - [GitHub Discussion: vercel-labs/json-render#9](https://github.com/vercel-labs/json-render/issues/9)
