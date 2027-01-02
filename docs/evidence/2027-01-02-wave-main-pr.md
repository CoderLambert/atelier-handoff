# ATELIER-169 波次合入 main 验证

- 分支 git/wave/feat/merge-main，基于 3f4faf6a。npm run check 12/12，node --import tsx --test tests/branch-orchestration*.test.ts 91/91。追加快进父链检查后重跑 M3 11/11 和工程检查 12/12。
- 真实临时 Git 和 SQLite，GitHub CLI 写操作使用替身。覆盖未验收、部分请求、提交漂移、冲突、异常快进、保护规则阻塞、复用 PR、成功回读、本地主分支不变及状态事务失败回滚。
- Chromium 加载真实 WaveFooterActions，取 tests-layout-waves-parallel.json 第一波的 ID 和分支，模拟验收状态与 mutation。3/4 禁用，4/4 确认后仅提交 waveId 与 target=github-main。
- GitHub 只读查询确认当时 main 为 3f4faf6a，包含父基线 34eaab3a。git ls-remote 查到 plugins、editor-lsp、desktop-channels，未查到 w1-git-branch。未执行真实建 PR、合入或安装版验收。
- 复核修正了验收基线漂移和回写原子性。中途冲突可能保留未建 PR 的集成分支。等待审批需重试同步，重启丢失验收快照后需再次验收。
