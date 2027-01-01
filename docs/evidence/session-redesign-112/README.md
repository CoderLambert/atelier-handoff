# ATELIER-112 会话页验收

[Plane 主单](https://plane.localhost/atelier/projects/049de0fb-0006-41f1-974e-5b70baef2e9e/issues/c32d1a2c-63d7-4b22-b73b-7503b5aa76c3) · 分支 `workbench/session-redesign/feat/integration` · 2027-01-01 Linux x64

## 空间实测

以渲染视口的 CSS 像素为单位，默认缩放，读取 `.main .chat-conversation` 的 clientHeight。顶部和单行空草稿占用均包括外边距，正文仍为 15 px。短窗顶栏 44 px，输入区连同留白 68 px。附件、提示、多行输入和手动展开操作区时允许按需增高。

| 窗口        | 基线普通 | 基线 Git | 新普通 | 新执行右栏 | 新 Git | 目标下限 |
| ----------- | -------: | -------: | -----: | ---------: | -----: | -------: |
| 1280 × 640  |      428 |      392 |    528 |        528 |    528 |      528 |
| 1280 × 720  |      508 |      472 |    608 |        608 |    608 |      608 |
| 1366 × 768  |      556 |      556 |    656 |        656 |    656 |      656 |
| 1440 × 900  |      688 |      688 |    731 |        731 |    731 |      728 |
| 1920 × 1080 |      868 |      868 |    908 |        908 |    908 |      905 |

[基线](before.txt)取自原始主线 3464edc5 的隔离 Chromium，开发分支快进至 f60a5103 后做[浏览器复测](web.txt)与[桌面复测](electron.txt)。15 个组合的正文横向溢出均为零。A、C 的数表使用新会话和本地临时仓库，B 回放长回复、20 次工具调用与任务快照。另用同一回放核对 A、C 的实际阅读界面。320、460、720 px 为单独约束主栏的容器测试。

| 场景     | 浅色                               | 深色                                 |
| -------- | ---------------------------------- | ------------------------------------ |
| 日常对话 | [Classic](reading-classic.png)     | [Midnight](reading-midnight.png)     |
| 执行详情 | [Classic](execution-classic.png)   | [Midnight](execution-midnight.png)   |
| Git 并排 | [Classic](reading-git-classic.png) | [Midnight](reading-git-midnight.png) |

以上为隔离 Electron 窗口、回放会话和真实 Git 工作树。另有 1366 × 768 同尺寸 Chromium 空会话对照，含[普通改前](before-chat.png)、[普通改后](after-chat.png)、[并排改前](before-git.png)、[并排改后](after-git.png)。

## 入口与回归

| 旧入口或能力                             | 新位置与核对方式                                                                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 项目、置顶、搜索及会话状态               | 侧栏项目选择，日期分组去重。205、224、278 px 复测置顶、拖动、搜索、状态、焦点和长标题。                                                                                      |
| 分支、工作树、代理、分叉来源             | 顶栏或更多。Git 已展开时会话侧不重复给出分支选择器。工作树未就绪时警告仍随正文出现。                                                                                         |
| 上下文、费用、缓存、压缩                 | 顶栏用量入口，窄于 680 px 收入更多。无样本时不显示虚构比例，切换会话清理旧入口。                                                                                             |
| 任务、最近调用、文件、审批               | 执行详情展示当前或最新轮次。主栏总宽至少 960 px 且无其他停靠面板时使用右栏，其余使用弹层。区分本轮文件操作记录和实时工作树。全会话审批从更多或轨迹打开，待批及失败仍在流中。 |
| 脚本、快捷动作、代码工作台、插件         | 复用原命令和快捷键。固定脚本、顶栏、状态栏、输入工具栏插件在更多里保持实例。底部抽屉、独立工具和消息通知保留各自生命周期。独立会话控件验证两个宿主互不串状态。               |
| 输入、权限、模型、语音、增强、顾问、记忆 | 单行保留主操作，次要操作在输入框的更多中。保留隐藏文件选择器、键盘帮助、斜杠命令、附件、引用、错误、停止和排队。组件覆盖 IME、撤销、粘贴、失败、重试和长草稿。               |
| 消息操作与阅读位置                       | 保留复制、引用、分叉、回退、轮次导航和回到底部。验证连续工具的顺序、失败和审批边界、离底阅读、切换恢复及输入与消息左右对齐。                                                 |
| Git 与草稿                               | 实际仓库验证拖动、展开与恢复、提交询问、引用去重与移除、差异、跨项目保护、暂存及取消暂存。关闭 Git 后保留面板选择，测试释放临时项目时单独清理。                              |

## 验证范围

- 前端 168 项单测、32 项 Chromium 组件测试。独立审查后补齐 Git 权限传递、全会话审批、长标题与焦点归还、窄栏清理状态及用量入口移位。
- Chromium 6 项端到端用例，个人偏好跨项目和模型边界另开隔离运行时 1 项。该用例要求新数据根的偏好版本为 0，和会写入偏好的桌面测试同进程执行时会读到版本 4。
- Linux Electron 隔离运行 5 项端到端用例。任务规划脚本另用真实 SDK 和本地回环网关验收中英文任务、历史、禁用、模型覆盖、提示恢复和定向停止。切换英文后重载验证持久化语言。热切换时设置导航仍可能显示上一语言，未修改设置模块。
- 新增的长对话用例仅回放指定会话的 GET 快照，项目、文件、Git 查询和 UI 使用实际实现。失败及审批边界包含组件夹具。未调用付费模型，未测试物理麦克风、全部外部插件、系统安装版及其他操作系统。
- 本次无数据格式、执行协议或授权语义调整。需要回退时可整体还原本轮会话视图和样式，保留原有会话数据。

## 复测命令

```sh
npm run build:frontend && npm run build:plugins && npm run build:desktop
npm run check
npm run test:frontend -- features/chat/ app/sidebar/ app/workspace/ app/quick-actions/ app/plugins/slots/
npm run test:browser -- 'features/chat/' 'app/sidebar/' quick-action-launcher compact-controls session-controls
ATELIER_E2E_SKIP_BUILD=1 npm run test:e2e -- session-height git-history-workspace git-image-preview desktop/personal-memory memory-turn
ATELIER_E2E_SKIP_BUILD=1 npm run test:e2e -- plugins/project-memory/personal-memory
ATELIER_E2E_SKIP_BUILD=1 env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11 xvfb-run -a npm run test:e2e:desktop -- session-height git-history-workspace git-image-preview personal-memory
env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11 xvfb-run -a node --import tsx scripts/smoke/task-planning.mts
```
