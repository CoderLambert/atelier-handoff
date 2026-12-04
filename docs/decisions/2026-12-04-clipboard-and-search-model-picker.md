# 桌面剪贴板回退与托管搜索模型选择器

## 问题与范围

三个关联问题：

1. Linux/Wayland 下消息复制报「复制失败」：渲染进程 `navigator.clipboard.writeText` 在 Electron 中可能因焦点/门户权限被拒，此前只能让用户手动选中文本框 Ctrl+C。
2. 「托管搜索模型」是自由文本输入，用户无法知道哪些模型支持，容易填错；且实测发现隐式 Anthropic 托管路径根本不应用 `webSearch.model` 覆盖（保存了 `doubao-seed-2.1-lite`，测试结果仍显示聊天模型 `ark-code-latest`）。
3. 需要明确 web_search / web_fetch 的服务与额度归属（随验收说明，无代码改动）。

## 结论与理由

### 桌面剪贴板 IPC（新增窄桥接）

- 共享契约 `shared/desktop-clipboard.ts`：单通道 `atelier-clipboard:write-text`，zod 校验 1MB 文本上限。
- `desktop/host/clipboard-ipc.mts` 经 `createTrustedIpcGuard` 绑定可信窗口，调用 Electron 主进程 `clipboard.writeText`——该 API 不依赖渲染进程焦点，Wayland 下稳定；preload 暴露 `window.atelierClipboard`，仅退出前注销，运行时窗口重建不丢处理器。
- 前端 `utils/clipboard.ts` 统一回退链：`navigator.clipboard` → 桌面 IPC → 抛错保留既有手动复制兜底 UI。浏览器环境无桥接时行为与旧实现完全一致（消息组件既有测试因此无需修改）。

### 托管模型选择器与覆盖修复

- 服务端 `runModelHostedSearch`：`webSearch.model` 现在对 `anthropic-messages` 目标同样生效（此前仅 Gemini/OpenAI 候选函数消费它），按覆盖模型重建 target 与画像；缓存 key 已包含该字段，无缓存串味。
- UI 把自由文本输入替换为 Select：选项由纯函数 `buildHostedSearchModelOptions` 从模型目录（带 `providerId`）与静态 Provider 模型列表合并去重，只包含 `listHostedSearchProviders` 确认可托管搜索的提供商；「自动」为首项；已保存但目录中消失的模型保留为附加项，避免静默丢失配置。
- 模型能力事实仍只在服务端判定，前端只做映射；schema 字段保持可选字符串，历史配置零迁移。

## 验证和回退

- 新增/扩展单测：模型选项合并去重与不兼容提供商排除（3/3）；服务端隐式 Anthropic 路径覆盖生效与无覆盖回退（gateway-search 23/23）；消息组件浏览器测试保持通过（无桥接时回退链等价旧行为）。
- `check:desktop`、frontend tsc、i18n/ui/headers/architecture/query 门禁、前后端构建全部通过；新 IPC 已确认进入 `dist/desktop` 产物。
- 真实端点验收：保存 `doubao-seed-2.1-lite` 后，`searchGateway` 诊断 `model=doubao-seed-2.1-lite`，3.2 秒返回 10 条来源（修复前同配置静默使用 ark-code-latest 且需 8.8~66.7 秒）。
- 回退：移除 IPC 注册与 preload 暴露即恢复仅 navigator.clipboard；模型选择器回退为文本输入；无数据结构变更。

## 关联

- [2026-12-04-streaming-hosted-search.md](./2026-12-04-streaming-hosted-search.md)：流式提前返回与托管搜索延迟基线。
- [2026-12-03-explicit-hosted-search-provider.md](./2026-12-03-explicit-hosted-search-provider.md)：托管提供商显式选择。
