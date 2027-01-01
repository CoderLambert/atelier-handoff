# Codex 输入栏快捷选择

关联任务 ATELIER-165

## 问题与范围

调整模型、推理强度或权限时，已有 Codex 输入栏先打开引擎管理弹窗，再在「当前会话」中选择。频繁修改这些值需要反复打开弹窗。快捷入口显示下次提交的草稿值。正在运行的请求继续用提交时的快照。引擎切换沿用独立创建会话的流程。

## 查阅与取舍

参考库内 [shadcn 组件指南](../../.claude/skills/shadcn/SKILL.md)，现有 [工作台下拉菜单](../../frontend/src/components/ui/dropdown-menu.tsx) 封装 Radix UI DropdownMenu 2.2.1。其 RadioGroup 已用于 [输入栏记忆菜单](../../frontend/src/features/chat/composer/memory-pause-menu.tsx)，覆盖当前项、方向键与 Escape。已有 [模型选择器](../../frontend/src/features/chat/model-picker/model-picker.tsx) 用 Popover 承载搜索、多级列表和手工输入。Codex 只需列出已验证的模型和档位，采用对应的单选菜单。查阅 [Radix Dialog 焦点归还实现](https://github.com/radix-ui/primitives/blob/main/packages/react/dialog/src/dialog.tsx) 与 [Dropdown Menu 文档](https://www.radix-ui.com/primitives/docs/components/dropdown-menu)，菜单触发的弹窗按原按钮归还焦点。

## 决定

独立菜单显示引擎、模型、推理强度和权限。引擎菜单只为现有创建页选择初始引擎，用户在管理弹窗审阅并创建会话。管理按钮也可直接打开完整弹窗。快捷偏好和弹窗表单共用 Codex 草稿更新、模型能力校验及权限确认组件。快捷入口复用外部输入栏已按项目、会话和工作区核验的能力，检测异常时停用设置并可通过管理弹窗恢复。

预审重点为权限、焦点和状态归属。菜单只编辑当前草稿，权限升级经现有确认文案和动作处理。正在运行和已排队的提交都由原有不可变快照负责。前端复用现有查询和组件库，快捷操作不启动子进程或另开探测。

## 验证与回退

在独立 Chromium 夹具检查中英文、亮暗主题、窄栏、键盘和返回焦点。验证权限取消与确认、切换模型时移除不支持的强度、当前运行快照与下次提交的独立性，以及创建入口复用。若发现菜单影响草稿或焦点，可退回原管理入口，持久化字段和服务器契约沿用原值。
