# Atelier 统一 Vim Leader + `which-key` + Activity Rail 原地 KeyTips 设计方案

> **状态**：设计评审定稿（待实现）  
> **日期**：2026-12-29  
> **关联模块**：`shared/plugins`、`shared/shortcuts`、`frontend/src/features/shortcuts`、`frontend/src/app/workspace/activity-rail.tsx`、`frontend/src/app/workspace/use-shortcuts.ts`

---

## 1. 背景与核心目标

当前工作台最左侧的 **Activity Rail（三段式导航栏）** 汇聚了主视图（对话、工单、扩展、智能体、定时任务）、右侧工具面板（Git、终端、浏览器、副对话）、可信宿主插件 Surface、动态已安装外部插件，以及底部的全局搜索与设置入口。现有导航体验存在三个核心痛点：

1. **鼠标依赖重**：大部分导航入口与外部插件没有直达键，每次切换都需要移动鼠标点击。
2. **旧导航浮层割裂**：现有 `shortcuts.navigator`（`⌘⇧;`）是居中遮挡式模态框，只覆盖静态写死在 `defaultNavigation` 里的少量命令，无法感知已安装/启停的外部插件，也没有空间指向感。
3. **多层 Vim / 编辑器嵌套风险**：Atelier 同时承载聊天输入框、中文 IME、Monaco 内置 Vim 模式、PTY 终端里的 `nvim`/shell 以及 `<webview>`/`iframe`，如果引入重型全局 `NORMAL`/`INSERT` 模式，极易抢占 `Esc` 与字母键。

### 设计原则（借鉴 Neovim / LazyVim 与 VS Code 插件实践）

- **单系统收敛（Anti-Bloat）**：直接用「底部 `which-key` 引导条 + 左侧导航栏原地 KeyTips」**升级替换**现有居中模态 `shortcuts.navigator` 弹窗，不叠加第二套平行的快捷键系统。
- **插件自动适配（Plugin-First）**：借鉴 `lazy.nvim` keys 声明与 VS Code `contributes.keybindings`，所有内置与外部插件入口由 `resolveWorkbenchPlugins` 自动派生并经纯函数分配器计算零冲突单键，消除手工维护的静态映射表。
- **绝对不抢键（Strict Focus-Zone Isolation）**：借鉴 `which-key.nvim` 与 VS Code `when` 上下文，严格划分 4 大焦点域并复用现有 `ShortcutHost` 守卫与桌面端原生桥接。
- **原地空间提示（Spatial KeyTips）**：借鉴 `flash.nvim` 与 Office KeyTips，按下引导键后在左侧导航图标原地浮现键帽角标与名称胶囊，不遮挡主对话和 Diff 视图。

---

## 2. 与现有快捷键体系的收敛与去留

| 类别 | 现有项 | 决策 | 说明 |
| --- | --- | --- | --- |
| 替换 | `shortcuts.navigator` 居中大弹窗 | **升级替换** | UI 替换为底部极薄 `which-key` 条 + 左侧原地 KeyTips；保留 `⌘⇧;` 兼容触发 |
| 收编 | `defaultNavigation` 中静态写死的 `view.*` / `panels.*` | **自动派生** | 改由插件注册表与 `resolveRailKeyTips` 动态生成，插件启停实时同步 |
| 保留 | `⌘⇧K`（快捷命令）、`⌘;`（快速切会话）、`⌘⇧\`（右栏全屏）、`⌥⇧W`（关右栏）、`⌘⇧\``（终端全屏） | **保留一击直达** | 高频动作在打字/终端内无需先按 Leader，1 击即达 |
| 保留 | `defaultEditorBindings*` 与 `editorVimOptions` | **独立保留** | 属于 Monaco 代码编辑域，与工作台导航完全解耦 |
| 复用 | `ShortcutHost`、`createShortcutKeyGuard`、`scopeBlocked`、`ShortcutPreferences`、`resolveDesktopShortcutsBridge` | **完整复用** | 延续现有 IME/连发守卫、弹窗屏蔽、持久化与 Electron 原生快捷键通道 |

---

## 3. 触发入口与 Leader 键树

### 3.1 触发方式（双入口设计）

| 入口 | 按键 | 适用焦点域 | 行为 |
| --- | --- | --- | --- |
| **Leader 根菜单** | `Space` | 仅普通工作区（且焦点**不在**原生交互控件上） | 打开底部 `which-key` 根菜单，左侧导航角标低亮提示 |
| **直达导航跳转** | `g` | 仅普通工作区（含普通按钮焦点，不含输入/编辑器/终端） | 跳过一级菜单，直接进入 `g` 组并高亮左侧 Activity Rail 原地角标 + 名称胶囊 |
| **全局任意位置呼出** | `⌥⇧G` / `Alt+Shift+G`（命令 ID：`rail.quickJump`，同时兼容 `⌘⇧;`） | **全部焦点域**（含输入框、Monaco、终端、`<webview>`/`iframe`） | 直接唤出导航 KeyTips；再次按下或按 `Esc` 取消并精确还原原焦点 |

> **零冲突校验**：`Alt+Shift+KeyG` 已对照 `shared/shortcuts/validation.ts`（`reserved()` 规则）及 `defaultBindings`、`defaultEditorBindingsMac`、`defaultEditorBindingsOther` 核验，全平台零冲突。

### 3.2 Leader 键树（`which-key` 分组）

```text
Space (Leader 根菜单)
├── g  Go · 导航栏跳转（非输入态亦可直接按 g 跳过 Space）
│   ├── 1  对话 (atelier.chat)
│   ├── 2  工单 (atelier.tickets)
│   ├── g  Git 工作区 (atelier.git)
│   ├── t  终端 (atelier.terminal)
│   ├── b  浏览器 (atelier.browser)
│   ├── c  副对话 (atelier.side-chat)
│   ├── 3–9 / 空闲字母  已启用的外部插件（自动零冲突分配）
│   ├── e  扩展与插件 (atelier.extensions)
│   ├── a  智能体 (atelier.agents)
│   ├── s  定时任务 (atelier.schedules)
│   ├── /  全局搜索
│   └── ,  工作台设置
├── w  Window · 面板与布局
│   ├── h  折叠 / 展开左侧会话栏
│   ├── l  折叠 / 展开右侧面板
│   ├── z  右侧面板全屏 / 停靠（等价 ⌘⇧\）
│   └── x  关闭右侧面板（等价 ⌥⇧W）
├── s  Session · 会话与检索
│   ├── s  快速切会话（等价 ⌘;）
│   ├── n  新建会话
│   ├── j  下一个会话
│   ├── k  上一个会话
│   └── /  全局搜索
└── i  Insert · 直达聊天输入框（非输入态亦可直接按 i）
```

---

## 4. 插件自动适配与三类入口统一调度

### 4.1 插件清单声明（可选、向后兼容）

在 `shared/plugins` 的 `contributes.rail` 结构中增加可选字段：

```ts
export interface PluginRailContribution {
  // 既有字段...
  /** 可选：导航栏 KeyTips 偏好单键（单字符 a-z / 0-9），冲突时自动回退分配 */
  readonly quickKey?: string;
}
```

- 内置插件清单直接声明语义助记键（`atelier.chat` → `'1'`、`atelier.tickets` → `'2'`、`atelier.git` → `'g'`、`atelier.terminal` → `'t'`、`atelier.browser` → `'b'`、`atelier.side-chat` → `'c'`、`atelier.extensions` → `'e'`、`atelier.agents` → `'a'`、`atelier.schedules` → `'s'`）。
- 外部插件**无需任何改造**即可自动获得导航快捷键；若插件作者显式声明了 `quickKey` 且无冲突，则优先采纳。

### 4.2 纯函数零冲突分配器 `resolveRailKeyTips`

新建纯函数模块 `frontend/src/features/shortcuts/rail-keytips.ts`，执行确定性两轮分配：

1. **不可用过滤**：当某导航项处于 `disabled` 状态（如缺少 PTY 能力、缺少会话上下文的 session 级面板）时，不为其绑定热键（UI 上置灰展示，避免用户按到死键）。
2. **第一轮（内置优先）**：锁定所有启用且可用的内置入口及底部固定入口（`/` 搜索、`,` 设置）的 `quickKey`，写入 `usedKeys` 集合。
3. **第二轮（外部插件自适应）**：遍历已启用的外部插件：
   - 若声明了合法单字符 `quickKey` 且未被 `usedKeys` 占用，直接采纳；
   - 否则从完整的 36 键单字符回退池 `['3','4','5','6','7','8','9','u','p','o','r','d','v','y','m','c','f','h','i','j','k','l','n','q','w','x','z','0','1','2','a','b','e','g','s','t']` 中按序分配首个未占用键（`g` 组命名空间与 `w`/`s` 组完全隔离，禁用插件会立即释放其键位）；
   - 若全部 36 个单字符键位均已耗尽（如同时启用 >36 个侧栏插件），优雅降级为 `key: null`（无冲突、无崩溃，仍在底部 `which-key` 条中保留可点击项，省略 `<kbd>` 键帽）。
4. **响应式重算**：当用户在扩展页启用/禁用插件、切换项目或开启/关闭会话时，`useMemo` 自动重算映射，保证永远零冲突；并由 `useLeaderNavigation` 单源派生后同时供给 `ShortcutHost` 与 `ActivityRail`。

### 4.3 三类导航入口的统一执行语义

| `ActivityRailPluginEntry.kind` | 执行行为 | 跨视图一致性保障 |
| --- | --- | --- |
| `main-view` | 切换主路由（`onSelectNav` / `onSelectPluginView`） | 若当前右侧面板处于全屏态，自动退出全屏以展示目标主视图 |
| `right-panel` | 展开 / 收起对应右侧面板（`onToggleToolPanel`） | 若当前在工单/扩展/设置等非对话主视图，**先切回对话工作区再展开目标面板**，防止“面板开了却看不见” |
| `plugin-surface` | 复用 `pluginSurfaceRegistry`（未打开则打开并激活，已打开且聚焦则关闭，已打开未聚焦则聚焦） | 与鼠标点击 `ActivityRail` 按钮保持 100% 一致 |

---

## 5. 焦点域隔离与全链路防误触守卫

在 `frontend/src/features/shortcuts/shortcut-interaction.ts` 中扩展统一的焦点域识别函数 `resolveShortcutFocusZone(target)`，并与 `isImeComposingKeyEvent`、`scopeBlocked` 统一收口：

| 焦点域 | 判定规则 | 单键 `Space` | 单键 `g` / `i` / `/` | 全局 `⌥⇧G` / `⌘⇧;` | `Esc` 行为 |
| --- | --- | :---: | :---: | :---: | --- |
| **1. 普通工作区** | `body` 或非交互容器 | 唤出 Leader 根菜单 | 直接触发 | 唤出导航 KeyTips | 若 Leader 打开则取消并还原焦点 |
| **2. 原生交互控件** | `button`、`a`、`summary`、`[role="tab"\|"radio"\|"checkbox"\|"switch"]` | **放行**（保留原生点击/切换语义） | 允许触发 | 唤出导航 KeyTips | 若 Leader 打开则取消并还原焦点 |
| **3. 输入框与 IME** | `INPUT`、`TEXTAREA`、`SELECT`、`isContentEditable`、或 `isImeComposingKeyEvent(e)` | **放行** | **放行** | 唤出导航 KeyTips（IME 组合态除外） | 聊天输入框内无打开弹窗/补全时失焦回到工作区 |
| **4. 嵌套编辑器与终端** | `.monaco-editor`、`.xterm` / 终端容器 | **100% 透传** | **100% 透传** | 唤出导航 KeyTips | **100% 透传**给 Monaco Vim / `nvim` |
| **5. 浏览器 `<webview>` / 插件 `iframe`** | 焦点落入外部文档 | 外部自行处理 | 外部自行处理 | 通过 Electron `resolveDesktopShortcutsBridge` 触发 | 外部自行处理 |

### 附加安全边界

- **模态/菜单/录制态静默**：严格复用 `scopeBlocked()`（拦截 `[role="dialog"][data-state="open"]`、`[role="menu"][data-state="open"]`、`[role="listbox"][data-state="open"]`、`[data-shortcuts-recording="true"]`、`[data-shortcuts-block]`）与 `preferences.enabled` 总开关。
- **系统组合键自动取消**：Leader 激活态下如果用户按下带 `Meta` / `Control` / `Alt` 的组合键（如 `⌘C` 复制、`⌘W` 等），自动关闭 Leader 引导并放行事件，绝不吞掉系统快捷键。
- **重复按键抑制**：`event.repeat === true` 时不重复触发 Leader 或二级命令。
- **局部页面快捷键协作**：在 Git 提交详情页（已有 `j`/`k`/`v`/`f`/`[`/`/`）中，单键 `g` 仍可用于跳离当前导航，不影响现有详情快捷键；可滚动容器内若焦点处于按钮/控件则遵循第 2 类规则。

---

## 6. 视觉、Portal 定位与无障碍设计

1. **原地 KeyTip 角标（`ActivityRail` 内）**：
   - 在每个可用 `.activity-rail-btn` 右下角渲染 `18×18px` 小键帽角标（`tabular-nums` 等宽字体）；
   - `g` 模式高亮为 `--ui-primary` / `--ui-primary-foreground`；`Space` 根菜单时低亮预览（`opacity: 0.45`）。
2. **右侧浮动「`[键] 名称`」胶囊（Portal 防裁剪）**：
   - 现有 `activity-rail.css` 中 `.activity-rail-nav` 设置了 `overflow-y: auto; overflow-x: hidden`，胶囊**禁止**渲染在 `.activity-rail-nav` 内部；
   - 新建 `RailKeytipLayer` 组件，通过 `createPortal(..., document.body)` + `getBoundingClientRect()` 精确定位到对应图标右侧；
   - 监听 Rail 滚动与窗口 `resize` 重算坐标；滚出 Rail 可视边界的图标不显示孤立胶囊（底部 `which-key` 条始终保留全量可按项）。
3. **底部 `which-key` 提示条**：
   - 居中悬浮于底部安全区，毛玻璃深色/高对比表面，仅使用 `--ui-*` 语义化变量，原生适配 Light（`classic`）与 Dark（`midnight`）双主题；
   - 支持鼠标直接点击项与键盘单键双触发；遵守 `@media (prefers-reduced-motion: reduce)`。
4. **无障碍与焦点恢复**：
   - `which-key` 提示条提供 `role="dialog"` / `aria-label` 与轻量 `aria-live="polite"` 状态播报；
   - 打开 Leader 前记录 `originRef = document.activeElement`，按 `Esc`、再次按引导键或点击外部遮罩取消时精确恢复原焦点。

---

## 7. 设置项与持久化扩展

- **快捷键设置页**（`frontend/src/features/shortcuts/shortcut-settings.tsx`）：
  - 展示 `rail.quickJump`（默认 `⌥⇧G`），支持与其他全局快捷键一致的自定义改键与冲突检测；
  - 新增轻量化开关 **「非输入态启用单键 `Space` / `g` 引导」**（`singleKeyLeaderEnabled`，默认 `true`），持久化于现有 `ShortcutPreferences`（向后兼容旧配置，缺省按 `true` 处理）。

---

## 8. 模块拆分（SRP）与验证计划

### 8.1 文件规划

| 层级 | 文件路径 | 职责 |
| --- | --- | --- |
| Shared | `shared/plugins/types.ts`、`shared/plugins/manifests/*.ts` | 为 `contributes.rail` 增加可选 `quickKey` 并为内置插件标注助记键 |
| Shared | `shared/shortcuts/types.ts`、`defaults.ts`、`validation.ts` | 注册 `rail.quickJump`（`Alt+Shift+KeyG`）及可选 `singleKeyLeaderEnabled` 字段 |
| Shared | `shared/i18n/catalogs/shortcuts.ts` | 中英双语 `which-key` 分组标题、提示文案与设置开关文案 |
| Frontend Model | `frontend/src/features/shortcuts/rail-keytips.ts` + `.test.ts` | 纯函数 `resolveRailKeyTips`（两轮零冲突分配、禁用态过滤、回退池） |
| Frontend Guard | `frontend/src/features/shortcuts/shortcut-interaction.ts` + `.test.ts` | 4 大焦点域识别、`Space` 原生控件保护、系统修饰键放行 |
| Frontend UI | `frontend/src/features/shortcuts/which-key-bar.tsx` | 底部极薄 `which-key` 引导条（纯展示 + 点击回调） |
| Frontend UI | `frontend/src/features/shortcuts/rail-keytip-layer.tsx` | Portal 浮动「`[键] 名称`」胶囊层 + 滚动/缩放坐标同步 |
| Frontend Host | `frontend/src/features/shortcuts/shortcut-host.tsx` | 升级替换原居中导航弹窗为 Leader 状态机，复用守卫与桌面桥 |
| Frontend Rail | `frontend/src/app/workspace/activity-rail.tsx`、`activity-rail.css` | 接入原地角标渲染与 `data-rail-id` 坐标锚点 |

### 8.2 验收标准

1. **TDD 单测**：覆盖 `resolveRailKeyTips` 分配与冲突回退、4 大焦点域与 `Space` 控件保护、IME 组合态、系统修饰键自动取消、全作用域零冲突校验。
2. **代码门禁**：`npm run format:check`、`npx tsc --noEmit -p frontend/tsconfig.json`、`npm run check:lint`（0 warnings / 0 errors）、`npm run check:i18n`、`npm run check:headers -- --base origin/main`。
3. **真实 DOM 视觉验收**：无头 Chromium 截取 Light（`classic`）与 Dark（`midnight`）双主题下「`Space` 根菜单」「`g` 导航 KeyTips 展开」「Rail 滚动时胶囊不溢出裁剪」实机截图自查。
4. **独立复审**：合入前由独立 `independent-code-review` 子代理全文件复审通过。
