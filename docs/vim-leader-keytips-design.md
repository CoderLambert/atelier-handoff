# Atelier 统一 Vim Leader + `which-key` + Activity Rail 原地 KeyTips 设计方案

> **状态**：L1（Leader/KeyTips）+ L2（KeyScope 局部作用域）+ L3（智能实时 Hint）+ 外部插件通用 Plugin Shell Runtime 已全部实现并合入 `main`（PR #167–#176）  
> **最后更新**：2026-12-29  
> **关联模块**：`shared/plugins`、`shared/shortcuts`、`server/http/plugins`、`frontend/src/features/shortcuts`、`frontend/src/app/plugins/external`、`frontend/src/app/workspace/activity-rail.tsx`、`frontend/src/app/workspace/use-shortcuts.ts`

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

| 类别 | 现有项                                                                                                           | 决策             | 说明                                                                     |
| ---- | ---------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------ |
| 替换 | `shortcuts.navigator` 居中大弹窗                                                                                 | **升级替换**     | UI 替换为底部极薄 `which-key` 条 + 左侧原地 KeyTips；保留 `⌘⇧;` 兼容触发 |
| 收编 | `defaultNavigation` 中静态写死的 `view.*` / `panels.*`                                                           | **自动派生**     | 改由插件注册表与 `resolveRailKeyTips` 动态生成，插件启停实时同步         |
| 保留 | `⌘⇧K`（快捷命令）、`⌘;`（快速切会话）、`⌘⇧\`（右栏全屏）、`⌥⇧W`（关右栏）、`⌘⇧\``（终端全屏）                    | **保留一击直达** | 高频动作在打字/终端内无需先按 Leader，1 击即达                           |
| 保留 | `defaultEditorBindings*` 与 `editorVimOptions`                                                                   | **独立保留**     | 属于 Monaco 代码编辑域，与工作台导航完全解耦                             |
| 复用 | `ShortcutHost`、`createShortcutKeyGuard`、`scopeBlocked`、`ShortcutPreferences`、`resolveDesktopShortcutsBridge` | **完整复用**     | 延续现有 IME/连发守卫、弹窗屏蔽、持久化与 Electron 原生快捷键通道        |

---

## 3. 触发入口与 Leader 键树

### 3.1 触发方式（双入口设计）

| 入口                 | 按键                                                               | 适用焦点域                                                     | 行为                                                                      |
| -------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Leader 根菜单**    | `Space`                                                            | 仅普通工作区（且焦点**不在**原生交互控件上）                   | 打开底部 `which-key` 根菜单，左侧导航角标低亮提示                         |
| **直达导航跳转**     | `g`                                                                | 仅普通工作区（含普通按钮焦点，不含输入/编辑器/终端）           | 跳过一级菜单，直接进入 `g` 组并高亮左侧 Activity Rail 原地角标 + 名称胶囊 |
| **全局任意位置呼出** | `⌥⇧G` / `Alt+Shift+G`（命令 ID：`rail.quickJump`，同时兼容 `⌘⇧;`） | **全部焦点域**（含输入框、Monaco、终端、`<webview>`/`iframe`） | 直接唤出导航 KeyTips；再次按下或按 `Esc` 取消并精确还原原焦点             |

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
├── i  Insert · 直达聊天输入框（非输入态亦可直接按 i）
└── f  Follow · 智能实时 Hint 模式（非输入态冒泡触发 f，或任意视图 Space f 强制唤起）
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

| `ActivityRailPluginEntry.kind` | 执行行为                                                                                   | 跨视图一致性保障                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `main-view`                    | 切换主路由（`onSelectNav` / `onSelectPluginView`）                                         | 若当前右侧面板处于全屏态，自动退出全屏以展示目标主视图                                           |
| `right-panel`                  | 展开 / 收起对应右侧面板（`onToggleToolPanel`）                                             | 若当前在工单/扩展/设置等非对话主视图，**先切回对话工作区再展开目标面板**，防止“面板开了却看不见” |
| `plugin-surface`               | 复用 `pluginSurfaceRegistry`（未打开则打开并激活，已打开且聚焦则关闭，已打开未聚焦则聚焦） | 与鼠标点击 `ActivityRail` 按钮保持 100% 一致                                                     |

---

## 5. 焦点域隔离与全链路防误触守卫

在 `frontend/src/features/shortcuts/shortcut-interaction.ts` 中扩展统一的焦点域识别函数 `resolveShortcutFocusZone(target)`，并与 `isImeComposingKeyEvent`、`scopeBlocked` 统一收口：

| 焦点域                                 | 判定规则                                                                           |                单键 `Space`                |              单键 `g` / `i` / `/`              |                 全局 `⌥⇧G` / `⌘⇧;`                 | `Esc` 行为                                  |
| -------------------------------------- | ---------------------------------------------------------------------------------- | :----------------------------------------: | :--------------------------------------------: | :------------------------------------------------: | ------------------------------------------- |
| **1. 普通工作区**                      | `body` 或非交互容器                                                                |             唤出 Leader 根菜单             |                    直接触发                    |                  唤出导航 KeyTips                  | 若 Leader 打开则取消并还原焦点              |
| **2. 原生交互控件**                    | `button`、`a`、`summary`、`[role="tab"\|"radio"\|"checkbox"\|"switch"]`            |     **放行**（保留原生点击/切换语义）      |                    允许触发                    |                  唤出导航 KeyTips                  | 若 Leader 打开则取消并还原焦点              |
| **3. 输入框与 IME**                    | `INPUT`、`TEXTAREA`、`SELECT`、`isContentEditable`、或 `isImeComposingKeyEvent(e)` |                  **放行**                  |                    **放行**                    |         唤出导航 KeyTips（IME 组合态除外）         | 聊天输入框内无打开弹窗/补全时失焦回到工作区 |
| **4. 嵌套编辑器与终端**                | `.monaco-editor`、`.xterm` / 终端容器                                              |               **100% 透传**                |                 **100% 透传**                  |                  唤出导航 KeyTips                  | **100% 透传**给 Monaco Vim / `nvim`         |
| **5. 外部沙箱插件 `iframe`（Tier 1）** | 经 `/plugin-assets` 加载的外部插件文档                                             | 经 **Plugin Shell Runtime** 气泡透传给宿主 | 经独立 Shell Channel 透传（含沙箱内 `f` Hint） |  透传给宿主并 `iframe.blur()` + `window.focus()`   | 取消宿主 Leader 后自动还原焦点回原 `iframe` |
| **6. 浏览器 `<webview>`**              | 外部网页文档                                                                       |                外部自行处理                |                  外部自行处理                  | 通过 Electron `resolveDesktopShortcutsBridge` 触发 | 外部自行处理                                |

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
2. **右侧浮动名称胶囊（Portal 防裁剪，PR #173 去重）**：
   - 键帽角标已原地展示在图标右下角，右侧浮动胶囊 `.rail-keytip-pill` 仅显示语义名称（不再重复渲染第二个 `<kbd>`），保持视觉克制；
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

| 层级           | 文件路径                                                               | 职责                                                                          |
| -------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Shared         | `shared/plugins/types.ts`、`shared/plugins/manifests/*.ts`             | 为 `contributes.rail` 增加可选 `quickKey` 并为内置插件标注助记键              |
| Shared         | `shared/shortcuts/types.ts`、`defaults.ts`、`validation.ts`            | 注册 `rail.quickJump`（`Alt+Shift+KeyG`）及可选 `singleKeyLeaderEnabled` 字段 |
| Shared         | `shared/i18n/catalogs/shortcuts.ts`                                    | 中英双语 `which-key` 分组标题、提示文案与设置开关文案                         |
| Frontend Model | `frontend/src/features/shortcuts/rail-keytips.ts` + `.test.ts`         | 纯函数 `resolveRailKeyTips`（两轮零冲突分配、禁用态过滤、回退池）             |
| Frontend Guard | `frontend/src/features/shortcuts/shortcut-interaction.ts` + `.test.ts` | 4 大焦点域识别、`Space` 原生控件保护、系统修饰键放行                          |
| Frontend UI    | `frontend/src/features/shortcuts/which-key-bar.tsx`                    | 底部极薄 `which-key` 引导条（纯展示 + 点击回调）                              |
| Frontend UI    | `frontend/src/features/shortcuts/rail-keytip-layer.tsx`                | Portal 浮动「`[键] 名称`」胶囊层 + 滚动/缩放坐标同步                          |
| Frontend Host  | `frontend/src/features/shortcuts/shortcut-host.tsx`                    | 升级替换原居中导航弹窗为 Leader 状态机，复用守卫与桌面桥                      |
| Frontend Rail  | `frontend/src/app/workspace/activity-rail.tsx`、`activity-rail.css`    | 接入原地角标渲染与 `data-rail-id` 坐标锚点                                    |

### 8.2 验收标准

1. **TDD 单测**：覆盖 `resolveRailKeyTips` 分配与冲突回退、4 大焦点域与 `Space` 控件保护、IME 组合态、系统修饰键自动取消、全作用域零冲突校验。
2. **代码门禁**：`npm run format:check`、`npx tsc --noEmit -p frontend/tsconfig.json`、`npm run check:lint`（0 warnings / 0 errors）、`npm run check:i18n`、`npm run check:headers -- --base origin/main`。
3. **真实 DOM 视觉验收**：无头 Chromium 截取 Light（`classic`）与 Dark（`midnight`）双主题下「`Space` 根菜单」「`g` 导航 KeyTips 展开」「Rail 滚动时胶囊不溢出裁剪」实机截图自查。
4. **独立复审**：合入前由独立 `independent-code-review` 子代理全文件复审通过。

---

## 9. 智能实时 Hint 模式（`f` / `Space f`，L3 扩展规范）

> **定位**：补齐「插件内部长尾控件」的键盘可达性。与 PR #167/#168 的跨插件导航互补，形成 **L1 全局调度 + L2 插件高频修饰键 + L3 实时 Hint** 的三层体系。

### 9.1 三层分工（80/20 法则）

| 层级                      | 触发方式                                                      | 负责范围                                            | 维护成本                               |
| ------------------------- | ------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------- |
| **L1 全局调度（已合并）** | `Space` Leader / `g` Rail KeyTips / `⌥⇧G`                     | 跨插件切换、面板显隐、会话与窗口操作                | 极低（壳层统一维护）                   |
| **L2 插件高频动作**       | 显式修饰键（如 `Ctrl/Cmd+Enter`、`Ctrl/Cmd+S`、`Ctrl/Cmd+K`） | 每个插件最核心的 2–4 个闭眼操作                     | 低（天然不冲突）                       |
| **L3 实时 Hint（本节）**  | `f`（冒泡兜底）或 `Space f`（强制唤起）                       | 同源 DOM 插件内所有 Tab、按钮、开关、输入框、树节点 | **零**（运行时扫描，改 UI 无需改绑定） |

### 9.2 触发入口与事件阶段兼容

- **冒泡阶段 `f`**：沿用 PR #168 的双阶段事件模型，`f`（要求 `!event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey` 且焦点不在输入/编辑器/终端域、非 IME 组合态、非 `repeat`）挂载在**冒泡阶段**并检查 `!event.defaultPrevented`。在 Git Commit Detail 等已消费 `f`（Diff 全屏）的局部视图中，局部快捷键永远优先；在 API Studio、Chat、Tickets 等未消费 `f` 的视图里自动拉起 Hint。
- **Leader 强制入口 `Space f`**：在 `Space` 根菜单中注册 `f`，任意未处于模态/录制屏蔽态的视图均可显式唤起。
- **开关联动**：受现有 `singleKeyLeaderEnabled`（以及全局 `preferences.enabled`）统一控制，关闭后自动静默。

### 9.3 目标扫描规则与物理边界

1. **标准语义选择器 + 显式逃生舱**（禁止全屏跑 `getComputedStyle(el).cursor === 'pointer'`，避免强制样式重算卡顿与父容器重叠）：
   - `button`、`a[href]`、`input`、`textarea`、`[role="button"]`、`[role="tab"]`、`[role="switch"]`、`[role="menuitem"]`、`[role="treeitem"]`、`[role="combobox"]`、`[tabindex]:not([tabindex="-1"])`、`[data-hint-target]`。
2. **剔除与跳过条件**：
   - 默认跳过 `.activity-rail`（已由 `g` Rail KeyTips 覆盖）以及 Hint / Leader 自身浮层；
   - 跳过 `disabled` / `aria-disabled="true"` / 不可见（`display: none`、`visibility: hidden`、`opacity: 0`） / 视口外元素；
   - 跳过宽高 `< 14px` 的微小图标或完全被遮挡重叠的目标；
   - **跨边界黑盒静默放行**：焦点位于 `<iframe>`、`<webview>`、`.xterm` 或 `.monaco-editor` 内时不强行侵入。

### 9.4 语义与区域权重排序（防「密集列表吃光黄金键」）

以 API Studio 等「侧栏 25+ 树节点 + 主工作区高价值表单/Tab」界面为基准，纯函数按权重降序分配键位：

- **高权重（优先分配 1 键黄金位）**：
  - 主工作区（`main` / 主内容面板）的输入框（URL 栏等）、核心主按钮（如 `发送` / `保存`）、模式与请求子 Tab（`[role="tab"]`）、核心开关（`[role="switch"]`）与主操作按钮（如 `复制 cURL`）；
  - 顶栏高频入口（全局搜索、导入、环境切换）。
- **低权重（统一降权至 2 键扩展池）**：
  - 侧边栏密集目录与接口树节点（`[role="treeitem"]`、树列表按钮）及低频次级状态栏按钮。
- **可选显式微调**：支持可选的 `data-hint-zone` / `data-hint-weight` 属性作为插件作者的微调提示，但不做强要求。

### 9.5 前缀无冲突键池分配算法

- **单键黄金池（`SINGLE_KEY_PRIORITY`）**：home-row 优先顺序（如 `a s d j k l e w r u i o c v n m q g h p`），专供高权重目标使用。
- **双键扩展前缀池（`TREE_PREFIX_KEYS`）**：预留独立前缀字符（如 `t z x b y`），**与单键池严格互斥**，与 `HOME_KEYS` 组合生成 `ts`、`ta`、`zd` 等双字母标签。
- **前缀无冲突不变量**：任何已分配标签都不会成为另一标签的前缀，确保用户输入完整标签的瞬间即可精确命中，无需再按 `Enter`。
- **实时前缀过滤**：每输入 1 个字母立即刷新——未匹配徽章淡出（如 `opacity: 0.14`），匹配徽章高亮剩余字符与已输入字符；支持 `Backspace` 回删前缀、`Esc` 退出；无匹配时轻提示并关闭。

### 9.6 命中动作分化与状态自愈

- **动作分化**：
  - 命中 `INPUT` / `TEXTAREA` / `contentEditable` → 调用 `.focus()`（文本输入框按需 `.select()`）；
  - 命中按钮、Tab、开关、树节点或 Radix 触发器 → 调用 `.click()`；
  - 命中后对目标元素施加短暂视觉高亮反馈，并立即销毁 Hint 层。
- **状态自愈**：Hint 激活期间一旦发生任意 `scroll`、`resize`、`blur` 或按下 `Meta` / `Control` / `Alt` 组合键，立刻关闭徽章层并放行事件，避免标签漂浮错位或吞掉系统快捷键。

### 9.7 Portal 渲染、Z-Index 与无障碍

- **Portal 防裁剪**：使用 `createPortal(..., document.body)` 渲染非交互 `<span>` 徽章（`pointer-events: none`、`aria-hidden="true"`），坐标基于 `getBoundingClientRect()`。
- **层级**：Hint 徽章层与顶部前缀 HUD 位于 `.which-key-bar-anchor`（`74`）/ `.rail-keytip-layer`（`75`）之上，确保全屏终端/覆盖层场景下不遮挡。
- **主题与动效**：严格使用 `--ui-*` 语义令牌（兼容 Light / Dark 双主题并保证高对比度），遵守 `@media (prefers-reduced-motion: reduce)`。

### 9.8 模块拆分与验收标准

| 层级             | 建议路径                                                       | 职责                                                              |
| ---------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| Pure Logic       | `frontend/src/features/shortcuts/hint-scanner.ts` + `.test.ts` | DOM 语义扫描、权重评分、无前缀冲突单/双键分配、前缀过滤           |
| Portal UI        | `frontend/src/features/shortcuts/hint-layer.tsx`               | 非交互 Portal 徽章层、前缀 HUD、高对比度 `--ui-*` 样式            |
| Host Integration | `frontend/src/features/shortcuts/shortcut-host.tsx`            | 冒泡 `f` 与 `Space f` 接入、状态自愈（scroll/resize/blur/修饰键） |
| i18n             | `shared/i18n/catalogs/shortcuts.ts`                            | 中英双语 `Space f` 条目与 Hint HUD 文案                           |

验收要求：覆盖权重优先级、前缀无冲突不变量、`.activity-rail`/微图标/黑盒过滤与 Git `f` 冒泡让权的 TDD 单测；通过 `format:check`、`tsc`（root + frontend）、`check:lint`（0 warnings / 0 errors）、`check:i18n`、`check:headers` 与独立代码复审后合入。

---

## 10. 统一局部作用域引擎（`KeyScope`，已合入 PR #171）

为解决各业务面板各自 `window.addEventListener('keydown')` 导致优先级不可控、容易与全局 Leader / `f` Hint 互相抢键的问题，新增统一局部作用域栈：

- **纯调度内核**（`frontend/src/features/shortcuts/key-scope.ts` + `key-scope.test.ts`）：
  - 按 `priority` 降序 + 注册顺序 LIFO（后挂载优先）调度。
  - `ShortcutHost` 在冒泡阶段**先**调用 `dispatchKeyScopes(event)`，仅当无局部作用域消费且 `!event.defaultPrevented` 时，才落入全局单键 `f` / `Space` / `g` / `i` / `/`。
  - 已注册的 `KeyScope` 不受 `preferences.enabled` 影响，确保局部面板快捷键（如提交详情 `j`/`k`/`v`/`f`/`[`/`/`）始终可用。
- **React Hook 封装**（`frontend/src/features/shortcuts/use-key-scope.tsx`）：支持 `enabled`、`priority` 与 `when` 守卫，支持原地热更新绑定而不打乱 LIFO 栈序。
- **首批迁移落地**：`frontend/src/features/git/history/use-commit-detail-shortcuts.ts` 已迁移至 `useKeyScope`（`priority = 40`），因此在 Git 提交详情打开时，单键 `f` 稳定归属 Diff 全屏切换，用户可通过 `Space f` 强制唤起元素跳转 Hint。

---

## 11. 通用外部插件沙箱快捷键与 Hint 底座（Plugin Shell Runtime，已合入 PR #174–#176）

Atelier 的 Tier 1 外部插件（API Studio、Todo Kanban、Code Explorer IDE、Git Release Pilot、Task Runner、Project Memory、Notify Hub、Agent Guard 及未来所有第三方插件）运行在无同源权限的隔离沙箱 `iframe`（`sandbox="allow-scripts allow-forms"`）中。宿主 DOM 既收不到沙箱内键盘事件，也无法直接扫描沙箱内部元素。

为此建立了**零侵入、不放松沙箱安全边界**的通用底座：

### 11.1 架构与通道隔离

```text
GET /plugin-assets/:pluginId/:versionKey/:uiEntry (.html)
  └─ server/http/plugins/asset-route.ts
       └─ injectPluginShellRuntimeHtml()   (仅入口 HTML 幂等注入自包含 IIFE)
            │
            ▼ (沙箱 iframe 内部)
  Plugin Shell Runtime IIFE
    ├── 气泡阶段快捷键捕获（Space / g / i / / / Alt+Shift+G / Cmd+Shift+;）
    ├── 沙箱内同源 Hint 扫描器 + 隔离 Shadow DOM 徽章/HUD（f / Space f）
    └── 独立 MessageChannel: atelier:shell-runtime-init  (与业务 Bridge 完全隔离)
            │
            ▼ (宿主 React 壳层)
  shell-runtime-host.ts ←→ sandbox-frame.tsx ←→ plugin-shell-bridge.ts ←→ ShortcutHost
```

- **双通道严格隔离**：业务通道 `atelier:plugin-init`（`bridge-host.ts`）与壳层通道 `atelier:shell-runtime-init`（`shell-runtime-host.ts`）各自持有独立 `MessageChannel`，互不污染消息空间与权限边界。
- **协议强校验**：`shared/plugins/shell-runtime-protocol.ts` 定义了宿主与沙箱的双向消息类型及 `shellRuntimeClientMessageSchema` Zod 校验，拒绝非法 action 或未白名单字段。
- **零插件改动 & 安全边界不变**：注入仅在 `GET` 请求且命中 `manifest.uiEntry` 的 `.html` 入口文件时于 `</body>` 前插入 `<script data-atelier-shell-runtime="1">...</script>`（幂等防重复）；不修改 `sandbox` 属性，不放宽 CSP。

### 11.2 沙箱内运行时的核心机制

1. **气泡阶段透传与防误触**：
   - 在冒泡阶段监听 `keydown`，自动跳过 `defaultPrevented`、IME 组合态、`repeat`、输入/编辑态（`INPUT`、`TEXTAREA`、`SELECT`、`contentEditable`、`.monaco-editor`、`.xterm`）以及打开中的弹窗/菜单；`Space` 额外跳过原生按钮/链接/Tab/开关。
   - 插件自身的组合键（如 API Studio 的 `Ctrl+K`）完全不受影响。
2. **焦点跨边界闭环**：
   - 宿主收到 `shortcut.trigger` 时，`sandbox-frame.tsx` 先显式调用 `iframe.blur()`（当 `document.activeElement === iframe`）再调用 `window.focus()`，把键盘焦点平滑拉回宿主 `ShortcutHost`，并记录 `sourceIframe` 为 `origin`。
   - 用户按 `Esc` 取消 Leader 菜单时，`ShortcutHost` 自动将焦点归还给原插件 `iframe`。
3. **沙箱内实时 Hint（`f` / `Space f`）**：
   - 复用与宿主 `hint-scanner.ts` 一致的语义选择器、祖先裁剪、中心点遮挡检测、权重打分与前缀无关单/双键池。
   - 徽章与顶部 HUD 渲染在 `open` 模式的 **Shadow DOM** 内，使用静态样式表 `STATIC_CSS` 配合 `shadowHost.style.setProperty(k, val)` 注入宿主实时同步的 `--ui-*` 主题变量（避免 CSS 字符串拼接风险），天然兼容 Light / Dark 双主题与中英双语 HUD。
   - 在宿主按 `Space f` 时，`plugin-shell-bridge.ts` 通过 `tryOpenVisiblePluginHint(origin.current)` 优先聚焦并唤起触发来源对应的可见插件 `iframe`；若当前无可见插件，则回退到宿主自身 `openHintMode()`。

---

## 12. 实际落地总览（PR 演进、文件清单与关键工程经验）

### 12.1 已合入 PR 演进脉络

| PR                 | 核心内容                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PR #167 / #168** | L1 统一 Vim Leader 状态机、`WhichKeyBar`、Activity Rail 原地 KeyTips、4 大焦点域隔离、`resolveRailKeyTips` 与设置项持久化                                 |
| **PR #171**        | L2 `KeyScope` 统一局部作用域栈（迁移 Git 提交详情快捷键）+ L3 智能实时 Hint 模式（`hint-scanner.ts`、`use-hint-mode.ts`、`hint-layer.tsx`）+ 交互原型验证 |
| **PR #172**        | 热修复：补齐 `shortcut-host.tsx` 导出引用、修正 `leader-menu-items.ts` 类型并抽离 `consumeKeyEvent`（满足 550 行架构门禁）                                |
| **PR #173**        | 视觉精简：移除 `.rail-keytip-pill` 内重复的 `<kbd>` 键帽角标与冗余样式                                                                                    |
| **PR #174**        | 通用 **Plugin Shell Runtime** 底座与独立 Shell Channel，零侵入覆盖全部外部沙箱插件的快捷键透传与沙箱内实时 Hint                                           |
| **PR #175**        | 修复全屏 `position: fixed` 面板（Git 工作区、全屏浏览器、方案面板等）在 `0px` 折叠 `<Panel id="inspector">` 内导致 Hint 目标被误裁剪为 0 的问题           |
| **PR #176**        | 修复 `shell-runtime-inject.ts` 内 `flashEl` 残留 `cssVal` 引用并补充 JS 编译回归测试；补齐键盘 `Space f` 传入 `origin.current`                            |

### 12.2 实际代码文件清单

| 层级                | 文件路径                                                                                                                                 | 实际职责                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Shared 协议**     | `shared/plugins/shell-runtime-protocol.ts`                                                                                               | 独立 Shell Channel 握手常量、双向消息类型与 Zod 校验                                                |
| **Shared 快捷键**   | `shared/shortcuts/types.ts`、`defaults.ts`、`validation.ts`                                                                              | `rail.quickJump`（`Alt+Shift+G`）、`singleKeyLeaderEnabled` 偏好与冲突校验                          |
| **Shared 国际化**   | `shared/i18n/catalogs/shortcuts.ts`                                                                                                      | 中英双语 `which-key`、Rail KeyTips、Hint HUD 与设置文案                                             |
| **Server 注入**     | `server/http/plugins/shell-runtime-inject.ts`、`asset-route.ts`                                                                          | 外部插件入口 HTML 幂等注入 IIFE（含沙箱内透传与 Shadow DOM Hint）                                   |
| **Frontend 宿主**   | `frontend/src/features/shortcuts/shortcut-host.tsx`、`leader-menu-items.ts`                                                              | 捕获/冒泡双阶段分发、Leader 状态机、聚焦还原与插件桥接接入                                          |
| **Frontend 作用域** | `frontend/src/features/shortcuts/key-scope.ts`、`use-key-scope.tsx`                                                                      | 优先级 + LIFO 局部快捷键作用域栈                                                                    |
| **Frontend Hint**   | `frontend/src/features/shortcuts/hint-scanner.ts`、`use-hint-mode.ts`、`hint-layer.tsx`                                                  | 语义扫描、`clipRectWithAncestors`、打分、无前缀冲突编码、Portal 徽章层                              |
| **Frontend 插件桥** | `frontend/src/features/shortcuts/plugin-shell-bridge.ts`、`frontend/src/app/plugins/external/shell-runtime-host.ts`、`sandbox-frame.tsx` | 多插件注册表、偏好/主题/文案同步、`iframe.blur()` 焦点接管与 `preferredIframe` 优先调度             |
| **Frontend UI**     | `frontend/src/features/shortcuts/which-key-bar.tsx`、`rail-keytip-layer.tsx`、`rail-keytips.ts`、`shortcuts.css`                         | 底部 `which-key` 条、去重后的 Portal 名称胶囊、两轮零冲突键位分配器                                 |
| **自动化测试**      | `frontend/src/features/shortcuts/*.test.ts`（47 项通过）、`tests/plugin-shell-runtime-inject.test.ts`（4 项通过）                        | 覆盖分配器、焦点域、KeyScope、Hint 扫描与全屏固定定位裁剪、多插件桥接、注入幂等与 IIFE 语法编译校验 |

### 12.3 关键工程坑点与长期护栏

1. **全屏 `position: fixed` 面板的祖先裁剪陷阱（PR #175）**：
   - `WorkspacePanels` 全屏展开右侧面板时，`.workspace-right-tool[data-expanded]` 使用 `position: fixed; inset: 0`，但其父 `<Panel id="inspector">` 会收缩至 `0px` 且带 `overflow: hidden`。
   - 裁剪算法必须遵守 CSS Containing Block 规范：不仅目标自身为 `fixed` 时要跳过中间 `overflow` 祖先，**遍历到任意 `position: fixed` 祖先之后**同样必须跳过其上方非包含块（无 `transform`/`filter`/`perspective`/`contain: paint|layout`）的 `overflow` 容器。宿主 `clipRectWithAncestors` 与沙箱 `clippedRect` 现已双端对齐并有单测守卫。
2. **注入字符串脚本的编译期盲区（PR #176）**：
   - 服务端注入的 IIFE 以模板字符串形式存在，TypeScript 无法静态检查内部标识符。现已在 `tests/plugin-shell-runtime-inject.test.ts` 中加入 `new Function(scriptBody)` 语法编译校验与残留符号断言，防止重构遗留运行时 `ReferenceError`。
3. **文件行数门禁（550 行软棘轮）**：
   - `shortcut-host.tsx` 当前控制在 547 行以内；后续新增逻辑应优先下沉至 `leader-menu-items.ts`、`use-hint-mode.ts` 或 `plugin-shell-bridge.ts`，保持协调壳层精简。
