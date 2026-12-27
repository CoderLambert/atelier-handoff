/**
 * @file 组合分支编排工作台弹窗的全部业务操作处理器与云会话同步副作用。
 * @implementation 聚合生命周期、云任务与同步协调三个聚焦动作域 hook，保持原有返回值契约完全兼容。
 * @updated 2026-12-27T04:03:00-06:00
 */
import type { DesktopBrowserBridge, DesktopBrowserState } from '@shared/desktop/browser';
import type { BranchWaveState } from './use-branch-wave-state';
import { useWaveCloudActions } from './use-wave-cloud-actions';
import { useWaveLifecycleActions } from './use-wave-lifecycle-actions';
import { useWaveSyncActions } from './use-wave-sync-actions';

export interface UseBranchWaveActionsInput {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  onStatusChange?: (message: string | null) => void;
  waveState: BranchWaveState;
}

export function useBranchWaveActions({
  projectId,
  state,
  bridge,
  onStatusChange,
  waveState,
}: UseBranchWaveActionsInput) {
  const lifecycle = useWaveLifecycleActions({ projectId, bridge, waveState });
  const cloud = useWaveCloudActions({ projectId, state, bridge, onStatusChange, waveState });
  const sync = useWaveSyncActions({ waveState });

  return {
    ...lifecycle,
    ...cloud,
    ...sync,
  };
}

export type BranchWaveActions = ReturnType<typeof useBranchWaveActions>;
