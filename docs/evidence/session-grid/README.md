# 会话切换与分屏联调

2027-01-01。工作树 atelier-sp-acceptance，基线 origin/main 57046766，接入 d5d5e099 的项目布局模型，保留当前存储键。承接 ATELIER-140、143，认领 79–83。未合并。Linux x64、Node 26、生产前端及 Electron 45 无头窗口，独立数据库、用户目录和替身网关，无模型写入。

## 使用与边界

打开项目会话，在顶栏选择「分屏布局」。六个预设和自由拆分均使用同一棵项目布局树。空栏可从当前项目选取会话。已打开的会话可移动到所选栏。侧栏定位已有标签，关闭标签不发停止请求。焦点栏使用完整输入、审批与工具回执，非焦点栏只读，保留正文、工具摘要和待审批提示。追踪和产物沿用焦点会话的宿主页面。首次默认展开 Git 只在桌面宽度达到 1680 时执行，较窄时保留会话导航并尊重用户选择。失效工作树须先重选才显示写入视图。

## 切换性能

- [十路突发、单栏](stream.json)。1366 × 768，目标一万条消息、五万条工具调用；实际历史首屏，合成 SSE 和增量响应，输入与滚动阶段并行编译和刷新 Git。双帧稳定切回 P95 86.8 ms，P99 125.2 ms，切空 49.1 ms。输入 P95 14.3 ms，滚动帧间隔 P95 16.7 ms。虚拟列表首挂载按估算尾部初始化，避免先挂载头部。主机峰值 15.3%，与[之前的高压结果](../session-performance/acceptance/README.md)负载不同，不能推断饱和性能。初版默认 Git 隐藏会话列表导致 90 秒等待失败，采用现有窄屏阈值后复测通过。
- [六栏切焦](focus.json)。1920 × 1080，小档每会话 6 消息、30 次工具调用，首尾两栏交替切焦 100 次。计时至正文归属、草稿、输入可编辑和双帧确认。全量挂载只读交互树时 P95 423.3 ms。改用虚拟行的只读正文和工具摘要后 P95 159.7 ms，最大 272 ms。独立 10 次切换 CDP 诊断中，样式计算累计 2.58 秒降至 0.75 秒，DOM 约 8725 降至 2485。单纯限制 CSS 布局或关闭 Git 的诊断仍超标，未采用。原始调试探针已移除。
- [真实十档](large.json)各 1 万条消息、5 万工具记录，6 栏同屏切换 100 次，P50 118.8 ms、P95 146.6 ms、P99 162.9 ms、最大 260.3 ms。启动含迁移 22.12 秒。数据由 v40 独立播种，运行时迁移至 v41，检查每栏尾文与视口相交、全窗口一个输入框、草稿不串台、刷新恢复、返回单栏。两次大档测试在窗口出现前超过 25 秒，另一次单独复跑通过。为单独观察迁移，只有大档脚本把首窗等待上限扩至 90 秒，保留冷开、切换与其他测试原有阈值。此项不表示冷启动优化完成。
- Chromium 组件测试 10 项通过，含三尺寸、双主题和六种布局的 36 种组合，拖放、取消、键盘、合并、撤销、最大化、临时收起、Git 目标失效与尾部初始挂载。全仓门禁 12 项与定向前端测试 128 项通过。独立复核发现空栏焦点、最后一个标签关闭后撤销、失效引用清理问题，宿主已调整空栏草稿与权威列表刷新逻辑。

## 复现

```sh
npm run build:desktop
npm run build
node --import tsx tests/e2e/seeding/session-performance/grid-navigation.ts --switches
node --import tsx tests/e2e/seeding/session-performance/grid-navigation.ts --large --switches
node --import tsx tests/e2e/seeding/session-performance/electron-open.ts --profile large --stream --stress --switches 100 > /tmp/grid-stream.json
node --import tsx tests/e2e/seeding/session-performance/stream-budget.ts /tmp/grid-stream.json
npm run test:browser -- session-grid.browser.test.ts virtual-thread.browser.test.ts use-grid-git.browser.test.ts sync-toolbar.browser.test.ts --workers=1
```

## 未验收范围与回退

当前多栏验证使用已写入的历史，和单栏十路回放分别测量。仍需同轮 10 路运行、6 路可见 60 分钟、审批时延、断线与重启、跨项目深链、普通笔记本和满载开发机复测。未验证真实 SDK、付费模型或安装版。界面可选单栏并手动收起 Git，恢复单焦点使用。代码回退时撤销分栏宿主接线及尾部初始偏移，保留项目键，禁止降级覆盖用户数据库。
