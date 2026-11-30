# Broker 超限请求的有界排空

## 问题与依据

Python urllib 在发送 65537 字节请求体时偶发 BrokenPipeError，预期为 HTTP 413。现有 broker 在读取请求体前按 Content-Length 立即 end 并 connection:close，客户端可能尚未完成 sendall。readRequest 的流式超限分支也暂停了读取。

已读 server/search-skill-broker.ts 的 readRequest/handle/reply 及请求体上限测试。采用 Node IncomingMessage 的 resume/data/end 生命周期：丢弃数据而不保存。参考官方 API https://nodejs.org/api/http.html#class-httpincomingmessage 。不放宽 64 KiB 转发上限，不在测试中吞掉 BrokenPipe。

## 选择

超限后有界排空剩余请求体，再发送原 413 JSON：最多额外读取 1 MiB，最多等待 1 秒；完成、断开、错误、超时或预算耗尽均移除监听和计时器。不得转发超限体，不缓存被丢弃的数据。超过排空预算仍可被关闭，巨大/停滞上传不保证无断管，避免无界消耗；本修复保证小幅超限且正常完成的上传稳定读取 413。

不采用无限排空（DoS 风险）、仅延迟固定时间（不依据请求完成）、或吞异常重试（掩盖竞态）。这是既有 Node HTTP 接入的局部生命周期修正，不新增代理框架。

## 验证与回退

真实 Unix socket 客户端按头与分块请求体分开发送，覆盖已声明超限和 chunked 超限，断言 413 及零上游调用。现有真实 Python 沙箱专项与全量测试复跑，执行 check/build。若出现资源泄漏或取消不收敛，恢复原拒绝路径并保留失败证据。
