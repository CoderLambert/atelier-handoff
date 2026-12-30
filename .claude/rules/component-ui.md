---
paths:
  - 'frontend/src/**/*.tsx'
  - 'frontend/src/**/*.css'
  - 'frontend/src/components/**/*'
  - 'frontend/components.json'
  - 'packages/markdown/src/**/*.tsx'
  - 'packages/markdown/src/**/*.css'
---

# UI 组件设计与验收

## 设计基准

目标为中、大屏 PC 桌面工作台。以 1280×800 和 1440×900 检查主路径，宽屏用 1920×1080 检查内容是否过散。手机布局按明确的移动端需求另行安排。先阅读项目内 [shadcn 官方 Skill](../skills/shadcn/SKILL.md)，以 `frontend/components.json` 的 new-york、TypeScript、CSS variables、Lucide 和现有组件目录为准。新增控件先查官方组件及 variants，再判断是否需要特制原生交互。

## 组件放在哪里

| 范围               | 所有者与接口                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `components/ui/`   | 基础控件。沿用 shadcn、Radix、已有 `Button` 和 `Dialog`。以 `variant`、`size`、`disabled`、`aria-*` 等标准 props 表达状态。保持对业务、路由、Redux、API 和 Electron 的独立。 |
| `components/`      | 跨功能组合。已有消费者的文件预览等在此维护。通过类型化 props、slots 和动作回调复用。可控值与初始值二选一。                                                                   |
| `features/<领域>/` | 业务组件。接收展示数据和 `onOpen`、`onRemove`、`onApprove` 等语义动作。多步交互由同域的 `hooks/use-<用例>.ts` 管，网络操作由 `use-query/<领域>/` 提供。                      |
| `app/`             | 页面、窗口及工作区组合。负责布局、导航与焦点归还，通过业务 hook 连接数据。                                                                                                   |

设计新组件时先查现有封装及实际使用点。把业务语义变化的部分留作 props 或 children。多个互斥布尔值用联合类型或单一 `variant` 表达。公共组件保持稳定的可访问名称和事件语义。

## 视觉、排版与内容

- 使用[设计规范](../../frontend/DESIGN.md)的字体、字号、间距、表面、边框和颜色角色。新增 token 时从多个使用场景核对命名、对比度和状态。图标使用 Lucide 具名组件，控件设置图标尺寸，文字按钮用 `data-icon` 指明位置。
- 悬停、按下和焦点使用 CSS 反馈，工作区局部动效使用轻量 Motion 与系统减少动效偏好。原生 BrowserSlot 及其祖先、流式消息与焦点范围保持同步布局。
- 一个任务区优先一个主操作，其余按用途放到同一工具栏。文案只承载识别、操作、状态或恢复信息。状态使用文字或图标配合颜色。正文、代码和背景的对比度按普通文字至少 4.5:1 验收。
- 表单字段有可见 label、明确单位与错误关联；同一行的控件顶端对齐。列表项展示可识别名称、目标及必要状态。编辑器多条记录采用列表选择再编辑，草稿随记录保留。
- 以内容决定布局。主工作区随窗口扩展，正文设置舒适行宽，数据列表、代码和预览使用可用宽度。关联的列表与编辑面板可并列。用一层明确的标题、分组和主操作组织页面，避免卡片套卡片和重复提示。长文件名、URL、连续代码和表格在所属区域换行、截断或横向滚动；截断内容提供查看全文的方式。

## 交互组件的约定

- 弹窗组合 `DialogContent`、`DialogTitle`、`DialogDescription`、正文与操作区，优先使用现有触发/关闭组件。长内容在正文滚动，保存、取消和关闭可达。验证初始焦点、Tab 顺序、Esc、关闭后焦点返回；未保存和提交中行为要明确。
- **单一全局 Toast 与统一 `z-index` 语义层级**：所有轻提示通知（含工作区外壳 `useWorkspaceShellActions`、Git 看板 `useGitToast` 及插件通知）统一写入 `@components/ui/toast-store`（`hostToastStore`），由工作区根部唯一的 `HostToastViewport` 渲染，禁止业务模块另建 `fixed bottom-4 right-4` Toast 容器。所有浮层与全屏面板（`z-index >= 40`）统一使用 `tokens.css` 的语义层级变量（`--z-fullscreen` < `--z-dialog` < `--z-popover` < `--z-command*` < `--z-toast` < `--z-tooltip` < `--z-scrollbar`），`npm run check:ui` 已对宿主 CSS `z-index >= 40` 与 Tailwind `z-40`/`z-50`/`z-[>=40]` 做零容忍机械拦截。
- **统一 shadcn `Tooltip`（机械门禁零容忍）**：所有工具提示、截断文本全文预览与图标按钮说明必须使用 `@components/ui/tooltip`（`AppTooltip` / `Tooltip`）。`npm run check:ui` 机械拦截三类违规：① 禁止新增原生 HTML `title=`（`<iframe>` 除外）及 `<Button title=...>`（存量由 `scripts/checks/ui-tooltip-ratchet.json` 只减不增棘轮锁死，并由工作区根部 `GlobalTitleTooltipBridge` 兜底渲染）；② 禁止 CSS `::before` / `::after` 配合 `content: attr(aria-label|title|data-tooltip)` 手写伪元素提示；③ 禁止业务/插件自行手写 `role="tooltip"`（防止与全局接管层重叠出现双层提示框）。
- 点击附件名称打开预览，移除通过独立按钮。图标按钮使用 `type="button"` 和 `aria-label`。输入框保留 IME、粘贴和键盘提交；异步过程中防止重复提交并保全输入。
- 每个有远端数据的视图可演示加载、成功、空、失败重试及禁用状态。查询层拥有请求状态；组件从 hook 接收 `isPending`、错误、数据与重试动作。用 effect 同步两个状态副本前，先判断能否直接派生值。
- Electron 的原生网页层由宿主挂载。弹窗覆盖、窗口缩放、标签切换和隐藏时同步 BrowserSlot。需要人手接管的网站必须能实际输入和滚动。

## 插件与宿主通用 UI 复用规范（组件库优先）

- **通用能力下沉宿主组件库**：任何跨功能或插件需要的通用 UI 能力（如代码/JSON 语法高亮与格式化、结构树折叠、Diff 审阅、表单控件、徽章、弹窗、搜索栏、空态/错误态卡片等），必须优先在宿主共享组件库（`frontend/src/components/ui/` 与 `frontend/src/components/`）实现或增强，再经 `sdk.ui.components`（`AtelierHostUiPrimitives`）统一透出给所有 Tier 2 插件，禁止在单个插件内重复手写简陋实现。
- **插件内复用优先**：Tier 2 插件编写界面时，默认消费 `sdk.ui.components`（`CodeViewer`、`DiffBlock`、`Button`、`Badge`、`Input`、`Switch` 等）与宿主语义 CSS 变量（`--background`、`--foreground`、`--border`、`--muted`、`--ui-*`），插件局部样式仅负责领域布局与状态编排。
- **演进升级路径**：当新功能或新插件发现现有宿主原语能力不足（例如需要 JSON 结构树、多语言高亮或通用数据表）时，应直接升级宿主通用组件并保持向后兼容，使所有既有页面与插件一次受益。

## 合入标准

走一遍核心用户操作，在中屏和大屏 PC 检查主次操作、阅读行宽、留白、内容滚动和键盘焦点；涉及桌面原生层时再从真实 Electron 窗口验证。设计结果以用户可观察的行为和截图说明；若引用校验数值，记录实测条件。
