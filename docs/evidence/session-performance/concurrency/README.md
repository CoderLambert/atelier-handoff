# 会话调度与恢复验收

2027-01-01，Linux x64，工作树 atelier-sp-concurrency。基于 origin/main 57046766 带入前三阶段，再接入按可见性分批追赶。没有改运行准入、数据根或同时运行上限。

## 范围和复测

- 工作台沿用单个 EventSource。浏览器焦点会话按帧读取，暂停帧有 150 ms 兜底，可见的其他会话按首个事件起算的 150 ms 周期合并。已隐藏的读取器释放订阅，重新启用时从已应用水位追赶。终态和审批优先唤醒，并取消旧控制资料查询。回退见[决策](../../../decisions/2027-01-01-transcript-visibility-scheduling.md)。
- Electron 用临时 SQLite 历史，5,000 轮、1 万消息、5 万次工具调用。真实首屏和工作台，回环 HTTP SSE 发布十路合成事件，每 425 ms 每路突发 5 条。当前会话通过受控增量响应替换尾部等长文本。其他九路只有事件。未向模型发送请求。输入测 100 次键盘事件到内容变更后下一帧。切换测 100 次空会话和目标会话交替点击到首个目标布局框，随后另核最终文本。记录中的 PATCH 是正常草稿写入，完整快照 GET 单独断言为零。
- 调度专项通过 QueryObserver、可控时钟和模拟 HTTP 构造 10 路、6 可见、100 次切焦。8,000 条通知触发 10 次首次读取、359 次增量读取、353 次窗口引用变更，未见隐藏读取或焦点水位落后。窗口发布数不代表 React 实际绘制次数。故障与版本切换详见[宿主回放](../consistency/README.md)。
- 当前工作台仍是单个会话视口。ATELIER-77、80、82 提供多栏布局、隔离和宿主后，需要由面板传入真实可见性，并补测六栏拆合、关页重开、输入法、附件、审批、队列、停止与重试。数据不能用来承诺六个真实模型并发输出的交互延迟。

```sh
npm run build:markdown && npm run build:desktop && npm run build
node --import tsx tests/e2e/seeding/session-performance/electron-open.ts --profile large --stream --switches 100
npm run test:frontend -- use-query/sessions/ app/__tests__/events.test.ts tests/e2e/session-performance/consistency.test.ts
node --import tsx tests/e2e/session-performance/run.ts --engine electron --profile tiny
```

## 交互对照

| Linux Electron 隔离工作台   | 输入 P95 | 会话切换 P95 | SSE 事件 / 目标末序号 | 目标变化请求 |
| --------------------------- | -------: | -----------: | --------------------: | -----------: |
| [第三阶段构建](before.json) |  14.0 ms |      49.3 ms |              950 / 95 |           68 |
| [第四阶段构建](after.json)  |  14.2 ms |      45.5 ms |              900 / 90 |           63 |

两次串行执行同一脚本、相同交互次数与消息速率。输入采样期间均未记录 ≥50 ms 长任务，保持一个 SSE 订阅，目标末序号均实际显示。运行耗时决定回放条数，两次请求总量不宜直接作比例比较。两份生产构建基线还相差主线引擎发现变更，且机器有其他任务运行。单次对照能验证预算，无法证明这几毫秒差异仅来自调度器。旧端 Electron tiny 兼容回放也完成了输入、滚动和 100 次切换。

首次大档回放误从 SSE ID 1 发起，客户端依据原数据库游标正确忽略，现用更高起始 ID。完整历史断言单独区分 GET 和草稿 PATCH。旧端基线通过隔离页面的解码钩子省略能力字段，保留真实桌面配对和访问检查。

## 冷暖复测和剩余问题

[独立非流式复测](mixed.json)沿用上轮 20 次打开、100 次切换与 120 帧滚动的命令。冷打开 P95 162.1 ms，切换 P95 43.4 ms，滚动 P95 16.7 ms，1280×720 下会话高度 608 px。这一轮达标，上轮 100.1 ms 的长尾仍保留在[历史证据](../frontend/README.md)。连续重载后渲染进程工作集 1,127 MiB，诊断 GC 后 289 MiB，文档数从 13 降到 1。未证明日常使用能及时回收，调度改造没有消除重载峰值。

```sh
node --import tsx tests/e2e/seeding/session-performance/electron-open.ts --profile large --cold 20 --switches 100 --scroll --memory
```
