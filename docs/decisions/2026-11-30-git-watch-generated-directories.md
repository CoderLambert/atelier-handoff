# Git 事件流的新生成目录监听回收

## 问题与证据

桌面 Git SSE 使用 Chokidar 4.0.3，未发现调用外部 inotifywait 的路径。清理的四个外部递归监听器原始来源未知，不将其归属于 Atelier。当前桌面运行时约 2020 个 inotify 监听。

已复现的应用问题：连接创建时一次性计算忽略目录，之后新建 `generated/`（被 .gitignore 忽略）及 300 个子目录，Chokidar getWatched 条目从 2 增长到 303，连接存续期间不会释放。

## 查阅来源与候选

- Chokidar 官方 https://github.com/paulmillr/chokidar ：ignored 为同步回调，unwatch 释放指定路径，close 异步清理。
- 锁定源码 node_modules/chokidar/handler.js 的 setFsWatchListener：persistent:false 不经过该库的共享实例表；close 负责移除监听。
- 既有 server/http/git/changes.ts、前端 use-git-workspace-sync.ts：已有 Git ignore 查询、SSE 断连清理及 15 秒状态校准。
- 不采用同步逐目录 spawn Git（阻塞事件循环、子进程高频）；不自写 Git ignore 匹配器（嵌套规则和已跟踪例外易偏离）；不直接设置遍历深度（改变深层通知语义）。

## 选择与边界

复用 Git 本身的目录忽略查询，在新目录事件后合并检查忽略目录快照。发现新增忽略目录时沿已有 SSE 重连协议关闭当前连接，完整 close 两个 watcher；重连重新计算快照后跳过这些目录。避免 unwatch 与仍在途的递归扫描竞争，也不依赖 unwatch 是否递归释放的未验证假设。查询单飞、合并并发新增目录，生命周期随 SSE 取消，查询失败沿原错误重连策略处理。保持未忽略目录递归实时通知，不新增任意固定目录黑名单。

这是收敛后的资源回收优化，不保证新目录首次扫描零瞬时开销；大规模首次创建仍可能发生短暂扫描。多连接共享及更彻底的异步遍历属于另一个设计范围，本轮不同时引入共享协调器。

## 验证与回退

隔离真实 Git 仓库覆盖连接后生成忽略目录、忽略规则变化、普通深层文件仍有事件、断连后 watcher 关闭。相同 300 目录负载测 getWatched 条目收敛及事件通知。运行 check/test/build。若通知丢失或回收失败，回退本轮动态刷新，保留已知瞬态限制，不关闭测试断言。
