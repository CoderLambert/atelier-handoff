# SP01 SQLite 与 JSON 响应基线

从仓库根目录启动。Node 26.13.1、Linux x64、Intel Core i7-12700K，Node 报告可用并行度 20，SQLite schema v40。固定种子为 `0x41544c52`。每次运行只在系统临时目录创建新的 SQLite 库，退出时关闭连接并移除目录。

```sh
node --import tsx tests/e2e/seeding/session-performance/storage-baseline.ts \
  --profile tiny --concurrency 1 --rounds 2 --warmup 1

for profile in legacy large; do
  for concurrency in 1 2 6 10; do
    node --import tsx tests/e2e/seeding/session-performance/storage-baseline.ts \
      --profile "$profile" --concurrency "$concurrency" --rounds 5 --warmup 1 \
      > "docs/evidence/session-performance/baseline/storage/$profile-$concurrency.json" || exit
  done
done
```

- 同一生成器用于浏览器和 SQLite。每会话有独立记录及 ID。legacy 为 42 轮、84 条消息、3,570 条工具记录，约 15.75 MB 响应。large 为 5,000 轮、10,000 条消息、50,000 条工具记录，约 36.48 MB 响应。两档均含 Markdown 代码块、已批准命令、已完成子任务、标为截断的长回执和 PNG 附件元数据。
- 分批通过 Store 和项目仓储写入，关闭写连接后重开。每会话从生产快照入口核对运行、消息、工具、审批、子任务、附件和最近事件的记录数。每 25 条工具记录写入一条合成完成事件，快照对事件应用生产的最近 500 条上限。
- SQLite 读取耗时包含生产快照读取事务、SQLite 结果解码、运行时 Schema 验证及队列装配。JSON 耗时单独计 `JSON.stringify`。回环 HTTP 计时从客户端提交到完整接收响应，包含同进程排队、读取、编码和复制。回环适配器使用无工作区绑定的快照，省去完整应用路由、工作区恢复、SDK 和鉴权。HTTP 客户端逐块计数，每条响应字节数与服务端核对。
- 每轮同时发起指定路数，每路请求不同会话，上一轮全部完成后发起下一轮。单个 Node 线程执行同步读取和序列化，因此客户端延迟包含等待同批请求。首轮预热不计入统计。近秩分位数按请求计算，5 条样本的 P95 等于最大值。
- 数值 JSON 记录每个请求的计时、响应字节、读取后和编码后 RSS、堆占用及外部内存。轮末另记一次，从同批读数可核对阶段峰值。进程峰值 RSS 来自 Node 资源计数，涵盖加载、写库、核对、预热与测量全过程。机器上同时进行其它开发任务，样本用于同用例复测对照。
- 验证包括 `npm run check:tools`、定向 Oxfmt、Oxlint、两份脚本维护头，以及逐档实际写入、重开和快照回环读取。[小样本原始结果](tiny-1.json)

## 读取与响应实测

每项为 5 轮，响应单位 MB（十进制）。阶段 RSS 峰值取测量期各请求读完、编码后与各轮完成的实采最大值，详细数据保留在同一行链接的原始 JSON。

| 档位   | 同批会话 | 请求数 | 读取 P95 / ms | JSON P95 / ms | HTTP P95 / ms | 最大响应 / MB | 阶段 RSS 峰值 / MB | 原始样本                    |
| ------ | -------: | -----: | ------------: | ------------: | ------------: | ------------: | -----------------: | --------------------------- |
| legacy |        1 |      5 |         28.56 |         14.25 |         58.80 |         15.75 |              439.9 | [legacy-1](legacy-1.json)   |
| legacy |        2 |     10 |         31.42 |         18.61 |        146.54 |         15.75 |              635.1 | [legacy-2](legacy-2.json)   |
| legacy |        6 |     30 |         28.45 |         19.11 |        378.95 |         15.75 |              788.6 | [legacy-6](legacy-6.json)   |
| legacy |       10 |     50 |         25.00 |         15.38 |        526.23 |         15.75 |             1100.5 | [legacy-10](legacy-10.json) |
| large  |        1 |      5 |        160.95 |         23.95 |        217.73 |         36.48 |              606.1 | [large-1](large-1.json)     |
| large  |        2 |     10 |        154.52 |         25.49 |        426.38 |         36.48 |              814.8 | [large-2](large-2.json)     |
| large  |        6 |     30 |        350.98 |         55.63 |       2888.73 |         36.48 |             1454.4 | [large-6](large-6.json)     |
| large  |       10 |     50 |        155.01 |         31.58 |       2015.53 |         36.48 |             1620.7 | [large-10](large-10.json)   |

两组完整矩阵均已核对 1、2、6、10 个独立会话的记录数、每轮请求数及响应字节。large 的 6 路样本波动较大，结果不用于推断并发数增加后的稳定延迟变化。播种中途注入 SIGTERM，确认退出后数据库临时目录已移除。

## Electron 从空会话首次切入

```sh
for profile in tiny legacy large; do
  node --import tsx tests/e2e/seeding/session-performance/electron-open.ts \
    --profile "$profile" \
    > "docs/evidence/session-performance/baseline/storage/electron-$profile.json" || exit
done
```

每档单独启动隔离 Electron，使用真实 SQLite、生产前端及快照 HTTP 路径，视口为 1366 × 768。先进入空会话并核对目标历史未请求，再点击导航中的历史项。计时包含 Playwright 点击到目标详情 HTTP 200 后尾部标记 `SP01 transcript ready` 实际可见的间隔。应用进程内存来自点击前后的 Electron `app.getAppMetrics()`，保留原始工作集数值与进程类型。启动期间允许本地 mock 网关的只读探测，模型请求为 0。

Electron 45.4.1，Chromium 156.0.8078.100。每档各保留一次采样，Tab 工作集采用 Electron 原始数值。

| 档位   | 首开 / ms | 全页元素 | Tab 工作集（前 → 后） | 原始样本                                |
| ------ | --------: | -------: | --------------------: | --------------------------------------- |
| tiny   |    129.67 |     1053 |       217068 → 236040 | [electron-tiny](electron-tiny.json)     |
| legacy |    457.40 |     4417 |       214108 → 339620 | [electron-legacy](electron-legacy.json) |
| large  |  30332.68 |   437943 |      217828 → 2398644 | [electron-large](electron-large.json)   |
