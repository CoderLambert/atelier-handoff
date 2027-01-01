# Git 文件变动中的图片预览

关联 [桌面日志](../../openspec/roadmaps/build-atelier-desktop/task-logs/2026-12-31.md) · git/image-preview/fix/file-changes · d0f90e40

## 问题与依据

本机未跟踪的 day.png（3360 × 2100，630442 字节）由 readFileDiff 交给 readProjectText，实测在 256 KiB 检查处返回 FILE_TOO_LARGE。小图也只会返回二进制标记。目标是显示变动层的真实版本，保留文本差异与文件历史。

- [Git ls-files](https://git-scm.com/docs/git-ls-files) 与 [ls-tree](https://git-scm.com/docs/git-ls-tree) 提供索引和提交的对象定位。复用 Git 现有普通文件、精确路径、大小与 cat-file 校验。
- [microsoft/vscode 1.96.0 GitFileSystemProvider](https://github.com/microsoft/vscode/blob/1.96.0/extensions/git/src/fileSystemProvider.ts) 的 stat、readFile 从仓库和版本读取字节，缺失时返回文件错误。[ImagePreview](https://github.com/microsoft/vscode/blob/1.96.0/extensions/media-preview/src/imagePreview/index.ts) 独立管理图片资源、缩放和释放。Atelier 已有 ProImagePreview，可直接复用。
- 检查 [image-size 2.4.0](https://www.npmjs.com/package/image-size/v/2.4.0) 发布包 dist/esm/lookup.js、detector.js、types/png.js 与 types/heif.js。imageSize 读取内存中的尺寸信息，对截断和不支持的格式抛错。使用独立锁定的无原生依赖版本。现有 buffer-image-size 是间接依赖，缺少所需的 AVIF 支持。浏览器 naturalWidth 要等解码后才可用。

## 选择与预审

在现有工作树鉴权后新增只读 file-image，调用共享的有界读取，返回二进制。按扩展和实际内容共同校验 PNG、JPEG、GIF、WebP、AVIF。SVG 保留源码差异。工作树、索引和 HEAD 分别按版本取值。普通 raw 接口只适合当前路径，直接复用会把已暂存版本显示成后续修改。文本上限维持 256 KiB。

预审覆盖授权、异常退出、并发和依赖。沿用项目路径及链接检查，Git 只接收受校验的路径和指定来源，禁止提交任意对象 ID。每张限制 20 MiB 和声明尺寸 3200 万像素，先核字节再解析头部。像素上限是预览预算，动画和解码器内存仍需实测。沿用客户端断开信号及 Git 子进程清理，文件句柄在 finally 释放。查询按项目、工作树、来源与路径隔离，离开预览即回收，查看器负责释放对象 URL。复用现有工具栏和文件管理器入口，无新增 IPC、进程或持久数据。

## 验证与回退

先复现原图超限，再以临时仓库和真实面板检查未跟踪、暂存后再修改、删除、受保护文件、超限、文本切换和双主题。用 Linux Electron 验证显示和内存，出现版本错配、访问范围扩大或解码异常时回退整组变更及依赖，恢复原有 Git 文本差异面板。
