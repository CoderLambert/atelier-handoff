# Linux 用户级桌面一键更新

状态：实现完成，端到端切换待提交后验收。仅更新当前用户已有的解包式菜单安装，不更改系统包、正式发布、SDK 权限或模型配置。[任务看板](../../openspec/roadmaps/build-atelier-desktop/task-board.md) · [基线与切换受阻](../../openspec/roadmaps/build-atelier-desktop/task-logs/2026-11-29.md)

## 依据与选择

上一轮检查、构建并压两个归档约 81 秒，安装件冒烟约 9 秒；繁忙保护使独立切换服务退出，候选没有丢失，但旧聊天的任务卡不是切换回执。`scripts/linux/package.mts` 已在压缩前完成发行目录、资源清单和原生依赖验证，增加只交付目录的入口，不另造打包器。

- Electron [退出生命周期、单实例锁](https://www.electronjs.org/docs/latest/api/app)：正常用 `app.quit()`；单实例附加参数不是更新授权。复用 `desktop/host/runtime.mts` → `server/main.ts` 的私有退出预约及浏览器占用检查。外部进程不窥探数据库来猜「忙不忙」，也不向 renderer 或 HTTP 新开控制入口。
- [`electron/update-electron-app` 的 `src/index.ts`](https://github.com/electron/update-electron-app/blob/main/src/index.ts) 在下载完成后才交给 `quitAndInstall`，Linux 不在其支持路径。[`electron-builder` 的 `AppImageUpdater.ts`](https://github.com/electron-userland/electron-builder/blob/master/packages/electron-updater/src/AppImageUpdater.ts) 在目标旁暂存并原子 rename，启动失败不回退，且依赖单文件 AppImage。借鉴候选先验和同目录原子切换，不引入这两种面向网络发布的更新器。

## 本机边界与验证

开发命令只读选定源码，用户级更新器构建、隔离启动、记候选及切换结果；Electron main 和运行时裁决何时退出，接管、运行、队列派发或写入尚未收尾时保持旧窗口。Linux 打包实例只通过 profile 内用户私有 Unix socket 提供固定的状态与重启预约操作。保留现有菜单和本地凭据启动器。旧版没有此协议时提示正常退出，再用同一条命令复用通过验收的候选；不猜托盘菜单 ID，不强行结束旧进程。

以明确源码指纹、候选资源清单和隔离启动成功记录判定可复用。生产切换等待旧实例释放数据锁，在落盘后备份库，再同目录原子切换 `current`，从原入口重新打开。验证新宿主、SQLite 和原有数据；隔离运行、失败时保留旧版、忙时不退出、复用候选和正式归档不受影响分别验收。若新版启动不成功，不中止仍在运行的进程，不自动拿旧数据库覆盖新库；只有确认新版退出且 schema 兼容才回退。保留可读状态与备份，不把异步启动当作成功。

## 实现与验证（2026-11-29）

- 入口 `npm run desktop:update-local`：`scripts/linux/update-local.mts` 校验安装、菜单与数据路径，`--status` 读取回执；`local-update-build.mts` 从提交或显式文件集合冻结源码、组装候选并在隔离 profile/data 冷启动；`local-update-files.mts` 负责指纹、资源校验与原子切换；`local-update-apply.mts` 由 `systemd-run --user` 独立服务等待旧实例释放、备份、切换、启动并核对；`desktop/host/local-update.mts` 在 profile 私有 Unix socket 上只接受状态探测与重启预约；协议在 `shared/desktop-local-update.ts`。
- `npm run check` 通过。`tests/desktop-local-update.test.ts` 3 项通过：忙时延迟退出、候选校验和与原子替换、备份保留项目/会话/设置。
- 手工核对失败路径：缺少 `--data/--profile`、脏工作区、非用户私有安装目录均被拒绝且提示明确；`--status` 无回执时输出可读。
- 未完成：真实候选构建与端到端切换。当前改动未提交，命令按设计拒绝脏工作区；正在运行的 0.2.0 实例早于本协议，切换会停在 `deferred` 并提示正常退出。提交后在同一安装上执行并核对 `updated` 回执、新旧数据可读与备份。
