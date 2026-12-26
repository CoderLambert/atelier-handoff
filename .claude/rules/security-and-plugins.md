---
paths:
  - 'examples/plugins/**/*'
  - 'server/infra/**/*'
  - 'server/runtime/plugin-host/**/*'
  - 'shared/plugins/**/*'
  - 'shared/security/**/*'
---

# 安全基础设施与插件 Worker 硬性规范

以下底座与禁令由 `npm run check:architecture` / `npm run check:plugins` 强制校验。编写出站请求、归档解包、凭据/日志脱敏、插件 Worker 或服务端定时器前，**先复用现成底座，禁止重复造轮子**。

## 一、必须复用的共享安全底座

| 场景                             | 唯一权威底座                                                                                                                     | 禁止做法                                                                                                                                                |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 插件 Worker 出站 HTTP / Webhook  | `@atelier/plugin-sdk/worker-http`（`pinnedFetch`、`createSafeTransport`、`safeWebhookPost`、`buildSafeLookup`）                  | **禁止**在 `examples/plugins/*/src/worker/**` 裸调全局 `fetch(`（`check:architecture` 拦截）；禁止跳过 3xx 逐跳校验或跨源透传 `Authorization`/`Cookie`  |
| 插件 Worker 宿主 IPC 通信        | `@atelier/plugin-sdk/worker` 的 `createWorkerHostBridge`（内置有界超时、`unref()` 定时器与默认 `process.on('disconnect')` 清理） | 禁止手写 `pendingCalls` Map；需正确在 `process.on('message')` 分发 `msg.kind === 'host-result'`                                                         |
| URL / SSRF / 云元数据 / 回环校验 | `shared/security/url-guard.ts`（插件侧经 `@atelier/plugin-sdk/worker` 导入 `validateRequestUrlSafety`、`isBlockedIpAddress`）    | 禁止手写 IP/元数据正则或局部私有网段判断；`shared/` 严禁引入任何 `node:*` 模块                                                                          |
| 归档解析与不可信路径落盘         | `server/infra/archives/archive-tar.ts`（`tar-stream` + `open(..., O_NOFOLLOW)`）；敏感写盘用 `atomicWriteNoFollow`               | **禁止**在 `server/infra/archives/**` 裸调 `createWriteStream(`（`check:architecture` 拦截）；禁止跳过符号链接/硬链接、Zip-Slip 与解压字节/条目预算校验 |
| 服务端定时器与多资源生命周期     | `server/infra/lifecycle/resource-scope.ts` 的 `ResourceScope`（默认 `unref()`、逆序幂等释放、异常隔离）                          | 禁止在长驻服务/路由中散落未 `unref()` 或未清理的 `setInterval`/`setTimeout`                                                                             |

## 二、脱敏、凭据与插件构建收尾

- **凭据隔离与全路径脱敏**：插件敏感配置统一存宿主凭据库（AES-256-GCM + `pluginId` AAD）；所有对外返回的错误消息（含非 2xx 响应体片段）、审计日志（如 `tools.getPolicy` / `tools.listAudit`）、Webhook 签名 URL 与导出代码均须先脱敏再返回。
- **Fail-Closed 能力与输入校验**：插件权限裁决统一走 `shared/plugins/capabilities.ts`（未知能力默认拒绝）；文件路径须做相对路径与目录逃逸校验，正则/glob 输入须防 ReDoS。
- **插件源码与产物同步**：修改 `examples/plugins/*/src/{client,worker}/` 后必须执行 `npm run build:plugins` 同步构建产物，并通过 `npm run check:plugins` 一致性校验。
