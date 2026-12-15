# Electron 开发踩坑经验

本文档沉淀 `atelier-handoff` 在桌面端（尤其是 Linux Electron 45 / Chromium 渲染与媒体子系统）真实遇到并验证过的典型问题、根因定位与工程解法，供后续桌面开发与评审复用。

---

## 1. Linux Electron 路由切换时 GPU 合成器瓦片（Compositor Tile）局部漏重绘

### 现象
- 在会话页开启 TTS 播放（底部渲染迷你播放条）后，切换到工作台设置页（`SettingsPage`）等新视图时，主内容区出现规则的水平/矩形纯色空白块（露出窗口 `backgroundColor` 底色），直接截断左侧导航与右侧表单。
- 带有 `position: sticky` 的底部栏（如 `.settings-save-bar`）仍正常显示；一旦滚动鼠标滚轮或缩放窗口，空白区域立刻恢复重绘。

### 根因
- 并非 DOM 布局或遮罩层问题，而是 **Linux 下 Chromium Viz 合成器的脏区（damage rect）局部漏重绘**。
- 当卸载的组件包含 `backdrop-filter: blur(...)` 合成通道（例如 `.tts-mini-bar`），且在同一帧切换 `React.lazy` 视图并挂载新的 `overflow-y: auto` 滚动容器与 `position: sticky` 子层时，Linux GPU 合成管线（X11 / Wayland + Mesa / Vulkan / GL）容易漏刷部分新瓦片；只有被单独提升为合成层的 `sticky` 元素或后续触发滚动/重排的瓦片会重新绘制。

### 解决方案
1. **避免在随路由频繁挂载/卸载的常规卡片或控制条上使用 `backdrop-filter: blur(...)`**：
   - 将 `.tts-mini-bar`（`frontend/src/features/voice-tts/voice-tts.css`）从半透明 `backdrop-filter: blur(8px)` 改为实色主题卡片底色 `background: var(--ui-card)` + 轻量阴影，消除卸载时的额外合成通道。
2. **仅在真正浮于滚动内容之上且确需毛玻璃视觉的控件上谨慎使用 `backdrop-filter`**，并在 Linux Electron 真机下验证视图切换、缩放与滚动重绘。
3. **排障速查**：若再次遇到“规则矩形底色块截断页面、sticky 层可见、滚动即恢复”，优先排查路由切换瞬间的 `backdrop-filter` / `will-change` / GPU 合成层卸载，而非误判为 CSS 布局遮挡；可用 `--disable-gpu-compositing` 快速交叉验证是否为合成器问题。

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
