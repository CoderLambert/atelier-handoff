# ATELIER-165 引擎探测证据

## Chromium 组件回环

命令为 `npm run test:browser -- --workers=1 engine-probe.browser.test.ts`。工作负载使用挂载后的真实组件和延迟固定的 HTTP 替身。ACP 450 ms，其他外部引擎 85 ms，Claude 0 ms。`currentMs` 是已有过期缓存打开设置到模型控件进入 DOM 的时间。`newMs` 为首次进入新会话设置。`probeGroups` 中每组对应一次探测 HTTP 请求。改动前用同一测试的记录模式取得基线，后续版本移除了记录模式开关。

改动前输出

```json
{
  "currentMs": 481,
  "newMs": 462,
  "probeGroups": [
    ["codex", "acp", "opencode", "pi"],
    ["codex", "acp", "opencode", "pi"],
    ["codex", "acp", "opencode", "pi"]
  ]
}
```

改动后输出

```json
{"currentMs":27,"newMs":99,"probeGroups":[["opencode"],["opencode"],["opencode"],["pi"]]}
{"currentMs":28,"newMs":97,"probeGroups":[["opencode"],["opencode"],["opencode"],["pi"]]}
{"currentMs":31,"newMs":98,"probeGroups":[["opencode"],["opencode"],["opencode"],["pi"]]}
{"currentMs":27,"newMs":98,"probeGroups":[["opencode"],["opencode"],["opencode"],["pi"]]}
{"codexCurrentMs":33,"probes":["codex","codex"]}
{"codexCurrentMs":32,"probes":["codex","codex"]}
{"codexCurrentMs":34,"probes":["codex","codex"]}
{"currentMs":38,"newMs":103,"probeGroups":[["opencode"],["opencode"],["opencode"],["pi"]]}
{"codexCurrentMs":36,"probes":["codex","codex"]}
```

一次共享负载复核与两组 TypeScript 检查及其他测试并行。此时 OpenCode 当前设置 78 ms，冷新会话设置 107 ms，Codex 当前设置 33 ms。两条浏览器用例均通过。

## 真实 CLI 探测

在 Node 26.13.1 下创建临时 HOME、项目和 Codex 配置目录。将 `scripts/linux/interop/fixtures.mts` 的 `localResponses().config` 写入临时 `config.toml`。调用 `createInteropRuntime(true).inspect(project, signal, false, true)` 五次，运行时使用 `/usr/bin/codex`。回环地址只用于测试配置，未发起模型调用。记录每次探测起止的 `performance.now()` 差值。

```json
{
  "results": [
    { "elapsedMs": 78, "available": true, "models": 12 },
    { "elapsedMs": 52, "available": true, "models": 12 },
    { "elapsedMs": 50, "available": true, "models": 12 },
    { "elapsedMs": 51, "available": true, "models": 12 },
    { "elapsedMs": 53, "available": true, "models": 12 }
  ],
  "modelCalls": 0
}
```

## 配对 HTTP 与进程替身

使用 `node --import tsx --test tests/interop/engine-probe.test.ts`。Pi 子进程替身延迟 350 ms，服务端和 HTTP 客户端均实际启动。三次通过样本的原始诊断如下。

```text
Concurrent scoped HTTP probe completed in 384 ms with one 350 ms Pi process double
Concurrent scoped HTTP probe completed in 356 ms with one 350 ms Pi process double
Concurrent scoped HTTP probe completed in 373 ms with one 350 ms Pi process double
```
