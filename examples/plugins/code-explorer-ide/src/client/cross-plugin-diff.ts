/**
 * @file 跨插件 Git Diff 命令委托与确定性降级辅助模块。
 * @implementation 通过宿主 sdk.commands.execute 调用 community.git-release-pilot:open-diff，严禁插件间直接 import；当目标插件未安装或未启用返回 unavailable 时给出清晰提示，不抛未捕获异常。
 * @updated 2026-12-20T20:28:00-08:00
 */
import type { PluginCommandExecuteResult, PluginToastOptions } from '@atelier/plugin-sdk';

export const GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND = 'community.git-release-pilot:open-diff';

export type ExecuteHostCommand = (
  qualifiedId: string,
  args?: unknown,
) => Promise<PluginCommandExecuteResult>;

export type NotifyHostToast = (options: PluginToastOptions) => void;

export interface OpenDiffDelegationOutcome {
  readonly ok: boolean;
  readonly reason?: 'unavailable' | 'error';
}

export async function executeOpenDiffDelegation(
  executeCommand: ExecuteHostCommand | undefined,
  notify: NotifyHostToast,
  filePath?: string,
): Promise<OpenDiffDelegationOutcome> {
  const normalizedPath = typeof filePath === 'string' ? filePath.trim() : '';
  const args = normalizedPath ? { path: normalizedPath } : {};

  if (!executeCommand) {
    notify({
      message: 'Git Diff requires the Git Release Pilot plugin to be enabled.',
      tone: 'info',
      durationMs: 3200,
    });
    return { ok: false, reason: 'unavailable' };
  }

  try {
    const result = await executeCommand(GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND, args);
    if (result.ok) {
      return { ok: true };
    }
    if (result.reason === 'unavailable') {
      notify({
        message: 'Git Diff requires the Git Release Pilot plugin to be enabled.',
        tone: 'info',
        durationMs: 3200,
      });
      return { ok: false, reason: 'unavailable' };
    }
    notify({
      message: result.message || 'Unable to open Git Diff.',
      tone: 'error',
      durationMs: 3200,
    });
    return { ok: false, reason: 'error' };
  } catch (err) {
    notify({
      message: err instanceof Error ? err.message : 'Unable to open Git Diff.',
      tone: 'error',
      durationMs: 3200,
    });
    return { ok: false, reason: 'error' };
  }
}
