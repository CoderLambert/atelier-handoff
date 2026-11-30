# 会话输入采用 Lexical，提交仍使用纯文本

## 范围

在 Atelier 项目会话和首条消息草稿中，`/` 展开锚定于输入框的分组菜单；方向键移动，Enter/Tab 选择，Esc 或点击外部关闭。只接入已有的操作；`/plan` 仍是独立的临时命令，不清除原草稿。用户选中的 Skill 在正文显示为 `/name` 行内标签，可以继续输入参数，由运行时在提交时按现有权限复核。侧边讨论继续不继承项目 Skill 或附件权限。

## 依据与取舍

- [Lexical Editor State](https://lexical.dev/docs/concepts/editor-state) 的编辑状态独立于 DOM 和 React；[Listeners](https://lexical.dev/docs/concepts/listeners) 区分文本变化和普通提交，并建议用 transform 避免 listener 内二次更新。本机发布的 DeepSeek Harness Web 0.2.2-rc.5 中，`dsh-client-ui-conversation/src/client/input/editor/runtime.ts` 使用 `createEditor`、`registerPlainText`、历史记录及自定义节点；`ComposerContentEditable.tsx` 将编辑器绑定到稳定 DOM；`dsh-client-ui-input-trigger/src/client/MenuView.tsx` 只订阅菜单状态，与正文 DOM 更新无关。复用其职责分离，不复制其 Cordis 插件契约。
- [shadcn Command 固定源码](https://github.com/shadcn-ui/ui/blob/f50887ae68d0fdcbfbe86b57be08af94a4c88a68/apps/v4/registry/new-york-v4/ui/command.tsx) 包装 cmdk 并由独立输入控件驱动；本用例必须由当前 Lexical 光标驱动，不移动焦点到独立搜索框。沿用 Atelier 的弹层、按钮和设计令牌，以列表框语义接上当前输入，不加 cmdk。继续使用 `textarea` 不能表达原子行内对象；HTML/通用富文本编辑模式则会改变纯文本粘贴及提交内容，均不选。
- 一个编辑器管理一个挂载的会话草稿。IME 期间不重设文档，不吞候选确认键。只向草稿层写文本变化；父级只订阅自己消费的非文本状态，菜单只订阅有效触发串，发送即时读取最新正文。普通输入、剪贴板纯文本和提交使用文本投影；不向 API 发送 Lexical JSON 或 HTML。引用、路径、附件保留现有结构化元数据；行内对象不替代服务端校验。无需改 SQLite 结构或 Electron IPC。

## 左侧展开入口与规划命令（11-30 复核）

`cb504a6` 移除了独立附件和项目上下文按钮，只在首个 `/` 的补全中保留 `/file` 和 `/context`。实测空输入中 `/file` 仍能触发 Chromium 文件选择；`/plan` 参数里的第二个 `/` 无法触发附件快捷动作，却会出现无结果列表。

DSH 0.2.2-rc.5 的 `dsh-client-ui-conversation/src/client/skeleton/InputBar.tsx` 把 `+` 放在权限之前，由 `onToggleCommandMenu` 聚焦正文、打开同一命令列表；附件仍由同一个隐藏文件控件接收。不恢复两个独立按钮，也不模拟输入 `/`（避免污染或替换已有草稿）。Atelier 使用一个显式展开状态复用补全菜单和附件操作；完整 `/plan` 的参数区不再自动打开不适用的命令补全。显式选择普通附件操作时回到原草稿；已开启的规划模式仍遵守附件限制，不改运行时权限、SDK 或 IPC。

`/plan` 保留现有 [CSS Custom Highlight](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) 范围，用主题前景和短下划线区分命令，不插入文本节点或胶囊，不影响输入法、选择、撤销及纯文本投影。

## 验证和回退

使用隔离数据根和真实 Linux Electron：两种语言的菜单、中文 IME、长文和流式会话的输入、纯文本与文件粘贴、草稿切换和恢复、行内引用/撤销、`/plan` 不覆盖草稿、Skill 选择后可输入参数并在发送时解析。检查重复击键不会触发工具栏/会话渲染或逐键网络请求。提交与草稿仍是既有格式，可恢复旧输入 UI 而不迁移保存数据。
