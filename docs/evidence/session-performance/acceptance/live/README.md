# SP12 单视口会话增量恢复

Linux x64 无头 Chromium 159.0.8154.6，Node 26.13.1，1366 × 768。临时 SQLite 从 v40 播种 1 万条消息和 5 万次工具调用，经生产运行时启动迁移。页面加载生产前端，数据经过真实 HTTP 和浏览器原生 EventSource。试验结束后关闭运行时、浏览器和回环网关并删除临时目录。模型请求为 0。

1. 打开历史，核对首屏正文进入视口。在线追加正文，通过 Chromium CDP 观测生产 `transcript.changed`，检查真实增量响应及正文更新，水位从 0 到 2。
2. 让浏览器离线并关闭服务端 SSE 响应。断线期间分两次提交追加，核对 SQLite 已保存新正文且页面仍显示旧正文。服务端事件监听器回到断开前的未订阅数量。
3. 恢复网络后由原生 EventSource 发起第二次连接。离线变更未产生重放通知，浏览器从水位 2 请求增量，顺序取得两次正文追加并在原页面显示最终内容，水位到 6。整个过程中只有一次首屏读取，完整快照读取为 0。关闭页面后两条连接均已释放，事件监听器再次回到未订阅数量。

本次运行从在线提交到检查正文进入视口为 187 ms，从恢复网络到正文进入视口为 3,012 ms。后者包含 Chromium 自动重连等待，两个值均为单次 Playwright 观测。验收范围为单窗口、单会话、三次受控 Store 写入。十路运行、真实六栏同屏、一小时负载和交互预算由完整 SP12 验收验证。

## 复现

```sh
npm run build
node --import tsx tests/e2e/seeding/session-performance/live-transcript.ts
```

- [原始运行结果](chromium.json)
- [验收入口](../../../../../tests/e2e/seeding/session-performance/live-transcript.ts)
