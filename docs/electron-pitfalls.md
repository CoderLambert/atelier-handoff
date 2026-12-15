# Electron 开发踩坑经验

本文档沉淀 `atelier-handoff` 在桌面端（尤其是 Linux Electron 45 / Chromium 渲染与媒体子系统）真实遇到并验证过的典型问题、根因定位与工程解法，供后续桌面开发与评审复用。

---

## 1. Linux Wayland 启动报 Vulkan 不兼容与 GPU 瓦片局部漏重绘

### 现象
- Linux Wayland 会话下启动 Electron，控制台输出：
  `ERROR:ui/ozone/platform/wayland/gpu/wayland_surface_factory.cc:249] '--ozone-platform=wayland' is not compatible with Vulkan. Consider switching to '--ozone-platform=x11' or disabling Vulkan`
- 进入或切换到工作台设置页（`SettingsPage`）等带 `overflow-y: auto` 滚动容器与 `position: sticky` 子层的视图时，主内容区出现规则的水平/矩形纯色空白块（露出窗口 `backgroundColor` 底色），直接截断左侧导航与右侧表单；带 `position: sticky` 的底部栏（`.settings-save-bar`）仍正常显示，滚动鼠标滚轮或缩放窗口后空白区立刻恢复重绘。

### 根因
- 并非 DOM 布局或遮罩层问题，而是 **Linux Wayland + Vulkan 不兼容叠加 Chromium GPU 瓦片光栅化（Skia GPU Rasterization）异常**。
- 仓库启动脚本在检测到 `WAYLAND_DISPLAY` 时会传 `--ozone-platform=wayland` 以保证原生缩放与中文 IME，而 Chromium 的 `WaylandSurfaceFactory` 不兼容 Vulkan；同时在 Linux 图形栈（X11 / Wayland + Mesa / NVIDIA / Intel + ANGLE / GL）下，首次挂载大面积 `overflow-y: auto` + `position: sticky` 滚动容器或卸载 `backdrop-filter` 合成层时，GPU 瓦片光栅化与脏区（damage rect）追踪容易漏刷部分瓦片。

### 解决方案
1. **Electron 主进程在 Linux Wayland 下显式关闭 Vulkan 并禁用 GPU 瓦片光栅化**（`desktop/bootstrap/environment.mts` -> `configureDesktopRenderingWorkarounds`）：
   - 在 `app.whenReady()` 之前，检测到 Linux Wayland（`--ozone-platform=wayland` 或 `WAYLAND_DISPLAY`）时：
     - 合并追加 `--disable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE`（不覆盖已有 `disable-features`）；
     - 追加 `--use-webgpu-adapter=opengles`，避免 WebGPU 探测 Vulkan 触发 `wayland_surface_factory.cc` 报错，同时保持 ANGLE/OpenGL 硬件合成、视频硬解与 WebGL 可用。
   - Linux 平台默认追加 `--disable-gpu-rasterization`，仅将 DOM 瓦片光栅化回退到稳定的多线程 CPU Skia，保留 GPU 合成与滚动流畅度。
   - 预留排查与兜底环境变量：
     - `ATELIER_ENABLE_VULKAN=1`：允许 Wayland 保持默认 Vulkan 探测（用于排查）；
     - `ATELIER_ENABLE_GPU_RASTERIZATION=1`：重新开启 GPU 瓦片光栅化（用于对比验证）；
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
