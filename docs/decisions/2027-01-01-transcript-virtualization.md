# 会话时间线按动态高度虚拟化

- 日期 2027-01-01
- 范围 ATELIER-139，沿用[长会话有界读取与增量回放](2027-01-01-session-performance.md)的分页与定位契约

`Conversation` 把全部已读轮次、继承消息和一轮中的全部记录交给 React。单轮有数千条工具记录时，仅按运行分割仍会挂载数千个 DOM 节点。提问目录原先通过已挂载消息寻找跳转位置。分页和虚拟列表引入后需要按消息 ID 定位，再滚动到可测量的渲染行。

## 调研与决定

- 当前仓库已有 TanStack Query 和 Router，未安装列表虚拟化库。[TanStack Virtual 的聊天指南](https://tanstack.com/virtual/latest/docs/chat)给出稳定条目 key、尾端锚定和可滚动容器的组合。核对 `@tanstack/react-virtual@3.15.7` 固定依赖的 [virtual-core@3.22.5 源码](https://unpkg.com/@tanstack/virtual-core@3.22.5/src/index.ts)，其中 `setOptions` 按稳定 key 锚定新增及修剪，`resizeItem` 用 ResizeObserver 的高度差修正当前位置，`measure` 可清除分栏前的高度缓存。React 和核心包均采用 MIT 许可。
- [react-virtuoso@4.18.28 的 sizeSystem](https://unpkg.com/react-virtuoso@4.18.28/dist/index.mjs)同样支持可变尺寸，MIT 版本需要管理 `firstItemIndex` 与前插顺序。独立的 [Virtuoso Message List](https://virtuoso.dev/message-list/) 提供数据前插和原地修订的滚动修饰器，生产需要商业许可证。选择 headless 的 TanStack Virtual，以保留既有滚动容器、侧会话、浮层、文本引用和键位交互。
- virtual-core 管理单个视口的测量和布局。新路径把继承条目、普通消息、有序运行正文与工具、运行尾部都投影为稳定 key 的虚拟行。大工具批分段，限制一次展开的明细数。对话滚动继续使用现有暂停跟随与主动回底意图。DOM 装饰和焦点只作用于当前会话；定位目标按消息 ID 向查询层请求，数据提交后由虚拟器滚入视口。
- 预审核对了适配层、清理和权限边界。沿用原有组件与作用域内的分页和提问定位，滚动层只消费已获授权的视图，未新增常驻任务。组件卸载释放观察器，查询层负责取消和拒绝迟到请求。可停用新时间线 capability 并沿用同一旧滚动路径。

## 验证

使用隔离样本覆盖初始靠底、加载页前插、单轮数千条工具、继承记录、目录定位、异步展开、窗口分栏、焦点保留和回到底部。以 1280×720 渲染视口的可读区域至少 608 CSS px、滚动 P95 不超过 33 ms 为验收目标。单测验证投影与边界，实际浏览器验证测量和位置。

2027-01-01 隔离 Chromium 组件用例以 5,200 行、608 CSS px 视口和 320 CSS px 分栏宽度覆盖前插、焦点和异步增高。90 个滚动帧间隔的 P95 为 16.7 ms，最多同时挂载 17 行。单轮 4,000 条连续只读工具的单测校验每批最多 12 条并保留跨页锚点。真实 Electron 45.4.1 的 3 轮、30 工具样本以三条新版时间线路由加载，点击至尾部内容可见约 276 ms。隔离组件时序不代替多会话和流式负载回放。
