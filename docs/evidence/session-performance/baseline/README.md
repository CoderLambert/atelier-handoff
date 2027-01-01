# ATELIER-132 会话性能基线

按 [测量协议](protocol.md) 使用隔离的真实 Atelier 工作台和回环回放。实际 SQLite 写入、读取、序列化及真实 Electron HTTP 路径见 [存储证据](storage/README.md)。

## 复跑

从仓库根使用锁定的 Node 和现有依赖。Web 回放需要 `dist/client`，Electron 还需要 `dist/desktop` 及本地 Electron 依赖。构建用 `npm run build:frontend` 和 `npm run build:desktop`。回放由 TypeScript CLI 显式启动，默认单测仅遍历夹具。输出文件须尚未存在。大档的 15 秒检查预期会在旧实现超时，退出码为 1，保留该轮 JSON。

```sh
node --import tsx --test tests/e2e/session-performance/fixture.test.ts
node --import tsx tests/e2e/session-performance/run.ts --profile legacy --output /tmp/sp01-web-legacy.json
node --import tsx tests/e2e/session-performance/run.ts --engine electron --profile legacy --output /tmp/sp01-electron-legacy.json
node --import tsx tests/e2e/session-performance/run.ts --profile large --stress --output /tmp/sp01-web-large.json
node --import tsx tests/e2e/session-performance/run.ts --engine electron --profile large --stress --output /tmp/sp01-electron-large.json
```

`--activity` 接受 1、2、6、10，`--visible` 接受 1、2、6。只开一个真实工作台时用 `--mode single`，独立 Chromium 工作台用 `--mode independent`。多路活动或可见需求、large、编译与 Git 刷新需要显式 `--stress`。支持 `--cadence regular|burst`。下面分别复跑单屏与独立窗口。

```sh
node --import tsx tests/e2e/session-performance/run.ts --profile tiny --activity 10 --visible 6 --mode single --cadence burst --stress --output /tmp/sp01-single.json
node --import tsx tests/e2e/session-performance/run.ts --profile tiny --activity 6 --visible 6 --mode independent --cadence burst --stress --output /tmp/sp01-independent.json
```

在系统临时目录生成 200 个文件和一处未提交修改，复跑 TypeScript 编译与真实 Git 面板刷新。子 Shell 退出时清理本次生成的仓库，报告保留在临时仓库外。

```sh
(
  set -eu
  repo=$(mktemp -d)
  trap 'rm -r -- "$repo"' EXIT
  git init -q "$repo"
  for i in $(seq 1 200); do echo "$i" > "$repo/seed-$i.txt"; done
  git -C "$repo" add .
  git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'initial fixture'
  echo changed > "$repo/seed-1.txt"
  node --import tsx tests/e2e/session-performance/run.ts --profile legacy --activity 2 --visible 2 --mode single --compile --git-project "$repo" --stress --output /tmp/sp01-compile-git.json
)
```

固定种子夹具全量遍历测试 2/2 通过。校验了 42 轮与 5,000 轮的消息、工具和唯一 ID，以及代码块、审批、图片占位、子任务和超过 100 KiB 的工具回执。种子样本可从同一迭代器重复生成。

## 中断与清理

在 Web tiny 完成空闲采样、开始等待流式更新时，分别向测试 CLI 发送 [SIGINT](interruptions/sigint.json) 和 [SIGTERM](interruptions/sigterm.json)。两次按预期以 1 退出，写出已完成的四个阶段，标记 `interrupted`，未报告清理错误。Electron 的信号处理限制见[协议](protocol.md)。

## Chromium 实测

2027-01-01，Linux x64，i7-12700K（20 线程），62.5 GiB RAM，Node 26.13.1，Chromium 159.0.8154.6，1366 × 768。各报告附 2 秒间隔的 CPU、进程树 RSS 和主机压力样本。不同工况共享主机，测试时测得的主机压力可在原始报告查阅。

| 工况                                  | 静止输入 / 连续滚动 P95 |  流式输入 / 连续滚动 P95 |   流式切换 P95 |         事件数 / 速率 |
| ------------------------------------- | ----------------------: | -----------------------: | -------------: | --------------------: |
| Web 42 轮、1 路、单屏                 |          13.3 / 16.8 ms |           13.7 / 33.4 ms |       579.9 ms |    761 / 11.49 条每秒 |
| Web 42 轮、2 路、单屏、编译与 Git     |          16.0 / 16.8 ms |           21.8 / 16.8 ms |       353.5 ms |  1,478 / 23.10 条每秒 |
| Web tiny、10 路突发、单屏             |          12.8 / 16.8 ms |           13.8 / 16.7 ms |       116.8 ms | 3,950 / 116.69 条每秒 |
| Web tiny、6 路突发、6 个独立 Chromium |            见逐窗口报告 | 15.6–16.6 / 16.7–16.8 ms | 181.1–202.0 ms |  3,000 / 69.93 条每秒 |

- 一路常规回放首次 / 再次打开为 455.9 / 265.5 ms，JSON 响应 15,977,497 字节。首个唯一匹配响应 stringify 25.1 ms，浏览器请求到收包 65.0 ms，收包到 JSON 解码完成 48.5 ms，解码到可见帧确认 327.9 ms。后者包含校验、缓存及工作台渲染。100 次切换中有 88 次可与唯一请求匹配。输入采样窗观察到 9 次正文更新，全程渲染的序号均在实际发送范围内。[一路回放原始报告](browser/web-legacy.json)
- 一路常规回放流式输入及连续滚动窗口共出现 5 个长任务。强制 GC 后稳态斜率未触发告警，JS 堆采样峰值 543.7 MiB，超过 512 MiB 预算，停流 15 秒后空会话的驻留增量为 35.2 MiB。150 ms 慢操作被探针检出。[一路回放原始报告](browser/web-legacy.json)
- 10 路突发输入采样窗观察到 4 次当前屏正文更新。请求可见数为 6，实际可见会话数为 1，其它 9 路的事件只施加后台订阅负载。高负载命令使用了 tiny 档，作为路数和事件节奏的驱动证据。[十路单屏原始报告](browser/web-single-10.json)
- large 档开启首次切换后 15 秒仍未达到尾部在视口可见且编辑器可用的条件，命令退出码为 1。报告保留 `cold-open` 失败、已完成阶段和 CPU/RSS 采样。[大档失败记录](browser/web-large.json)
- 6 个独立工作台各取得 100 次流式输入、至少 100 个连续滚动帧间隔、100 次流式切换。每个输入采样窗各确认 5 次本会话正文更新，渲染序号均在实际发送范围内。表内范围是六个工作台各自 P95 的最小至最大值。用 `gzip -dc` 查看压缩 JSON。[六路独立窗口原始报告](browser/web-independent-6.json.gz)
- 2 路工况中桌面 TypeScript 编译退出码为 0，实际运行 1,251 ms，其中 402.6 ms 与输入采样窗重叠。Git 面板产生 10 次成功概览请求，1 次与编译重叠，4 次与输入采样窗重叠，耗时 33.0–548.0 ms。输入期间确认 17 次本会话正文更新。该 P95 汇总整段输入，其中部分样本发生在编译结束后。2 秒进程抽样未捕获短时编译与 Git 子进程，二者的时间重叠以独立的操作记录为准。[并行编译与 Git 刷新原始报告](browser/web-compile-git.json)
