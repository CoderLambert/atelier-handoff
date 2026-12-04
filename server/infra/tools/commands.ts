/**
 * @file 在平台隔离沙盒中执行受控命令的统一门面。
 * @implementation 委托 server/infra/platform/command-sandbox 路由至 Linux bubblewrap 或 macOS Seatbelt，未启用隔离时 fail-closed 拒绝执行。
 * @updated 2026-12-04T19:45:00+08:00
 */
import { dirname } from 'node:path';
import {
  DEFAULT_COMMAND_MAX_OUTPUT_BYTES,
  DEFAULT_COMMAND_TIMEOUT_MS,
  collectSensitivePaths,
  getCommandSandboxCapabilities,
  runSandboxedCommand,
  type CommandSandboxResult,
  type SandboxCapabilities,
} from '../platform/command-sandbox/index.js';

export function commandsAvailable(): boolean {
  return getCommandSandboxCapabilities().available;
}

export function commandSandboxCapabilities(): SandboxCapabilities {
  return getCommandSandboxCapabilities();
}

export async function runCommand(
  root: string,
  command: string,
  signal: AbortSignal,
  beforeSpawn?: () => void,
): Promise<CommandSandboxResult> {
  return runSandboxedCommand({
    root,
    command,
    nodeRootDir: dirname(dirname(process.execPath)),
    maskedPaths: collectSensitivePaths(root),
    timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
    maxOutputBytes: DEFAULT_COMMAND_MAX_OUTPUT_BYTES,
    signal,
    beforeSpawn,
  });
}
