# Batch 3A：显式会话删除与可恢复清理

状态：Linux 功能已验证，完整发行烟测待具备 Xvfb 后复跑。以 v23 / `dc70a96` 为基线。

## 问题与范围

旧删除在数据库提交前移除附件和 SDK 文件，异常会释放内存标记；因此中断可能让残缺会话仍能打开。固定定时目标在物理删除后已经被外键置空，旧回调查不到原目标。工作树、来源凭据和活引用不是同一种资源。删除由桌面发起，Node 运行时裁决并持久化；不改变 SDK 协议、Electron IPC、项目归属或工作树回收机制。

## 来源与取舍

- [SQLite 事务](https://www.sqlite.org/lang_transaction.html)、[外键](https://www.sqlite.org/foreignkeys.html)：复用已存在的 SQLite `IMMEDIATE` 短事务；外键检查存在性，不能封锁待删除对象，且 `SET NULL` 在删除时发生。
- [Kubernetes v1.32 `Store.Delete` / `updateForGracefulDeletionAndFinalizers`](https://github.com/kubernetes/kubernetes/blob/v1.32.0/staging/src/k8s.io/apiserver/pkg/registry/generic/registry/store.go)：先持久化删除标记，最后移除对象。Atelier 只需运行时单写者和静态装配的参与方，不采用通用 finalizer 控制器或取消删除。
- [Ceph v19.2.3 `Trash::remove` / `RemoveRequest`](https://github.com/ceph/ceph/blob/v19.2.3/src/librbd/trash/RemoveRequest.cc)：移除资源后才移除清理元数据；Atelier 自有文件不存在即成功，其他错误不清除待办、不恢复会话可见性。

## 协议与验证

追加 v24 固定迁移，删除操作与唯一成员记录分别保存重试状态与占用/完成回执。成员标记不依赖物理会话行；确认在同一写事务重算预览、检查活动操作、写标记、解除活引用和持久事件。应用文档读写、业务提交和历史回放遵守标记，清理仓储可查询标记后的私有清单。I/O 仅清理已验证的自有文件；外部仓库、工作树和快照不在删除范围。最后在同一事务完成会话及从属数据删除和完成回执。启动重试，无自动回放外部副作用。

验证 v23 副本和空库、重复确认、提交竞争、部分文件清理后重开、真实 SQLite 外键、读写隔离、Linux Electron 交互及安装件迁移。升级前保存一致的数据库及自有文件副本，回退必须使用升级前副本；旧程序不打开 v24。实际安装前需有可恢复备份。
