/**
 * @file 集中管理桌面端 Chromium/Electron 渲染避坑开关（无 Electron 运行时依赖，便于单测）。
 * @implementation 处理 Linux Wayland Vulkan 冲突、GPU 瓦片光栅化掉块及 Chromium 137+ 软件 WebGL2 (SwiftShader) 兜底开关与环境变量逃生门。
 * @updated 2026-12-24T14:40:00+08:00
 */

export interface RenderingCommandLine {
  getSwitchValue(name: string): string;
  hasSwitch(name: string): boolean;
  appendSwitch(name: string, value?: string): void;
}

function appendDisabledFeatures(
  commandLine: RenderingCommandLine,
  features: readonly string[],
): void {
  const existing = commandLine
    .getSwitchValue('disable-features')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const merged = [...new Set([...existing, ...features])];
  if (merged.length > 0) {
    commandLine.appendSwitch('disable-features', merged.join(','));
  }
}

export function applyDesktopRenderingWorkarounds(
  commandLine: RenderingCommandLine,
  disableHardwareAcceleration: () => void,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): void {
  if (env.ATELIER_DISABLE_HARDWARE_ACCELERATION === '1') {
    disableHardwareAcceleration();
    return;
  }
  if (platform !== 'linux') return;

  // 1. On Linux Wayland, Chromium's WaylandSurfaceFactory rejects Vulkan (wayland_surface_factory.cc).
  // Respect explicit --ozone-platform=x11 even when WAYLAND_DISPLAY is present in the environment.
  const ozonePlatform = commandLine.getSwitchValue('ozone-platform');
  const onWayland =
    ozonePlatform === 'wayland' || (ozonePlatform !== 'x11' && Boolean(env.WAYLAND_DISPLAY));
  if (onWayland && env.ATELIER_ENABLE_VULKAN !== '1') {
    appendDisabledFeatures(commandLine, ['Vulkan', 'DefaultANGLEVulkan', 'VulkanFromANGLE']);
    if (!commandLine.hasSwitch('use-webgpu-adapter')) {
      commandLine.appendSwitch('use-webgpu-adapter', 'opengles');
    }
  }

  // 2. Independently verified on Linux Electron 45: even with Vulkan disabled cleanly on OpenGL/ANGLE,
  // GPU tile rasterization still drops tiles on large scroll containers with sticky bars (SettingsPage).
  // Keeping CPU Skia tile rasterization preserves GPU compositing, WebGL, and video acceleration.
  if (env.ATELIER_ENABLE_GPU_RASTERIZATION !== '1') {
    commandLine.appendSwitch('disable-gpu-rasterization');
  }

  // 3. Chromium 137+ removed automatic SwiftShader fallback for WebGL when hardware EGL fails or is
  // blocklisted (e.g. Linux Wayland + NVIDIA RTX 50-series hitting MESA-EGL dri2 screen failure).
  // Allowing SwiftShader fallback does not disable working hardware GPUs, and ensures xterm's
  // WebglAddon keeps fixed-cell glyph rendering instead of falling back to DOM CJK width drift.
  if (env.ATELIER_DISABLE_SWIFTSHADER_FALLBACK !== '1') {
    commandLine.appendSwitch('enable-unsafe-swiftshader');
  }
}
