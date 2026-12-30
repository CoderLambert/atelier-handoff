# 本机 Self-Hosted Runner 协作 E2E 指南

本指南用于将 **云端开发 / 轻验证** 与 **本机多核全量 E2E 回归** 通过 GitHub Actions 官方 `actions/runner` 打通，无需暴露本机端口，也无需手动复制粘贴测试结果。

对应工作流：`.github/workflows/local-e2e.yml`

---

## 1. 安全边界（公开仓库必读）

`CoderLambert/atelier-handoff` 为公开仓库，工作流已内置 4 层纵深防护，防止任何外部贡献者或 Fork PR 在你的本机执行代码：

1. **禁止 `pull_request_target`**：仅监听 `pull_request`（`labeled` / `synchronize` / `reopened`）与 `workflow_dispatch`。
2. **Owner + 同仓库硬门禁**：仅当 `github.actor == github.repository_owner` 且 PR 头部分支属于本仓库（`head.repo.full_name == github.repository`）并带有 `run-local-e2e` 标签时才会调度到本机。
3. **最小权限与无凭据残留**：顶层 `permissions: {}`，Job 仅保留 `contents: read`；`actions/checkout` 强制 `persist-credentials: false`，且所有官方 Action 均锁定完整 Commit SHA。
4. **独立目录与自动清理**：Runner 仅在自身 `_work/` 目录运行，不触碰日常开发目录；每次运行前清理临时产物但保留 `node_modules` 与 `test-results/.component-vendor-cache/` 热缓存。

> **本机安全建议**：请在独立的非敏感目录安装 Runner（如 `~/actions-runner-atelier`），不要在 Runner 进程的环境变量里注入云账号密钥或生产凭据；并在仓库 Settings → Actions → General 中保持「Fork PR 需审批」策略开启。

---

## 2. 本机一次性安装与注册（约 3 分钟）

1. 在 GitHub 打开仓库页：**Settings → Actions → Runners → New self-hosted runner**，选择你的操作系统（macOS / Linux / Windows）。
2. 按页面提示下载并解压到独立目录（例如 `~/actions-runner-atelier`），在执行 `./config.sh`（Windows 为 `.\config.cmd`）时**务必附加自定义标签 `atelier-local`**：

```bash
# macOS / Linux 示例（TOKEN 替换为 GitHub 页面生成的一次性注册 Token）
mkdir -p ~/actions-runner-atelier && cd ~/actions-runner-atelier
# 按 GitHub 页面命令下载并解压后执行：
./config.sh \
  --url https://github.com/CoderLambert/atelier-handoff \
  --token <REGISTRATION_TOKEN> \
  --name atelier-local-runner \
  --labels atelier-local \
  --unattended
```

3. 注册为后台常驻服务（开机自启，无需开终端窗口）：

```bash
# macOS / Linux
./svc.sh install
./svc.sh start

# Windows（管理员 PowerShell）
# ./config.cmd 时可选择 --runasservice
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
3. 后续对该 PR 的每次新 `push` 会自动取消旧的未完成任务（`cancel-in-progress: true`）并重跑最新提交。
4. 云端直接读取本机测试结果，无需手动复制粘贴：
   ```bash
   gh pr checks <PR_NUMBER>
   gh run view <RUN_ID> --log-failed
   ```

### 方式 B：按需手动指定套件与并发数

```bash
# 仅跑 L2 组件浏览器全量（10 workers）
gh workflow run local-e2e.yml --ref <branch> -f suite=component -f workers=10

# 仅跑 L3 Desktop（Electron）套件
gh workflow run local-e2e.yml --ref <branch> -f suite=desktop
```

---

## 4. 常见问题

- **本机休眠或离线怎么办？**
  不打 `run-local-e2e` 标签的 PR 完全不受影响；已打标签的任务会处于排队状态，本机上线后自动接手，或由下一次新提交覆盖。
- **如何彻底清缓存重装依赖？**
  删除 Runner 工作目录下的 `node_modules/.atelier-lock-sha256` 或 `test-results/.component-vendor-cache/` 即可在下次运行自动重建。
