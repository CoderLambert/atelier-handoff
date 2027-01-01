# 会话窗口按可见性调度 SSE 追赶

关联 Plane ATELIER-140。用户在工作台切换会话时，前台应继续接收流式输出，其他可见会话应定期更新，收起的会话应停止读取。运行审批、停止和终态需要及时反映。当前 renderer 的普通运行事件和 `transcript.changed` 均直接唤醒差量请求。即使两个提示指向同一次提交，也可能在前一个读取完成后触发下一个读取。

## 依据

- 浏览器以帧为单位提供绘制前回调，后台通常会暂停帧回调。焦点调度需要计时器兜底，也需要可在 Node 运行。见 [MDN requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)。
- 项目锁定 TanStack Query 5.108.4。已核对本机安装源码 `query-core/src/query.ts` 的 `removeObserver` 与 `queryObserver.ts` 的 `shouldFetchOnMount`、`shouldFetchOptionally`。最后一个 observer 离开时，已消费 AbortSignal 的请求会取消。重新订阅会按现有查询选项读取。见 [TanStack Query 取消指南](https://tanstack.com/query/v5/docs/framework/react/guides/query-cancellation)。
- [TanStack Query notifyManager](https://tanstack.com/query/v5/docs/reference/notifyManager) 的全局通知调度可合并 observer 通知。它作用于同一个 QueryClient 的其他领域，且无法在 HTTP 发起前按会话区分优先级。SSE 后移至 React 调度同样无法约束非 React 监听触发的 HTTP。沿用领域缓存的既有串行化，在其前合并 SSE 唤醒即可。

## 选择

每个 QueryClient 用两个有界待处理集合。焦点范围每帧最多发起一次普通唤醒，Node 走 16ms 计时器，浏览器帧回调另带 150ms 兜底。其他可见范围按固定 150ms 批次合并，后续通知沿用首项的期限。事件只携带已有会话 ID，读取仍从缓存已应用水位开始。已发起的读取由原有 TanStack Query、作用域 epoch 和 AbortSignal 管理，调度器只持有待唤醒范围。可见范围变为焦点时立即追赶，隐藏后重新开启采用已有挂载读取。隐藏面板通过工作台 hook 的可见性输入停止订阅窗口、上下文和正文，列表状态继续使用现有运行事件。

审批、停止、运行完成和错误立即唤醒活跃范围，并取消可能先于该事件发起的上下文读取后重新加载控制资料。撤权沿用原清理路径并丢弃待处理普通唤醒。最后一个观察者离开或 query 被删除时取消待唤醒项，移除空队列的计时器。作用域授权仍由现有服务端读取路径执行。主工作台现有调用默认为焦点，网格宿主在接入时提供每个已挂载面板的可见性。

## 验证和回退

定向测试从真实 EventTarget 入口到 QueryObserver 和受控 HTTP 读取，验证每类发起次数、终态即时性、持续数据下的批次截止时间，覆盖 10 路运行、6 路可见和 100 次切换。另核对离开后计时器回收、隐藏期无窗口网络读取、重新聚焦从前一已应用水位补齐。网格宿主接入后补做逐面板交互和实际提交频率验收。网络读取出现回归时，可恢复两个 SSE 入口直接调用原唤醒函数，读取协议、缓存键和已持久化数据无需迁移。
