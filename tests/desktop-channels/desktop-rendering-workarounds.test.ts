/**
 * @file 验证 Linux 桌面端渲染避坑开关（Wayland Vulkan、GPU 光栅化与 WebGL2 SwiftShader 兜底）。
 * @implementation 通过内存版 CommandLine 适配器覆盖 Wayland/X11 判定、既有开关合并与环境变量逃生门。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDesktopRenderingWorkarounds,
  type RenderingCommandLine,
} from '../../desktop/bootstrap/rendering-workarounds.mjs';

function createFakeCommandLine(initial: Record<string, string | true> = {}) {
  const switches = new Map<string, string | true>(Object.entries(initial));
  let hardwareAccelerationDisabled = false;

  const commandLine: RenderingCommandLine = {
    getSwitchValue(name: string): string {
      const value = switches.get(name);
      return typeof value === 'string' ? value : '';
    },
    hasSwitch(name: string): boolean {
      return switches.has(name);
    },
    appendSwitch(name: string, value?: string): void {
      switches.set(name, value ?? true);
    },
  };

  return {
    commandLine,
    switches,
    disableHardwareAcceleration: () => {
      hardwareAccelerationDisabled = true;
    },
    isHardwareAccelerationDisabled: () => hardwareAccelerationDisabled,
  };
}

test('Linux Wayland defaults disable Vulkan, disable GPU rasterization, and allow SwiftShader WebGL fallback', () => {
  const fake = createFakeCommandLine({ 'disable-features': 'CustomFeature' });

  applyDesktopRenderingWorkarounds(
    fake.commandLine,
    fake.disableHardwareAcceleration,
    { WAYLAND_DISPLAY: 'wayland-1' },
    'linux',
  );

  assert.equal(fake.isHardwareAccelerationDisabled(), false);
  assert.equal(
    fake.switches.get('disable-features'),
    'CustomFeature,Vulkan,DefaultANGLEVulkan,VulkanFromANGLE',
  );
  assert.equal(fake.switches.get('use-webgpu-adapter'), 'opengles');
  assert.equal(fake.switches.get('disable-gpu-rasterization'), true);
  assert.equal(fake.switches.get('enable-unsafe-swiftshader'), true);
});

test('explicit --ozone-platform=x11 skips Wayland Vulkan workaround even when WAYLAND_DISPLAY is set', () => {
  const fake = createFakeCommandLine({ 'ozone-platform': 'x11' });

  applyDesktopRenderingWorkarounds(
    fake.commandLine,
    fake.disableHardwareAcceleration,
    { WAYLAND_DISPLAY: 'wayland-1' },
    'linux',
  );

  assert.equal(fake.switches.has('disable-features'), false);
  assert.equal(fake.switches.has('use-webgpu-adapter'), false);
  assert.equal(fake.switches.get('disable-gpu-rasterization'), true);
  assert.equal(fake.switches.get('enable-unsafe-swiftshader'), true);
});

test('environment escape hatches disable individual Linux workarounds cleanly', () => {
  const fake = createFakeCommandLine();

  applyDesktopRenderingWorkarounds(
    fake.commandLine,
    fake.disableHardwareAcceleration,
    {
      WAYLAND_DISPLAY: 'wayland-1',
      ATELIER_ENABLE_VULKAN: '1',
      ATELIER_ENABLE_GPU_RASTERIZATION: '1',
      ATELIER_DISABLE_SWIFTSHADER_FALLBACK: '1',
    },
    'linux',
  );

  assert.equal(fake.switches.size, 0);
});

test('ATELIER_DISABLE_HARDWARE_ACCELERATION short-circuits on every platform', () => {
  const fake = createFakeCommandLine();

  applyDesktopRenderingWorkarounds(
    fake.commandLine,
    fake.disableHardwareAcceleration,
    { ATELIER_DISABLE_HARDWARE_ACCELERATION: '1', WAYLAND_DISPLAY: 'wayland-1' },
    'linux',
  );

  assert.equal(fake.isHardwareAccelerationDisabled(), true);
  assert.equal(fake.switches.size, 0);
});

test('non-Linux platforms leave Chromium rendering flags untouched', () => {
  const fake = createFakeCommandLine();

  applyDesktopRenderingWorkarounds(
    fake.commandLine,
    fake.disableHardwareAcceleration,
    { WAYLAND_DISPLAY: 'wayland-1' },
    'darwin',
  );

  assert.equal(fake.isHardwareAccelerationDisabled(), false);
  assert.equal(fake.switches.size, 0);
});
