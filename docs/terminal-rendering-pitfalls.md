# 内置终端开发与 Linux Wayland / NVIDIA WebGL2 踩坑全记录

本文档完整记录 `atelier-handoff` 在升级内置终端（`@xterm/xterm@6` + `@xterm/addon-webgl` + `@xterm/addon-unicode11`）以流畅承载 LazyVim 等重型 TUI 过程中，在 **Omarchy（Arch Linux + Hyprland/Wayland）+ NVIDIA GeForce RTX 5060 Ti** 环境下遇到的全部问题、排查证据链、弯路复盘、工程兜底方案与最终验收结果。

相关代码提交（分支 `feat/editor-split-groups`）：

- `9275ae42` / `bddd7b50` / `72387c23`：终端主题、Nerd Font 字体栈、WebGL2 / Unicode 11 / WebLinks 集成与 `data-renderer` 诊断打点
- `39e60fbb`：Linux 桌面端渲染避坑模块化（`desktop/bootstrap/rendering-workarounds.mts`）与 `--enable-unsafe-swiftshader` 兜底

---

## 一、踩坑全过程复盘

### 阶段 1：浅色模式发白、配色失真与 Nerd Font 包冲突

#### 现象

1. 工作台处于浅色模式时，内置终端呈现刺眼的浅白底色，且默认 `minimumContrastRatio` 强制拉高对比度，破坏了 LazyVim（TokyoNight）的 24-bit TrueColor 配色与透明/高亮层次。
2. 在 Omarchy（Arch Linux）上执行 `sudo pacman -S --needed ttf-jetbrains-mono-nerd` 时触发包冲突：
   - `ttf-jetbrains-mono-nerd-3.5.1-2` 与系统预装的 `ttf-jetbrains-mono-nerd-basic-3.5.1-2` 冲突，且 `omarchy` 元包强依赖后者，无法直接替换。

#### 根因与解决

- **固定暗色终端表面**：在 `frontend/src/features/terminal/terminal-theme.ts` 中统一使用 TokyoNight `#1a1b26` 暗色表面，设置 `minimumContrastRatio: 1` 保留原始真彩色。
- **字体栈与布局参数**：将 `"JetBrainsMono Nerd Font Mono"` 置于 `TERMINAL_FONT_FAMILY` 首位，同时保持 `lineHeight: 1.0`、`letterSpacing: 0`、`50ms` resize 防抖；Omarchy 预装的 `ttf-jetbrains-mono-nerd-basic` 已包含常规图标与等宽字形，无需强行卸载替换。
- **前后端宽字符对齐**：前端与服务端 `@xterm/headless` 同步加载 `@xterm/addon-unicode11` 并启用 `unicode.activeVersion = '11'`，确保服务端 PTY 换行/列宽计算与前端一致。

---

### 阶段 2：配色正常，但中文行把 LazyVim `which-key` 浮窗左边框拉歪

#### 现象

- 更新后 LazyVim 整体配色和 Nerd Font 图标恢复正常，但右下角 `which-key` 浮窗的左边框 `│` 在**包含中文字符的行**上整体向左偏移，而纯英文行和空行的边框完全笔直。

#### 排查证据链（由表及里）

1. **确认实际渲染器**：在 DevTools Console 检查终端容器的 `data-renderer` 属性：
   ```js
   const el = document.querySelector('.terminal-client');
   console.log({
     renderer: el?.dataset.renderer,
     canvases: el?.querySelectorAll('canvas').length,
     domRows: el?.querySelectorAll('.xterm-rows > div').length,
   });
   // 输出: { renderer: 'dom', canvases: 0, domRows: 62 }
   ```
   控制台同时出现警告：`[terminal] WebGL renderer unavailable, falling back to DOM renderer: Error: WebGL2 not supported`。
2. **确认 WebGL 上下文状态**：
   ```js
   // 输出: { webgl2: false, webgl1: false, vendor: null, gpu: null }
   ```
   `@xterm/xterm@6` 已移除 Canvas 渲染器，只剩 WebGL 和 DOM 两种。退回 DOM 渲染器后，中文字体回退宽度与 `2 × JetBrainsMono cellWidth` 存在微差，DOM 按 `<span>` 顺序排布会累积偏差，导致同行后续的 `│` 边框左移；而 WebGL 渲染器按严格 `col × cellWidth` 网格绘制纹理图集，不会发生错位。
3. **检查进程参数（`ps -ef`）**：
   - GPU 进程无崩溃记录（`--gpu-recent-crash-count=0`），代码也未传 `--disable-gpu`；
   - 但 Chromium 自己往所有 renderer 进程注入了 `--disable-gpu-compositing`；
   - Chromium 137+（Electron 45 / Chromium 156）默认不再为 WebGL 自动启用 SwiftShader 软回退，因此 `webgl2` / `webgl1` 全部返回 `null`。
4. **绕开业务代码直连 Electron 最小复现**：
   - 直接运行最小脚本并开启 `--enable-logging=stderr`，抓到核心底层报错：
     ```text
     MESA-EGL: warning: pci id for fd 16: 10de:2d04, driver (null)
     MESA-EGL: warning: egl: failed to create dri2 screen
     ```
   - 同时发现 Omarchy 全局注入了 `ELECTRON_OZONE_PLATFORM_HINT=wayland`、`OZONE_PLATFORM=wayland`、`EGL_PLATFORM=wayland`。
5. **排查中的两个关键陷阱**：
   - **陷阱 A**：在 `app.whenReady()` 里同步调用 `app.getGPUFeatureStatus()`（即使先 `await app.getGPUInfo('complete')`）但未创建 `BrowserWindow` 时，会拿到初始化前的默认 `disabled_off`，容易误判。必须建一个隐藏 `BrowserWindow` 实测 `canvas.getContext('webgl2')`。
   - **陷阱 B**：`desktop/bootstrap/environment.mts` 原有 `onWayland` 判定为 `ozone === 'wayland' || Boolean(env.WAYLAND_DISPLAY)`，导致显式传 `--ozone-platform=x11` 时仍被当作 Wayland 处理。
6. **最小窗口 A/B 对比结果**：
   | 启动参数                                                                                    | 结果                          | 核心日志                                                                           |
   | ------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------- |
   | `--disable-gpu-sandbox`                                                                     | `webgl2: false`               | `ContextResult::kFatalFailure: WebGL2 blocklisted`                                 |
   | `--disable-gpu-sandbox --ignore-gpu-blocklist`                                              | `webgl2: false`               | Wayland 下 `eglCreateImage failed with 0x00003009`（GPU 进程崩溃退出）             |
   | 清理 Wayland 环境变量 + `--ozone-platform=x11 --disable-gpu-sandbox --ignore-gpu-blocklist` | `webgl2: false`               | `ANGLE Display::initialize error 12289: Could not create a backing OpenGL context` |
   | `--enable-unsafe-swiftshader`                                                               | `webgl2: true`（SwiftShader） | 终端切回 `renderer: 'webgl'`，`which-key` 边框立刻笔直对齐                         |

#### 工程兜底落地（`39e60fbb`）

- 抽取纯函数模块 `desktop/bootstrap/rendering-workarounds.mts`（便于单元测试，见 `tests/desktop-rendering-workarounds.test.ts`），由 `desktop/bootstrap/environment.mts` 委托调用：
  1. Linux 默认追加 `--enable-unsafe-swiftshader`，仅在硬件 EGL 失败或被黑名单拦截时允许 SwiftShader 兜底 WebGL2，**不影响硬件 GPU 正常的机器**；提供 `ATELIER_DISABLE_SWIFTSHADER_FALLBACK=1` 逃生门。
  2. 修正 `onWayland` 判定：显式传入 `--ozone-platform=x11` 时不再被 `WAYLAND_DISPLAY` 覆盖。

---

### 阶段 3：边框已对齐，但终端操作卡顿 -> 定位终极根因

#### 现象

- 启用 `--enable-unsafe-swiftshader` 后，中文表格与 `which-key` 浮窗边框完全笔直对齐，但高分辨率下在 LazyVim 中滚屏、按键明显发粘卡顿。
- 尝试 `--disable-gpu-sandbox --ignore-gpu-blocklist --disable-gpu-compositing` 后，`gpu` 变为 `ANGLE (Mesa, llvmpipe (LLVM 23.1.5 256 bits), OpenGL ES 3.2)`，虽比 SwiftShader 快，但本质仍为 CPU 软渲染，操作依旧发卡。
- 强制指定 `__EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json` 后 EGL 初始化失败，再次回退到 SwiftShader。

#### 终极根因定位

由于 **Wayland 和 XWayland 两条链路同时无法创建 NVIDIA OpenGL/EGL 上下文**，将排查下沉到宿主机驱动层，执行 `nvidia-smi` 一锤定音：

```text
Failed to initialize NVML: Driver/library version mismatch
NVML library version: 620.85
```

- **真实病因**：Arch / Omarchy 滚动更新（`pacman -Syu`）已将用户态 `nvidia-utils` 升级至 `620.85`，但当前运行中的 Linux 内核仍加载着旧版 `nvidia` 内核模块，导致用户态 `libEGL_nvidia.so` 与内核态版本不匹配；全系统所有进程的 NVIDIA OpenGL / EGL / Vulkan 上下文全部初始化失败，GLVND 只能回退 Mesa（`driver (null)`），最终一路触发 Electron 禁 GPU 合成 -> WebGL2 不可用 -> xterm 退回 DOM -> 中文边框错位 / 软渲染卡顿。

#### 最终解决与验收

1. **重启系统**，使新内核模块与用户态驱动一致：
   - `nvidia-smi`：`NVIDIA-SMI 620.85.02` / `KMD Version: 620.85.02` 完全一致；
   - Electron GPU 进程直接占用 RTX 5060 Ti 显存。
2. **免参数直接启动 `npm run desktop`**，DevTools 验证：
   ```json
   {
     "renderer": "webgl",
     "gpu": "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 5060 Ti/PCIe/SSE2, OpenGL ES 3.2)"
   }
   ```
3. **关键结论**：
   - 终端同时达到 **LazyVim 边框笔直对齐 + 真 RTX 5060 Ti 硬件满帧丝滑**；
   - 实测验证了 `--enable-unsafe-swiftshader` 兜底**完全不会抢占或降低正常环境的硬件 GPU 加速**：macOS / Windows 直接跳过，Linux 硬件正常时自动走真显卡，仅在驱动异常或无硬件 GPU 时兜底保底对齐。

---

## 二、后续排障速查清单（1 分钟定位）

以后在 Linux（尤其 Arch / Omarchy / Wayland / NVIDIA）遇到终端边框错位、掉帧或 WebGL 失效时，按以下顺序排查，避免走弯路：

### 1. 先在 DevTools Console 确认终端渲染器与实际 GPU

```js
(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  console.log({
    renderer: document.querySelector('.terminal-client')?.dataset.renderer,
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
  });
})();
```

- `renderer: 'webgl'` + `gpu` 含 `NVIDIA` / `AMD` / `Intel` -> **正常硬件加速**。
- `renderer: 'webgl'` + `gpu` 含 `SwiftShader` 或 `llvmpipe` -> **软渲染兜底**（边框对齐但高分屏可能卡顿），继续第 2 步查驱动。
- `renderer: 'dom'` -> **WebGL2 完全不可用**（会出现中文行边框漂移），继续第 2、3 步。

### 2. NVIDIA 机器第一时间查驱动与内核版本一致性

```bash
nvidia-smi && pacman -Q | grep -iE '^(nvidia|egl-wayland|egl-gbm|mesa|libglvnd)'
```

- 只要出现 `Driver/library version mismatch`，**不要折腾任何 Electron/Chromium 启动参数，直接重启系统**。

### 3. 需要剥离业务代码单独验证 Electron GPU/WebGL2 时

使用隐藏 `BrowserWindow` 实测 `getContext('webgl2')`（不要依赖无窗口时的同步 `app.getGPUFeatureStatus()`）：

```bash
cat <<'EOF' > /tmp/check-gpu.cjs
const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<canvas id="c"></canvas>');
  const res = await win.webContents.executeJavaScript(`(() => {
    const gl = document.getElementById('c').getContext('webgl2');
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      webgl2: !!gl,
      vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    };
  })()`);
  console.log('RESULT:', JSON.stringify(res));
  app.quit();
});
EOF
./node_modules/.bin/electron /tmp/check-gpu.cjs --enable-logging=stderr
rm -f /tmp/check-gpu.cjs
```
