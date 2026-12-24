# Electron 开发踩坑经验

本文档沉淀 `atelier-handoff` 在桌面端（尤其是 Linux Electron 45 / Chromium 渲染与媒体子系统）真实遇到并验证过的典型问题、根因定位与工程解法，供后续桌面开发与评审复用。

---

## 1. Linux Electron 空白瓦片漏重绘与 Wayland Vulkan 冲突（两项独立问题，需同时处理）

### 现象

1. **启动报错**：Linux Wayland 会话下启动 Electron，控制台输出：
   `ERROR:ui/ozone/platform/wayland/gpu/wayland_surface_factory.cc:249] '--ozone-platform=wayland' is not compatible with Vulkan. Consider switching to '--ozone-platform=x11' or disabling Vulkan`
2. **页面空白块截断**：直接进入或切换到工作台设置页（`SettingsPage`）等带 `overflow-y: auto` 滚动容器与 `position: sticky` 子层的视图时，主内容区出现规则的水平/矩形纯色空白块（露出窗口 `backgroundColor` 底色），直接截断左侧导航与右侧表单；带 `position: sticky` 的底部栏（`.settings-save-bar`）仍正常显示，滚动鼠标滚轮或缩放窗口后空白区立刻恢复重绘。

### A/B 实测结论（重要：勿单独移除 `disable-gpu-rasterization`）

- **仅禁用 Wayland Vulkan**：启动日志里的 `wayland_surface_factory.cc` 报错完全消失，但**直接访问设置页依然复现空白瓦片截断**。
- **同时启用 `disable-gpu-rasterization`**：启动无 Vulkan 报错且设置页、切页、播报全链路稳定无空白瓦片；同时仍保留 GPU 合成、WebGL/3D 与视频加速。
- 结论：**Wayland + Vulkan 冲突**与 **Linux ANGLE/OpenGL 下的 GPU 瓦片光栅化（Skia GPU Rasterization）掉瓦片**是两个独立问题，Linux 主进程入口必须同时处理。

### 解决方案

1. **Electron 主进程组合防护**（`desktop/bootstrap/environment.mts` -> `configureDesktopRenderingWorkarounds`，必须在 `app.whenReady()` 之前执行）：
   - **Wayland 禁用 Vulkan**：检测到 Linux Wayland（`--ozone-platform=wayland` 或 `WAYLAND_DISPLAY`）时，合并追加 `--disable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE` 并设置 `--use-webgpu-adapter=opengles`。
   - **Linux 默认关闭 GPU 瓦片光栅化**：追加 `--disable-gpu-rasterization`，仅将 DOM 瓦片光栅化回退到稳定的多线程 CPU Skia，保留 GPU 合成、WebGL 与视频加速。
   - **排查与兜底环境变量**：
     - `ATELIER_ENABLE_VULKAN=1`：允许 Wayland 保持默认 Vulkan 探测（用于排查）；
     - `ATELIER_ENABLE_GPU_RASTERIZATION=1`：重新开启 GPU 瓦片光栅化（用于对照验证）；
     - `ATELIER_DISABLE_HARDWARE_ACCELERATION=1`：彻底关闭硬件加速（`app.disableHardwareAcceleration()`）兜底。
2. **精简高危合成层样式**：
   - 避免在随路由频繁挂载/卸载的常规卡片或控制条上滥用 `backdrop-filter: blur(...)`（如 `.tts-mini-bar` 已改为实色卡片底色 `var(--ui-card)`，见 `frontend/src/features/voice-tts/voice-tts.css`）。
3. **排障速查**：
   - 若遇到“规则矩形底色块截断页面、sticky 层可见、滚动即恢复”，优先按 GPU 瓦片/合成器问题排查，而非误判为 CSS 布局遮挡。
   - 若升级系统显卡/Mesa 驱动后复现，优先清理桌面 profile 目录下的 `GPUCache` 后重启。

---

## 2. Linux Electron 中 `HTMLAudioElement` 播放 `blob:` 音频报 `NotSupportedError`

### 现象

- TTS 服务端已正确返回数十万字节的合法 `audio/mpeg` 或 `audio/wav`（例如 24kHz 16-bit mono PCM WAV），但在 Linux Electron 渲染进程中通过 `new Audio(URL.createObjectURL(blob)).play()` 播放时，抛出：
  `NotSupportedError: Failed to load because no supported source was found.`
- 同应用内使用 Web Audio API（`AudioContext`）的提示音（`frontend/src/notifications/sound-chime.ts`）却可正常发声。

### 根因

- Electron 默认开源 Chromium 构建不包含专有 MP3 解码器（`proprietary_codecs`），且部分 Linux 桌面环境下 `<audio>` 媒体管线对 `blob:` URL / FFmpeg 解码器初始化存在兼容性差异。
- `AudioContext` 直接将 PCM 样本送入音频输出图，不依赖 `HTMLAudioElement` 媒体管线或专有解码器。

### 解决方案

1. **播放层增加 Web Audio API 降级与纯 TypeScript RIFF/WAVE PCM 解码器**（`frontend/src/features/voice-tts/web-audio-playback.ts`）：
   - 对标准 RIFF/WAVE（PCM16 / PCM8 / Float32）直接解析头部与样本并写入 `AudioContext.createBuffer(...)`，通过 `AudioBufferSourceNode` 播放，零 FFmpeg / `<audio>` / `blob:` 依赖。
   - 非 PCM 格式优先走 `AudioContext.decodeAudioData(...)`。
2. **自动降级与记忆策略**（`frontend/src/features/voice-tts/tts-player.ts`、`frontend/src/features/inspector/settings/voice-tts-card.tsx`）：
   - `HTMLAudioElement.play()` 抛 `NotSupportedError` 时直接复用已获取的 `Blob` 切入 Web Audio 播放，成功后在会话内记住偏好 Web Audio，后续分段跳过无效 `<audio>` 尝试。
   - 若上游返回压缩格式（如火山方舟 MP3）在当前环境仍不可解，自动以 `format: 'wav'` 重试一次走纯 TS PCM 解码。
3. **诊断可观测性**：服务端校验音频魔数与非空载荷，前端在全路径失败时附带 `[contentType, sizeB, magic:<hex>]`，便于第一时间区分是“上游返回异常载荷”还是“本地播放管线不兼容”。

---

## 3. Linux Wayland + NVIDIA 下 WebGL2 被禁用导致终端退回 DOM 渲染器、中文行浮窗边框错位

### 现象

- 在 Linux Wayland（如 Arch / Omarchy + Hyprland）+ NVIDIA 显卡（实测 RTX 5060 Ti `10de:2d04`）上运行 Electron 45（Chromium 156）：
  - 内置终端打开 LazyVim 等 TUI 时，含中文字符的行会使右侧浮窗（如 `which-key`）左边框 `│` 向左偏移，纯英文行与空行对齐。
  - DevTools 控制台可见：`[terminal] WebGL renderer unavailable, falling back to DOM renderer: Error: WebGL2 not supported`，`canvas.getContext('webgl2')` 与 `getContext('webgl')` 均为 `null`。

### 根因

1. Chromium GPU 沙箱下 GLVND 退回 Mesa EGL，对 NVIDIA PCI 设备输出 `MESA-EGL: warning: pci id for fd ... driver (null)` / `egl: failed to create dri2 screen`；即便加 `--disable-gpu-sandbox` 也会命中 `WebGL2 blocklisted`，再加 `--ignore-gpu-blocklist` 又在 Wayland 下触发 `eglCreateImage failed (0x3009)` 导致 GPU 进程崩溃退出。
2. Chromium 137+ 默认不再为 WebGL 自动启用 SwiftShader 软件回退，导致 GPU 初始化失败后 WebGL2 彻底不可用。
3. `@xterm/xterm@6` 仅支持 WebGL 或 DOM 渲染器（已移除 Canvas 渲染器）；退回 DOM 渲染器后，中文字体回退宽度与 `2 × JetBrainsMono cellWidth` 存在亚像素/微差累积，导致同一行后续 `<span>` 整体左移。

### 解决方案

- 在 `desktop/bootstrap/rendering-workarounds.mts`（由 `desktop/bootstrap/environment.mts` 在 `app.whenReady()` 前调用）中，Linux 默认追加 `--enable-unsafe-swiftshader`：
  - **不影响硬件 GPU 正常的机器**：Chromium 仍优先使用硬件 GPU，仅在硬件 EGL 失败或被黑名单拦截时允许 SwiftShader 兜底提供 WebGL2；
  - **保障终端固定网格对齐**：`@xterm/addon-webgl` 拿到 WebGL2 后按严格 `col × cellWidth` 纹理图集坐标绘制，中文全角字符严格占满 2 格，TUI 表格与浮窗边框笔直对齐；
  - **逃生门**：支持 `ATELIER_DISABLE_SWIFTSHADER_FALLBACK=1` 关闭该兜底。
- 同时修正了 `onWayland` 判定：显式传入 `--ozone-platform=x11` 时，即使环境变量中存在 `WAYLAND_DISPLAY` 也不再误判为 Wayland。
- **排障优先级提示**：若在 Arch / Omarchy 等滚动发行版上同时出现 Wayland 与 XWayland 均无法建立 NVIDIA GL 上下文，先执行 `nvidia-smi` 检查是否命中 `Driver/library version mismatch`（`pacman -Syu` 升级用户态驱动后未重启）；重启对齐内核模块后，Chromium 会自动优先使用真 NVIDIA 硬件 WebGL2，`--enable-unsafe-swiftshader` 不会抢占硬件加速。完整排查过程与诊断速查命令见 [终端开发与 WebGL2 踩坑全记录](./terminal-rendering-pitfalls.md)。
