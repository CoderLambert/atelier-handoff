/**
 * @file 按运行平台路由受控命令沙盒后端并导出统一调用入口。
 * @implementation Linux 路由至 bubblewrap，macOS 路由至 Seatbelt，Windows 及其他平台默认 fail-closed。
 * @updated 2026-12-04T19:45:00+08:00
 */
import { linuxBwrapSandbox } from './linux-bwrap.js';
import { macosSeatbeltSandbox } from './macos-seatbelt.js';
import {
  DEFAULT_COMMAND_MAX_OUTPUT_BYTES,
  DEFAULT_COMMAND_TIMEOUT_MS,
  collectSensitivePaths,
  type CommandSandboxProvider,
  type CommandSandboxRequest,
  type CommandSandboxResult,
  type MaskedPath,
  type SandboxCapabilities,
} from './types.js';
import { windowsUnavailableSandbox } from './windows-unavailable.js';

export function getCommandSandboxProvider(
  platform: NodeJS.Platform = process.platform,
): CommandSandboxProvider {
  if (platform === 'linux') return linuxBwrapSandbox;
  if (platform === 'darwin') return macosSeatbeltSandbox;
  return windowsUnavailableSandbox;
}

export function getCommandSandboxCapabilities(
  platform: NodeJS.Platform = process.platform,
): SandboxCapabilities {
  return getCommandSandboxProvider(platform).capabilities();
}

export function resetCommandSandboxCache(): void {
  linuxBwrapSandbox.resetCache();
  macosSeatbeltSandbox.resetCache();
  windowsUnavailableSandbox.resetCache();
}

export function runSandboxedCommand(
  request: CommandSandboxRequest,
  platform: NodeJS.Platform = process.platform,
): Promise<CommandSandboxResult> {
  return getCommandSandboxProvider(platform).runCommand(request);
}

export {
  DEFAULT_COMMAND_MAX_OUTPUT_BYTES,
  DEFAULT_COMMAND_TIMEOUT_MS,
  collectSensitivePaths,
  type CommandSandboxProvider,
  type CommandSandboxRequest,
  type CommandSandboxResult,
  type MaskedPath,
  type SandboxCapabilities,
};
