# ATELIER-169 整波通过 GitHub PR 合入 main

现有 wave-ops 允许部分验收任务合到父分支并记录本地检查点。用户的 Wave 1 父分支是 eng/tests-layout/epic/main，要求一次确认后用一个 PR 更新 GitHub main。

复用 GitHub CLI 的登录态与既有服务端 runner。查阅 gh 2.106.0 的 api、pr merge 帮助和 [cli/cli v2.106.0 merge.go](https://github.com/cli/cli/blob/v2.106.0/pkg/cmd/pr/merge/merge.go) 的 match-head-commit、队列及错误分支。实测 gh api 能读取 Wave 1 分支。按 [GitHub merges](https://docs.github.com/en/rest/branches/branches#merge-a-branch) 在新集成分支按验收 SHA 合并，按 [pull requests](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request) 绑定 SHA 请求合入。逐任务 PR 可能部分落地主线，复用本地父分支会夹带未验收变更。

预审结论：仅显式整波请求，项目重操作锁与取消信号复用，不引入常驻任务、凭据、新表或本地检出。限制 github.com origin，检查基线、验收快照、远端分支和合并父链。时间线保存集成分支和提交供重试，分支被替换则停止。保护规则阻塞时保留 PR，重试同步状态。中断期间新建的远端集成分支可能保留，禁止强推和自动删除。测试覆盖漂移、冲突与重试，异常时可移除入口，已合入的 PR 按 GitHub revert 流程处理。
