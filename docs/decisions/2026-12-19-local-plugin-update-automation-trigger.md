# 本地脚本任务一键更新已安装插件的自动化窄口

日期：2026-12-19
状态：已确认（随本次脚本任务落地）

## 1. 问题与范围

用户希望在「自动化任务 → 脚本任务」中创建一个无需模型调用的按需任务，一键执行与设置页「更新全部本地插件」等价的操作。

现状（本次实现前）：

- 更新逻辑已存在于 `ExternalPluginInstallerService.updateAllLocal()`，HTTP 入口为 `POST /api/plugins/external/update-all-local`（`server/http/plugins/routes.ts`）。
- 桌面运行时由 `RuntimeSupervisor` 以私有 IPC 握手启动，`desktopPairing` 随机令牌由桌面主进程持有；`server/http/request-handler.ts` 对除远程触发窄口外的所有 `/api/*` 写入同时校验：
  1. `Host` 必须是 `127.0.0.1` / `localhost`；
  2. 非浏览器跨站 Origin；
  3. `x-atelier-token` CSRF；
  4. `x-atelier-desktop-pairing`（桌面模式）。
- 脚本任务由 `runScheduledScript` 以 `bash -lc` 在独立子进程中执行，只继承运行时环境变量，无法获得仅存在于内存的配对令牌。实测桌面运行时直接 `curl` 返回 `403 DESKTOP_PAIRING_REQUIRED`。
- `ATELIER_PORT` 在首次桌面启动时为 `0`（实际端口由 IPC `atelier-host:ready` 回传），脚本也无法可靠推断实际 origin。

因此，在不引入通用本机管理 API、不让脚本持有桌面配对/CSRF 全量令牌的前提下，需要为「更新全部本地插件」建立一个最小权限的本机自动化入口。

## 2. 查阅来源

1. **本仓现有实现**：`server/http/request-handler.ts`、`server/http/schedules/trigger-routes.ts`、`server/http/plugins/routes.ts`、`server/modules/plugins/external/installer-service.ts`、`server/modules/schedules/script-runner.ts`、`desktop/host/lifecycle/runtime.mts`、`server/main.ts`。
2. **已有决策**：[自动化任务统一触发与远程遥控](2026-11-27-schedule-triggers.md) 已为「本机脚本 / Webhook」建立了受单任务 Bearer Token 保护、绕过配对与 CSRF 的窄口模式；本次沿用同一思路，把「一个窄口 = 一个动作」扩展到插件更新。
3. **Node.js 官方文档**：[`crypto.timingSafeEqual`](https://nodejs.org/api/crypto.html#cryptotimingsafeequaltimingsafelengths)（常数时间比较要求等长 Buffer），与现有触发令牌校验保持一致。

未运行或未采用的外部方案：未引入 OS 级 systemd/cron 守护进程（与[定时任务架构决策](2026-11-27-scheduled-tasks.md)的非目标一致）。

## 3. 候选对比

| 方案 | 做法 | 优点 | 风险 / 结论 |
| :--- | :--- | :--- | :--- |
| A（采用）**运行时自动化令牌 + 单路径窄口** | 运行时启动后生成 32 字节随机令牌，通过环境变量 `ATELIER_AUTOMATION_ORIGIN` / `ATELIER_AUTOMATION_TOKEN` 传给脚本任务；`request-handler` 仅对 `POST /api/plugins/external/update-all-local` 且令牌匹配的请求放行配对与 CSRF | 令牌只存在于运行时内存与宿主环境；权限仅覆盖「更新本地插件」；无需落盘密钥；桌面与开发模式一致 | 继承宿主环境的子进程（脚本、终端、Agent Bash）均可看到令牌。它们本来就具备当前用户的完整本机权限，且该令牌无法执行其他 API，属可接受的最小授权 |
| B 把配对令牌 / CSRF 写入文件或环境 | 脚本携带桌面配对与 CSRF 调用完整 API | 实现更少 | 把渲染器级全量令牌扩散给所有脚本，违背配对令牌的边界；不采用 |
| C 脚本直接写 SQLite 与插件目录 | 绕过运行时复制文件、改记录 | 无 HTTP | 违反「SQLite 单一写者」与插件生命周期约束，无法可靠停止旧 Worker / 推送 SSE；不采用 |
| D 仅支持非桌面 dev server | 固定 4317 + `/api/bootstrap` CSRF | 零改动 | 桌面模式占用户主路径且必然失败；不采用 |

## 4. 结论与实现边界

1. `createApp` 接受可选的 `automationToken`；`server/main.ts` 每次启动生成新令牌，监听成功后注入：
   - `ATELIER_AUTOMATION_ORIGIN=http://127.0.0.1:<实际端口>`
   - `ATELIER_AUTOMATION_TOKEN=<64 位十六进制>`
2. `request-handler` 新增判定 `isAutomationPluginUpdate`：
   - 仅匹配 `POST /api/plugins/external/update-all-local`；
   - 仅接受 `127.0.0.1` / `localhost` Host；
   - 拒绝带浏览器 `Origin` 或 `sec-fetch-site: cross-site` 的请求；
   - 使用 `timingSafeEqual` 比较 `x-atelier-automation-token`；
   - 命中后跳过 CSRF 与桌面配对，其余路由校验不变。
3. 脚本任务侧由 `scripts/plugins/update-installed.mts` 读取环境变量、调用该路径、用共享 Zod Schema 校验响应并输出摘要；有失败项时以非 0 退出，供定时任务的失败/告警策略使用。
4. 任务采用 `timing.kind = "manual"`（仅按需触发），默认 `on_error` 通知策略，避免无人值守自动改动插件。

## 5. 验证与回退

验证：

- 单测覆盖：无令牌 403、错误令牌 403、带浏览器 Origin 403、正确令牌且无配对/CSRF 时返回更新结果。
- 静态门禁：`tsc --noEmit`、`check:architecture`、`check:types` 相关项、`check:headers`、Prettier。
- 真实运行：在桌面运行时触发的脚本任务中执行一次更新，核对运行记录摘要与插件版本目录是否变化。

回退：

- 删除 `automationToken` 参数与 `request-handler` 窄口分支、`main.ts` 的环境注入，以及 `scripts/plugins/update-installed.mts`，即可恢复原有全量配对/CSRF 校验；已存在的脚本任务会因缺少环境变量而明确报错退出，不影响其他功能。
- 令牌不落盘，运行时重启即轮换，无需撤销流程。
