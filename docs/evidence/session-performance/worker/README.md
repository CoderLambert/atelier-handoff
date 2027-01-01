# ATELIER-141 工作台 CPU 与 Worker 取证

本轮保留现有执行边界。三个 Markdown 样本的输入 P95 为 13.8–14.9 ms，滚动 P95 为 16.7–16.8 ms。约 10.1 秒的正文回放内未观察到 ≥50 ms 的主线程长任务。首开到回放前有 51–97 ms 的长任务。可定位的一次首开长任务涉及虚拟列表测量、布局、React 提交及 Markdown 解析，现有证据不足以把会话正文高亮迁入 Worker。

## 复测

在 Linux x64 i7-12700K、Electron 45.4.1、Chromium 156.0.8078.100 上使用生产构建，Ozone headless，1366×768。测量时的前端资源包含 `session-transcript-CLPmqqj5.js`。Electron 主入口 SHA-256 为 `50558cc1bab052c9bc95cbb6219afb6e3067d50d1bcf1b3db37874ccfda30544`。

```sh
npm run build:markdown
npm run build:desktop
npm run build
node --import tsx tests/e2e/seeding/session-performance/profile.ts --mode code --out /tmp/atelier-profile-code
node --import tsx tests/e2e/seeding/session-performance/profile.ts --mode plain --out /tmp/atelier-profile-plain
gzip -dc /tmp/atelier-profile-code/renderer.cpuprofile.gz > /tmp/atelier-profile-code/renderer.cpuprofile
```

在 Chromium DevTools 的 Performance 面板加载解压后的 `.cpuprofile` 查看火焰图。采样间隔设置为 1 ms。CPU 栈、Chromium timeline 和 Long Tasks API 通过同一个 renderer mark 对齐。首开记录含 Playwright 点击到尾部可见的时间，输入记录真实按键至编辑器 DOM 更新后的首个 rAF，滚动为 CDP 鼠标手势期间连续 rAF 的间隔。它们是工作台代理指标，未测量实体显示器的呈现时点。 [DevTools Profiler](https://chromedevtools.github.io/devtools-protocol/tot/Profiler/) · [DevTools Tracing](https://chromedevtools.github.io/devtools-protocol/tot/Tracing/)

夹具复用 `electron-open` 的隔离驱动与播种方法，从 v40 SQLite 启动，由实际运行时升级并经 HTTP 读取 5,000 轮、50,000 工具条目历史的有界首屏。首屏确认未被预取，完整 SQLite 历史真实存在。随后以 85 ms 目标节拍回放 120 次追加，走工作台已有的通知监听、增量查询校验、窗口适配与渲染。通知由探针在 renderer 中触发，changes 页使用 Playwright 受控响应。Markdown 尾部实显 20 个 TypeScript 代码块和 1,200 个高亮 span。纯文对照替换新追加内容的代码围栏，仍会渲染共用历史里的代码块。每轮断言网关无写请求，输入只编辑草稿。测量范围为单活动窗口、直接键入和模拟增量。真实模型、SSE 物理传输、输入法及安装态的表现仍待实测。

## 真实窗口结果

| 样本 | 冷开 ms | 输入 P95 / 最大 ms | 滚动 P95 / 最大 ms | 回放内长任务 | 渲染器工作集结束 / GC 后 MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Markdown 首次](markdown-first.json) | 192.8 | 14.1 / 17.6 | 16.7 / 16.8 | 0 | 426.8 / 263.3 |
| [纯文](plain.json) | 181.5 | 15.0 / 17.7 | 16.8 / 16.8 | 0 | 415.8 / 256.7 |
| [Markdown 重复](markdown-repeat.json) | 198.2 | 14.9 / 16.8 | 16.8 / 16.8 | 0 | 428.3 / 263.1 |
| [Markdown 归因复测](markdown.json) | 185.9 | 13.8 / 14.6 | 16.7 / 16.8 | 0 | 430.5 / 263.1 |

每轮输入 100 次，滚动 146–149 帧。归因复测 CPU 火焰图见 [Markdown](markdown.cpuprofile.gz)，对照见 [纯文](plain.cpuprofile.gz)。Markdown 归因复测的 68 ms 首开任务横跨 `ThreadControllerImpl::RunTask`、`TimerFire` 与 `FunctionCall`，其中可见 6.7 ms 布局。CPU 栈所见采样自耗时包括 TanStack Virtual 8.5 ms、Radix 3.5 ms、DOM appendChild 2.1 ms 和 micromark 2.1 ms。首屏可见之后、回放开始之前另测得 97 ms 长任务，本次阶段切片没有关联该任务的调用栈。回放期间 React renderer 叶帧约 413 ms，包含 micromark、mdast 与 unified 路径的 `lib-H4wvBLTp.js` 约 132 ms。采样自耗时不能相加为交互的端到端耗时。

沿 CPU 树查 `@streamdown/code` 的 `highlight`（`dist-Dg4q07gR.js`）及 Shiki 的 `codeToTokens`（`dist-CWu4Hcd4.js`）祖先帧，估计整个 Markdown 归因复测剖面约 104 ms，纯文剖面约 88 ms。该估计跨历史首开和回放，采样误差与共用历史都包含在内。现有高亮器在已确定的行边界复用语法状态和 token 前缀。同步 token 化能移出的计算量有限，而 DOM 创建、布局、React 提交依然需要 renderer 主线程。输入和滚动对照没有呈现可复现的高亮延迟，当前无需新增生产 Worker。

归因复测 renderer JS 使用堆为首开 48.0 MiB、回放末尾 92.4 MiB、诊断 GC 后 41.7 MiB。相同时点的进程工作集分别为 299.9、430.5 和 263.1 MiB。进程生命周期峰值工作集 436.9 MiB，包含 Profiler 和工作台开销。纯文回放末尾 JS 堆 112.3 MiB，GC 后 40.4 MiB。回放结束点的 GC 相位不同，工作集也包含 renderer 原生分配，因此不把工作集差值归因给高亮。工作集由 Electron 以 KiB 报告。 [Electron app.getAppMetrics](https://www.electronjs.org/docs/latest/api/app#appgetappmetrics)

真实首屏解码正文 43,714 B，Resource Timing 传输 44,014 B，浏览器侧开始到首字节 4.2 ms，下载阶段 0.4 ms。Markdown 增量回放 120 个响应、242 条提交变更，共 111,640 B JSON 正文。纯文因调度合并一次请求，119 个响应、242 条提交变更，共 111,403 B JSON 正文。后两组为夹具 HTTP 形状和体积。

## Worker 传输

在同一个隔离窗口、主测量完成后启动同源探针 Worker，发送文本，回传模拟着色 token 对象。每个体积丢弃第一次往返，再测 30 次。归因复测结果如下。字节为 JSON 表示体积，调度与 clone 列扣除探针在线程内构造模拟 token 的计时。这一列仍包含 Worker 与 renderer 的调度，无法单独测出 clone。

| 输入 B | 返回 B | 往返 P95 ms | 调度与 clone P95 ms |
| ---: | ---: | ---: | ---: |
| 512 | 6,119 | 0.1 | 0.1 |
| 4,923 | 62,379 | 0.6 | 0.6 |
| 14,723 | 189,179 | 2.6 | 2.5 |

300 行另外三轮的调度与 clone P95 为 1.6–2.5 ms。探针不执行语法高亮，测量不预测冷启动、并行内存驻留、取消和回包后的 DOM 成本。它记录了对象型结果的实际往返开销，不能据此推定迁移的净收益。

## 已有执行边界

| 区域 | 已使用的执行方式 |
| --- | --- |
| Monaco | TypeScript、CSS 与默认编辑器任务走原生 Web Worker；Markdown 会话与编辑器语法服务是独立入口。见 [monaco-setup.ts](../../../../frontend/src/components/code/monaco-setup.ts)。 |
| 表格预览 | Workspace 使用 Web Worker 解析表格并转移输入 ArrayBuffer，切换时释放线程。见 [spreadsheet.tsx](../../../../frontend/src/components/preview/spreadsheet.tsx)。 |
| PDF 预览 | PDF.js 加载发布布局的渲染 Worker。见 [pro-pdf-preview.tsx](../../../../frontend/src/components/preview/pro-pdf-preview.tsx)。 |
| 服务端文档解析 | Node worker_threads 有内存上限、取消及超时处理。见 [document-reader.ts](../../../../server/infra/attachments/document-reader.ts)。 |
| SDK 会话分叉 | Node worker_threads 隔离原生拷贝，校验回包并在退出时终止线程。见 [fork-sdk.ts](../../../../server/modules/sessions/fork-sdk.ts)。 |
| 外部插件 | Worker 宿名下是独立 Node 子进程，已接入作用域调用与 IPC 生命周期。见 [worker-host.ts](../../../../server/modules/plugins/external/worker-host.ts)。 |

本轮添加可复测的性能脚本和证据。出具首轮证据后，以实际记录到的 Long Tasks API 时间窗关联 CPU 栈，避免依赖 Chromium 内部任务名。后续在相同负载确证主线程 token 化造成长尾时，可沿同一探针复查净收益。
