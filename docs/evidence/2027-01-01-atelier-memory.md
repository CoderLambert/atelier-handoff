# Atelier Memory 验收记录

Linux x64，Node 26.13.1。以隔离目录、临时 SQLite、新项目、独立浏览器资料与合成工具记录验证。[边界和回退](../decisions/2027-01-01-atelier-memory.md)及[分阶段执行日志](../../openspec/roadmaps/build-atelier-desktop/task-logs/2027-01-01.md)保留设计取舍、审查修复及源提交。

## 在隔离工作台复核

| 操作                                                     | 应观察到的结果                                                                                         | 已合入的交付                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 在项目记忆工作台选择“仅手动”，然后置顶                   | 重启后可手动查到，自动提供策略不变。未配置策略的旧条目保留原行为                                       | ATELIER-84 [#283](https://github.com/CoderLambert/atelier-handoff/pull/283)  |
| 更多输入操作 → 自动记忆 → 仅本轮停用。新会话也可选择停用 | 从“本轮记忆”核对来源、版本、入选或省略原因，编辑或忘记。停用不清除已经发出的历史                       | ATELIER-86 [#285](https://github.com/CoderLambert/atelier-handoff/pull/285)  |
| 打开个人偏好，预览后只提升回答语言，再去另一项目和模型   | 通用偏好可用，原项目路径及自定义内容不出现。关闭项目开关或撤销后复查                                   | ATELIER-87 [#286](https://github.com/CoderLambert/atelier-handoff/pull/286)  |
| 在规则顾问预览相关来源，按需确认一次 AI 复核             | 有范围、原文和有限证据。采用先填草稿，版本变化拒绝旧结果，笔记可只手动提供                             | ATELIER-110 [#287](https://github.com/CoderLambert/atelier-handoff/pull/287) |
| 在项目学习授权后，用两次独立会话表达相同的隐含偏好       | 已确认后才按项目提供。可纠正、忽略、关闭学习或忘记。关闭学习保留已确认项                               | ATELIER-111 [#288](https://github.com/CoderLambert/atelier-handoff/pull/288) |
| 开启任务经验，检查同一验证命令失败、修复、再成功的记录   | 可回到原轨迹。核实采用后在相同环境和症状下最多提示一条，锁文件改变后拒绝复用                           | ATELIER-123 [#289](https://github.com/CoderLambert/atelier-handoff/pull/289) |
| 确认两次独立的同类修复后提炼 Skill                       | 查看差异、编辑、复核授权后写入本机全局库，手动调用。只能修订受管项，可退回版本或停用                   | ATELIER-125 [#295](https://github.com/CoderLambert/atelier-handoff/pull/295) |
| 打开知识整理，查看重复、冲突、失效和使用记录             | 固定受管技能可防止归档，解除后可归档再恢复，不自动清空用户资料                                         | ATELIER-127 [#296](https://github.com/CoderLambert/atelier-handoff/pull/296) |
| 历史回忆 → 输入具体主题 → 查看来源                       | 仅当前项目有效会话，显示时间、讨论或决定、上下文，复验后定位原文。删除后不再提供，历史不会自动成为指令 | ATELIER-128 [#301](https://github.com/CoderLambert/atelier-handoff/pull/301) |

新界面隐藏工具栏时先展开“更多输入操作”或“更多导航操作”。个人偏好不依赖插件。项目文件由插件单写，原生库只保存可选的九种通用行为及各域受限状态。语义学习与经验复盘默认关闭。项目学习只对经过初筛的原始输入调用授权模型，每项目每 UTC 日最多四次，每次最多 240 字和 160 输出 tokens，8 秒超时，候选 7 天、忽略 30 天。普通会话不等待提炼。

## ATELIER-130 组合验收

从 f45c38ec 开始，快进到 c2d3c8ba（主线数据库 v40）后验证。最终代码和测试指纹为 `d35fd1ea0dcb9fbd64ac225f8918856f47af6aa019db9262971997bcfe4a5b9e`，以该基线对本次源码及测试执行 git diff --binary 并取 SHA256，排除 docs 和 openspec。

- 真实安装的 2.3.0 Worker 在 4 个中英复合任务里继续提供相反的语言偏好，适用集合初测 29/33。修复后复验 37/37，无关误提供 0/22。新增反例包括“这次不用调研，请用英语回复”、TypeScript 编程任务、Markdown 和 JSON 格式要求。只识别标准目录原文与有限的显式要求，自定义规则的任意语义冲突仍需复核。
- 运行 `node --import tsx --test tests/project-memory-evaluation.test.ts`。共 91 组，含 59 组召回、30 组插件建议、2 组独立语义探针。插件建议正确 16/16，正例覆盖 16/18。纯插件未识别“以后把结论放前面”及“每次你都说一大堆背景，我还得翻到最后看建议”后接“你先告诉我推荐哪一个”。原生语义学习另测。
- 在隔离安装中，Hook 从调用到最终条目选择，59 次稳态 P95 为 9.84 ms，两个项目首次为 60.59 与 61.36 ms。首次样本超过 50 ms，不用稳态数据替代。
- 另用临时夹具连接 startRunRuntimeSession、真实 Worker、SQLite、学习项、个人默认值与已确认经验。复用离线 defaults，加入已确认的结论优先及个人中文、结论优先、简洁，构造 npm 构建失败、补依赖、复验通过的工具终态。输入“当前工作树构建失败，检查依赖。”，交替开启和暂停，各预热一次。计时含入队和读取回调写入，使用 SDK 消费替身、隔离路径校验，不含推理。60/60 次标准偏好、旧笔记和经验各出现一次，60/60 次暂停均无新增。启用 P50/P95 为 10.66/17.85 ms，暂停为 1.78/3.10 ms，首次启用 65.51 ms。发现“先读项目说明”误伤结论优先后增加独立回归。
- v40 环境下，项目记忆、原生记忆、插件钩子及相邻绑定 160/160，另有上述离线评测通过。真实 Chromium 项目记忆目录 17/17，含界面替身与真实安装用例。Linux Electron 45.4.1 无插件个人偏好 1/1。真实 SDK 发往本地替身网关的请求验证模型选择、授权隔离、复句例外、停用、恢复及去重。聊天返回 404，分类与顾问返回固定结果。项目插件自 #287 未修改，复用插件 159/159。
- 历史排序中文首条 11/11、英混 12/12、无关误召回 0/7，决定与需求标签 26/26、2/2。按批处理，每批至多 16 个会话引用、320 条、2 MiB。未建向量库和历史全文副本。缺少主题的指代、跨批重复与移动中的游标仍有限制。
- 经验仅覆盖 npm、pnpm、yarn 的部分前台验证。离线 npm 实际退出码从 1 到 0，运行工具事件为受控输入。环境复核覆盖锁文件、清单等，无法保证捕获所有嵌套依赖变动。隔离 Chromium 另用两组三段工具证据，逐次核实后创建 Skill、记录一次使用、固定、解除、归档、恢复，版本从 1 到 3。未触发真实智能体自动执行修复。

## 独立的本机真实模型实验

仅向 127.0.0.1 的 Ollama 发送合成输入。使用本地 GGUF gpt-oss:20b（MXFP4），温度 0、seed 13、低推理档、上下文 3072。临时适配器调用本机 chat 接口。未更改用户网关，未调用远端付费模型。这组实验验证真实推理，前述 SDK 请求检查验证产品传输，两组没有串为同一次调用。

- **首答语言 9/10**。用 selectPersonalMemory 和 buildInitialPrompt 组装只读首轮，不附对话历史或工具。英文问队列、SQLite、植物能量、单测及计时器，个人偏好中文，4/5。中文问缓存、可再生能源、彩虹、版本控制及一天的小时数，个人偏好英文，5/5。答案须正常结束，中文至少五个汉字，英文无汉字且含英文单词。植物题达到 512 token 上限计失败。样本只覆盖语言，不能外推到其他偏好或模型。
- **语义学习**。使用 createMemoryLearning、实际 SQLite、3 个临时项目、每项目 4 条不同会话原文，信号初筛跳过“这次请用英文回答”，11 次调用。10 条有效证据的偏好键均正确，1 条 “I prefer short replies by default.” 达到 160 token 上限未入库。实际显示的候选键为结论优先、中文、英文、先调研，4/4 方向符合原文，尚未代替用户决定。两次隐含纠正归并为一项，下一次明确表达未新增第二条。另有先规划、图示、少重复和详细回答停留在单条隐含证据。模型把部分明确意图判断得过于保守。试验性重写分类提示词引入“结论优先”误判和更多截断，已弃用该变体，保留原分类提示词和成本上限。
- **规则顾问**。以真实服务、每例一条合成 AGENTS.md 证据和上述模型验证。初验三例有两例符合预期，展示方式与组件注册被判独立。补充 render_ui 的实际含义，明确互补与冲突的边界。最终提示词对六组证据给出四个符合预期的关系。同步 Plane 的近义要求判为重复，讲解使用 render_ui 与开发时遵守注册规范判为互补，本地通过即关闭与必须合入主线判为冲突，英文交互图示与无障碍要求判为互补。中文偏好与提交前类型检查应为独立，类型检查与类型加格式检查应为重叠，这两组返回证据不足。样本含调试用例，不能用作泛化准确率。中间版本曾输出错误 JSON、占位文案及序列化输入。产品拒绝格式错误、已知占位语和带证据的 JSON 回显。最终两个证据不足的案例中，模型曾建议用类型检查替换语言偏好，已补服务回归确保全部关系均为证据不足时保留原文。选择和写入仍需人工核对。
- 组合验收的 160 项与 17 项 Web 之后只调整顾问，最终重跑对应服务 6/6 与 Web 3/3。没有把模型建议当成实际应用或用户接受。

## 仍未验证的范围

- 只读核对时，用户菜单版项目记忆登记与磁盘清单仍为 2.0.0，未向运行实例发探针。本次不替换安装、迁移真实数据库、签名或发版。部署需另行授权，按决策文档备份、比对主机与插件实际加载版本并验证回退。
- 真实付费模型及跨供应商首答、真实工作流的模型自动执行与完整 SDK 到上游生成链路尚未验证。后续须明确模型、费用上限与可发送的数据范围。
- 重复交代下降 40% 和建议接受率 60% 缺少授权的真实长期样本。应在可比任务中分别记录重复交代次数与任务数、接受数与展示数，分开统计拒绝、无回应和自行编辑，不能把自动化点击当作用户行为。隔离反例未发现凭据进入长期记忆、未经授权传播或绕过审批，仅覆盖所测路径。

## 回归差集与复查方法

全量测试针对 041908fa 的源码，基线为当时已经同步的 4aac06d1。运行 `node --import tsx scripts/run-backend-tests.mts` 得到 2753 通过、17 失败、6 跳过。运行 `npm run test:frontend` 得到 895 通过、9 失败、1 跳过。两者退出码均为 1。

在仓库扫描范围外用 git archive 生成干净主线快照，复用相同 Node、依赖和 Markdown 产物，按原测试入口只传下列失败文件。逐项比对文件路径、完整名称、首条错误，移除耗时、工作树及随机临时路径后差集为空。文档 Worker 在软链接依赖布局中复制到自身，换为扁平依赖对照后 1/1。主线增加 v40 后复验涉及 Store 或 createApp 的 project-rules、terminal-api 及 workbench-plugins-security，两边各 14 通过、3 失败，完整名称及原因仍一致。其余失败文件不受此次变更影响。未将 [12 月 31 日的旧基线](2026-12-31-project-memory-regression.md)直接视为豁免，未为过关改动这些测试。

定向复查使用以下入口。运行前准备对应主线锁文件依赖，构建实际插件和前端。浏览器只操作临时资料，个人偏好桌面用例在隔离 Electron 窗口执行。

```sh
node --import tsx --test tests/project-memory-evaluation.test.ts
node --import tsx --test tests/project-memory-context.test.ts tests/project-preference-memory.test.ts tests/personal-memory-*.test.ts tests/memory-*.test.ts tests/workbench-plugins-m4.test.ts tests/interop/binding.test.ts
npm run test:e2e -- tests/e2e/specs/plugins/project-memory/
npm run test:e2e:desktop -- tests/e2e/specs/desktop/personal-memory.e2e.ts
```

### 后端同名失败明细

- SSR 收到未定义的组件。`tests/api-studio-data-models.test.ts :: P5-02, P5-03 & P5-05: Client store schema lifecycle & SSR rendering of SchemaEditorView, Sidebar schemas mode & DocView $ref chips`
- SSR 收到未定义的组件。`tests/api-studio-p0.test.ts :: P6 Static Contracts & UI: i18n zh/en symmetry, ScopeDefaults secret rollback & SSR render`
- SSR 收到未定义的组件。`tests/api-studio-p1.test.ts :: P7 UI smoke render: MockExpectationsPanel & DatasetRunModal render cleanly with host UI kit`
- SSR 收到未定义的组件。`tests/api-studio-ssrf-and-security.test.ts :: DocView and TryItDrawer render OpenAPI docMeta (auth, grouped params, multi-status responses, schema, live response) cleanly via SSR`
- SSR 收到未定义的组件。`tests/api-studio-ssrf-and-security.test.ts :: Step 3.5: OpenAPI version/servers extraction, multi-server URL swap, redacted multi-lang code samples, request cookies, and SSR UI`
- 软链接依赖复制到自身，ERR_FS_CP_EINVAL。`tests/attachment-document-reader.test.ts :: compiled .js worker works from a package closure with no tsx or optional canvas`
- 缺少 ui-tooltip-ratchet.json。`tests/check-runner.test.ts :: shared SourceSnapshot caches AST parses and reports single-file syntax errors without swallowing other checks`
- quickOpenSrc 的 listbox 断言。`tests/code-explorer-ide-p0-3.test.ts :: P0-3 static contract: manifest, CSS tokens, zero native dialogs, and Monaco editorActionRequest wiring`
- 未发现 Oxlint 二进制。`tests/lsp-oxlint-workspace-scan.test.ts :: LspManager.scanOxlintWorkspace runs oxlint --format json, publishes bucket, and clears cleanly`
- 等待 Oxlint 诊断超时。`tests/lsp-oxlint.test.ts :: lsp.oxlint adapter launches real oxlint --lsp via LspManager and publishes diagnostics + quickfix actions`
- ClearableCodeInput 引用断言。`tests/multiline-search.test.ts :: WorkspaceSearchSurface uses textarea for search and replace inputs so multiline paste is preserved`
- Oxlint type-aware 子命令失败。`tests/oxlint-config.test.ts :: type-aware oxlint config catches floating promises and non-thenable awaits while exempting test files from no-floating-promises`
- 真实仓库规则动态注入断言。`tests/project-rules.test.ts :: real project E2E: atelier-handoff repository loads real unconditional rules on turn 1 and dynamically injects frontend/api/component-ui then desktop rules via real SDK`
- 等待终端帧超时。`tests/terminal-api.test.ts :: paired HTTP plus WebSocket starts one real shell and reconnects without replaying input`
- timeline.diffBinary 断言。`tests/timeline-panel.test.ts :: FileTreeSidebar mounts TimelinePanel alongside OutlinePanel`
- 消息线程 padding 断言。`tests/ui-theme.test.ts :: chat markdown code blocks and tables enforce single-frame tokens, layout, overlay clearance, and responsive rules`
- 等待 PTY 输出超时。`tests/workbench-plugins-security.test.ts :: createPluginHostTerminalAdapter spawns plugin PTY without leaking host secrets from process.env`

### 前端同名失败明细

- SSR 缺少 TooltipProvider。`frontend/src/components/code/__tests__/code-highlighter.test.ts :: CodeViewer renders highlighted formatted JSON with Tree/Pretty controls and JsonTreeView renders collapsible nodes`
- SSR 缺少 TooltipProvider。`frontend/src/components/code/__tests__/code-highlighter.test.ts :: CodeViewer hides JSON tree controls for scalar JSON and JsonTreeView caps huge arrays`
- SSR 缺少 TooltipProvider。`frontend/src/components/code/__tests__/schema-viewer.test.ts :: SchemaViewer renders structured field chips, falsy defaults/examples, duplicate enums, and root truncation`
- SSR 缺少 TooltipProvider。`frontend/src/features/inspector/__tests__/browser-approval.test.ts :: desktop browser keeps project opt-in behind settings and separate from human handoff`
- SSR 缺少 TooltipProvider。`frontend/src/features/inspector/__tests__/browser-approval.test.ts :: desktop browser shows one contextual authorization status without blocking human takeover`
- SSR 缺少 TooltipProvider。`frontend/src/features/inspector/__tests__/diff-view.test.ts :: BOM, CRLF and missing final newlines remain explicit and HTML is escaped`
- SSR 缺少 TooltipProvider。`frontend/src/features/tickets/__tests__/tickets-board.test.tsx :: TicketColumn renders quick-add button in backlog header and contextual empty hint`
- SSR 缺少 TooltipProvider。`frontend/src/features/tickets/__tests__/tickets-board.test.tsx :: TicketColumn renders collapsed vertical rail when done column is collapsed`
- SSR 缺少 TooltipProvider。`frontend/src/features/tickets/__tests__/tickets-board.test.tsx :: TicketCard marks dragging state, tabular timestamp, and compact stage segments`
