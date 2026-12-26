/**
 * @file 定义分支编排工作台弹窗的共享类型与路径拆解纯辅助函数。
 * @implementation 供 use-branch-wave-state、use-branch-wave-actions 与各阶段子视图组件共享类型定义，避免循环依赖。
 * @updated 2026-12-26T02:45:00-06:00
 */
import type { ExecutorKind } from '@shared/branch-orchestration';
import type { DesktopBrowserBridge, DesktopBrowserState } from '@shared/desktop/browser';

export interface DraftWaveTask {
  readonly id: string;
  title: string;
  branchName: string;
  executor: ExecutorKind;
  exclusivePathsText: string;
  promptText: string;
}

export interface BranchWaveFocusTarget {
  readonly waveId: string;
  readonly taskId: string;
}

export interface BranchWaveDialogProps {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  onStatusChange?: (message: string | null) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  focusTarget?: BranchWaveFocusTarget | null;
  onFocusTargetHandled?: () => void;
  attentionCount?: number;
}

export function splitPaths(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function createInitialDraftTasks(): DraftWaveTask[] {
  return [
    {
      id: 'draft-1',
      title: '',
      branchName: 'feat/branch-1',
      executor: 'cloud-web',
      exclusivePathsText: '',
      promptText: '',
    },
  ];
}
