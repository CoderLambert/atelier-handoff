# Atelier 本机自托管 E2E Runner 指南

本文档说明如何把云端开发分支的 L2（组件浏览器）与 L3（完整 Web / Desktop）Playwright E2E 回归卸载到你自己的多核本机执行，并保持 **公开仓库（Public Repo）安全防线**。

---

## 1. 安全边界（公开仓库必读）

`.github/workflows/local-e2e.yml` 已内置多层防线，防止陌生 Fork PR 在你的本机执行任意代码：

1. **绝不使用 `pull_request_target`**：仅监听 `pull_request`（`labeled` / `synchronize` / `reopened`）与 `workflow_dispatch`。
2. **仅仓库所有者可触发**：强制校验 `github.actor == github.repository_owner`。
3. **仅同仓分支 + 双标签门控**：PR 触发要求头部分支属于本仓（`head.repo.full_name == github.repository`），且手动打上 `run-local-e2e`（受影响子集）或 `run-local-e2e-full`（全量 L2+L3）标签后才会下发到本机 Runner。
4. **最小权限与热缓存清理**：Job 仅授予 `contents: read`，每次运行前清理临时产物，但保留 `node_modules`（按 `package-lock.json` SHA-256 自动判断是否跳过 `npm ci`）和 `test-results/.component-vendor-cache/`。

---

## 2. 本机一次性注册 Runner

1. 在 GitHub 仓库页面打开：
   **Settings → Actions → Runners → New self-hosted runner**，按你的系统（Linux / macOS / Windows）下载并解压 Runner。
2. 配置 Runner 时添加自定义标签 `atelier-local`（例如）：
   ```bash
   ./config.sh \
     --url https://github.com/CoderLambert/atelier-handoff \
     --token <RUNNER_TOKEN> \
     --name atelier-local-runner \
     --labels atelier-local
   ```
3. 启动 Runner（或安装为后台服务开机自启）：
   ```bash
   # 前台测试启动
   ./run.sh

   # Linux/macOS 后台服务（可选）
   sudo ./svc.sh install
   sudo ./svc.sh start
   ```
4. 确认本机已安装 Node 24（与 `.node-version` 一致）及 Chromium / Chrome（Playwright 会自动检测系统 Chrome 或执行一次 `npx playwright install chromium`）。

---

## 3. 日常云端 ↔ 本机协作闭环

### 方式 A：PR 双标签 + 主干自动全量兜底（推荐）

1. **常规 PR（受影响子集，15–30 秒）**：打上 `run-local-e2e` 标签，本机 Runner 自动通过 `scripts/e2e/select-affected-tests.mts` 仅跑本次变更波及的 L2 / L3 子集（L2 默认 12 workers、L3 默认 4 workers）：
   ```bash
   gh pr edit <PR_NUMBER> --add-label run-local-e2e
   ```
2. **波次收尾 / 强制全量**：打上 `run-local-e2e-full` 标签强制跑全量 L2 + L3：
   ```bash
   gh pr edit <PR_NUMBER> --add-label run-local-e2e-full
   ```
3. **主干合入后兜底**：合入 `main` 时由 `push: branches: [main]` 自动触发——纯文档改动 1 秒跳过，含运行时代码则在后台自动跑一次全量 `all` 兜底，并把独立摘要（`e2e-summary-{l2,l3,desktop}.md`）与筛选决策表写入 GitHub Step Summary。
4. 后续对该 PR 的每次新 `push` 会自动取消旧的未完成任务（`cancel-in-progress: true`）并重跑最新提交。
5. 云端直接读取本机测试结果，无需手动复制粘贴：
   ```bash
   gh pr checks <PR_NUMBER>
   gh run view <RUN_ID> --log-failed
   ```

### 方式 B：按需手动指定套件与并发数

```bash
# 仅跑 L2 组件浏览器全量（10 workers）
gh workflow run local-e2e.yml --ref <branch> -f suite=component -f workers=10

# 仅跑 L4 Desktop（Electron）套件
gh workflow run local-e2e.yml --ref <branch> -f suite=desktop
```

### 本机测试报告归档

每次 Runner 运行结束（无论成功或失败），`scripts/e2e/archive-local-report.mts` 会自动将本次运行的 L2 / L3 / L4 报告合并并留存到本机目录（默认 `~/atelier-e2e-reports`，自动保留最近 **20** 次，不受仓库 `git clean` 影响）：

- **最新交互式 HTML 报告**：`~/atelier-e2e-reports/latest/html/index.html`（已合并本次运行的所有套件）
- **最新 Markdown 汇总**：`~/atelier-e2e-reports/latest/summary.md`（含筛选决策表 + 各层结果）
- **历史记录**：`~/atelier-e2e-reports/<时间戳>-<状态>-<套件>-run<ID>-<SHA>/`（失败时同时保留 `playwright-artifacts/` 截图与 Trace）
- **可选环境变量**：`ATELIER_E2E_LOCAL_REPORT_DIR`（自定义归档根目录）、`ATELIER_E2E_LOCAL_REPORT_KEEP`（保留次数，默认 20）。

---

## 4. 常见问题

- **本机休眠或离线怎么办？**
  不打 `run-local-e2e` 标签的 PR 完全不受影响；已打标签的任务会处于排队状态，本机上线后自动接手，或由下一次新提交覆盖。
- **如何彻底清缓存重装依赖？**
  删除 Runner 工作目录下的 `node_modules/.atelier-lock-sha256` 或 `test-results/.component-vendor-cache/` 即可在下次运行自动重建。
