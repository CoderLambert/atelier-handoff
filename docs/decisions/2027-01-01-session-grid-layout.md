# SG01 · 多会话工作台的项目布局与恢复

2027-01-01 · ATELIER-76 / ATELIER-77 · [atelier:workbench-session-grid-contract] · W1，起始 SHA c273a5080f2ecbf2270b595b2e04e9836b8e412d。验收前快进到 Base origin/main @ d3dbad4f19ca3582a09686f635a902fc869fc3c6（#280 未触及本域）。依据协调工作树 docs/workbench-session-grid.md §SG01（尚未合入基线）。

## 问题与取舍

首次和重置时展示一个主会话输入区与 Git，之后恢复项目偏好。同屏数不能决定打开数或运行数。基线查不到 session-grid 模型。shared/workspace/workspace-layout.ts 的严格 schema 只有外栏 defaults、recent、collapsed，use-layout-sync.ts 走服务端设置，直接加字段会改变跨端契约。panels.tsx 的 WorkspacePanels 已用 Group、Panel、Separator 和 Activity 保留外栏实例。沿用外栏，不把项目布局写进全局设置或插件 workbenchShell。

- 本仓锁定 [bvaughn/react-resizable-panels 4.24.2](https://github.com/bvaughn/react-resizable-panels/blob/4.24.2/README.md)（MIT）。核对官方 Group 用法与安装包源码映射 lib/flex/hooks/useDefaultLayout.ts、lib/global/utils/validateLayoutKeys.ts。前者按组和面板 ID 读比例，直接 JSON.parse，后者在成员不符时返回 false。可复用布局控件，不能靠它恢复标签归属、权限和焦点。SG03 给每个分支一个 Group，子节点 ID 作 Panel ID，百分比转换为首栏比例；仅在 onLayoutChanged 的 isUserInteraction 为真时采纳 requestedLayout，不给每组再配自动存储。
- 阅读 [microsoft/vscode 1.100.0 grid.ts](https://github.com/microsoft/vscode/blob/1.100.0/src/vs/base/browser/ui/grid/grid.ts)（MIT）Grid.addView/removeView、SerializableGrid.serializeNode/deserialize。借鉴分支与叶子、拒绝重复视图和移除最后一栏、反序列化验证。其 DOM 生命周期、像素、最大化标记和 view.toJSON 不适合直接持久化会话。未运行 VS Code 或移植源码。
- [colinhacks/zod 4.6.7](https://zod.dev/api#recursive-objects) 已在仓内。用对象 getter 递归推导类型，读写都只取 schema 声明的字段。隔离 Node 实验给两个叶子和分支注入额外字段，parse 后字段消失，缺子树 safeParse 失败。无需新依赖或另一套持久化引擎。

## v1 契约与使用方

统一入口为 `@/app/workspace/session-grid/model`。SG06 以项目为单位持有一份 GridLayout，接入现有工作台状态。无项目时宿主不读写。initialSessionId 来自宿主选中的项目主会话，待核实时仅保留位置，无历史时空栏表示新输入区，不分配伪会话 ID。存储不可用时沿用内存态。

```ts
// ctx 为发起方的 GridContext，异步回调保留原项目身份，拒绝与当前布局不匹配的动作。
const grid = loadGrid(ctx);
const next = reduceGrid(grid, { type: 'preset', preset: 'two' }, ctx);
saveGrid(next);
const view = selectGrid(next, ctx, { focusOnly: true, hideGit: false });
```

`storageKeyForSessionGrid(projectId)` 对应以下 JSON。可通过 `restoreGrid(ctx, raw)`、`serializeGrid(grid)` 脱离浏览器验证往返。

```json
{
  "version": 1,
  "projectId": "p",
  "root": {
    "kind": "split",
    "id": "s1",
    "axis": "horizontal",
    "ratio": 0.6,
    "first": { "kind": "pane", "id": "p1", "tabs": ["a", "b"], "active": "b" },
    "second": { "kind": "pane", "id": "p2", "tabs": ["c"], "active": "c" }
  },
  "focus": "p1",
  "git": { "open": true, "target": { "projectId": "p", "worktreeId": "wt" } }
}
```

- SG03 消费 root 与 selectGrid。预设 one/two/three/lead/four/six，左右为 horizontal，上下为 vertical，ratio 是第一侧在 (0,1) 内的份额。预设收缩按阅读顺序合并，展开用已有标签填栏，焦点会话优先保留，同栏数切换保留原分组与空栏。自由 split/merge、resize（均分 0.5）、move、swap、focus、open、close 共用动作。撤销关闭由 SG03 暂存栏、位置和 ID，重新 open 前复查权限。仅一栏时不能合并。最大化、空间不足以 focusOnly 投影，撤销投影即还原。
- SG04 提供当前项目的 sessionAccess，按项目与会话 ID 从 Query 解析，available 才能渲染，pending 保留位置但不挂载内容，denied/missing 在恢复或 reconcile 时删除引用。分页空缺不能推断删除。临时草稿沿用现有编辑状态，正式 ID 返回后对原项目和栏 open。关闭不发停止指令。SQLite、Query、Redux 原有业务所有权不变。
- SG05 显式 gitTarget 指定 GitBoard 所需项目和工作树 ID，gitOpen 表示手动偏好。默认 target 为 null，等待 SG05 确认项目目标。gitAccess 复核当前绑定，仅 available 暴露可用目标，失效保留原引用并提示重选，禁止隐式换树。hideGit 临时让位，焦点或窗口变化不写目标。重置恢复单栏并打开 Git，保留已开标签和原目标。工具实例由宿主管理。
- 结构、版本、项目不符或节点 ID 重复时回退单栏 + Git。重复会话优先保留焦点栏的活动项，其余按阅读顺序去重，活动项与焦点失效时修复。持久层不保存消息、附件、标题、路径、凭据、运行标记、临时折叠、撤销栈或可见集合。

## 实施前风险复核与验证

只增加布局数据、转换与存储边界，递归拆分不受六栏限制。无新进程、订阅、锁、计时器或调度，崩溃后只读最后一次有效写入。模型不授予执行权限，撤权和迟到的跨项目事件必须重新校验，Git 写操作仍由原入口复核。既有库覆盖解析与拖动，定制逻辑限于本项目的布局语义。若外栏契约将来支持按项目同步，再评估迁移。

先以 npm run test:frontend -- session-grid/model 验证红灯，再覆盖冷启、损坏、项目往返、撤权与延迟加载、六预设、拆合、焦点、最后标签、临时折叠和序列化白名单；执行前端类型、架构、UI、i18n、格式、lint 与维护头检查。异常时 SG06 停用接入并忽略 v1 键即可回到单会话，不动旧键、草稿、会话、工作树或运行。SG01 不接宿主、不做 Electron 或模型验收。
