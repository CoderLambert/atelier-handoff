/**
 * @file 定义并行分支编排工作台的 React Query 缓存键工厂。
 * @implementation 供波次列表、波次详情、波次时间线、活跃摘要与各类变更 Hook 共享一致的缓存失效键。
 * @updated 2026-12-26T15:40:00+08:00
 */
import type { WaveTimelineCategory } from '@shared/branch-orchestration';

export interface BranchWaveTimelineFilterKey {
  readonly taskId?: string;
  readonly category?: WaveTimelineCategory;
  readonly beforeId?: number;
  readonly limit?: number;
}

export const branchWaveKeys = {
  all: ['branch-orchestration'] as const,
  list: (projectId: string) => ['branch-orchestration', 'waves', projectId] as const,
  activeSummary: (projectId: string) =>
    ['branch-orchestration', 'active-summary', projectId] as const,
  detail: (projectId: string, waveId: string) =>
    ['branch-orchestration', 'wave', projectId, waveId] as const,
  timelineRoot: (projectId: string, waveId: string) =>
    ['branch-orchestration', 'timeline', projectId, waveId] as const,
  timeline: (projectId: string, waveId: string, filter?: BranchWaveTimelineFilterKey) =>
    [
      'branch-orchestration',
      'timeline',
      projectId,
      waveId,
      filter?.taskId ?? '',
      filter?.category ?? '',
      filter?.beforeId ?? 0,
      filter?.limit ?? 50,
    ] as const,
};
