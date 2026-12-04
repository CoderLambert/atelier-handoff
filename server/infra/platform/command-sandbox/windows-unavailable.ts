/**
 * @file 提供 Windows 及其他未实现沙盒平台的 fail-closed 占位后端。
 * @implementation 严格遵守安全红线，未提供进程与文件系统隔离时拒绝执行命令，不退回无限制 shell。
 * @updated 2026-12-04T19:45:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  CommandSandboxProvider,
  CommandSandboxRequest,
  CommandSandboxResult,
  SandboxCapabilities,
} from './types.js';

const UNAVAILABLE_MESSAGE = '当前平台未启用可用的受控命令沙盒隔离，首版不会退回无限制 shell。';

export const windowsUnavailableSandbox: CommandSandboxProvider = {
  backend: 'unavailable',

  capabilities(): SandboxCapabilities {
    return {
      backend: 'unavailable',
      available: false,
      networkIsolation: false,
      filesystemReadIsolation: false,
      filesystemWriteIsolation: false,
      reason: UNAVAILABLE_MESSAGE,
    };
  },

  resetCache(): void {
    // No cached probe state.
  },

  async runCommand(_request: CommandSandboxRequest): Promise<CommandSandboxResult> {
    throw new AppError('COMMANDS_UNAVAILABLE', UNAVAILABLE_MESSAGE, 409);
  },
};
