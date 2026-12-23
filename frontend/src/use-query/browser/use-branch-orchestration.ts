/**
 * @file 提供并行分支编排工作台的 React Query 数据查询与变更 Hook。
 * @implementation 复用统一 api() 客户端与共享 Zod schema，支持波次列表、波次详情、创建/删除、Git Preflight 校验、任务状态切换与云端批量发射。
 * @updated 2026-12-23T01:40:00+08:00
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  branchWaveDetailSchema,
  branchWaveListResponseSchema,
  createWaveRequestSchema,
  gitPreflightResultSchema,
  launchWaveCloudTasksRequestSchema,
  launchWaveCloudTasksResponseSchema,
  updateTaskStatusRequestSchema,
  type BranchTaskStatus,
  type CreateWaveRequest,
  type LaunchWaveCloudTasksRequest,
} from '@shared/branch-orchestration';
import { api } from '@/api/client';

export const branchWaveKeys = {
  all: ['branch-orchestration'] as const,
  list: (projectId: string) => ['branch-orchestration', 'waves', projectId] as const,
  detail: (projectId: string, waveId: string) =>
    ['branch-orchestration', 'wave', projectId, waveId] as const,
};

const deleteWaveResponseSchema = z.strictObject({ deleted: z.boolean() });

export function useBranchWaves(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.list(projectId),
    enabled: Boolean(projectId) && enabled,
    queryFn: () =>
      api(`/api/branch-orchestration/waves?projectId=${encodeURIComponent(projectId)}`, {
        schema: branchWaveListResponseSchema,
      }),
  });
}

export function useBranchWaveDetail(projectId: string, waveId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: branchWaveKeys.detail(projectId, waveId ?? ''),
    enabled: Boolean(projectId) && Boolean(waveId) && enabled,
    queryFn: () =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId ?? '')}?projectId=${encodeURIComponent(projectId)}`,
        { schema: branchWaveDetailSchema },
      ),
  });
}

export function useCreateBranchWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateWaveRequest) =>
      api('/api/branch-orchestration/waves', {
        method: 'POST',
        body: createWaveRequestSchema.parse(payload),
        schema: branchWaveDetailSchema,
      }),
    onSuccess: (detail) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(branchWaveKeys.detail(projectId, detail.wave.id), detail);
    },
  });
}

export function useDeleteBranchWave(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'DELETE',
          schema: deleteWaveResponseSchema,
        },
      ),
    onSuccess: (_res, waveId) => {
      queryClient.removeQueries({ queryKey: branchWaveKeys.detail(projectId, waveId) });
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
    },
  });
}

export function usePreflightBranchWave(projectId: string) {
  return useMutation({
    mutationFn: (waveId: string) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/preflight?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          schema: gitPreflightResultSchema,
        },
      ),
  });
}

export function useUpdateBranchTaskStatus(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      waveId,
      taskId,
      status,
    }: {
      waveId: string;
      taskId: string;
      status: BranchTaskStatus;
    }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/tasks/${encodeURIComponent(taskId)}/status?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'PATCH',
          body: updateTaskStatusRequestSchema.parse({ status }),
          schema: branchWaveDetailSchema,
        },
      ),
    onSuccess: (detail) => {
      queryClient.setQueryData(branchWaveKeys.detail(projectId, detail.wave.id), detail);
    },
  });
}

export function useLaunchWaveCloudTasks(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ waveId, payload }: { waveId: string; payload: LaunchWaveCloudTasksRequest }) =>
      api(
        `/api/branch-orchestration/waves/${encodeURIComponent(waveId)}/launch-cloud?projectId=${encodeURIComponent(projectId)}`,
        {
          method: 'POST',
          body: launchWaveCloudTasksRequestSchema.parse(payload),
          schema: launchWaveCloudTasksResponseSchema,
        },
      ),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: branchWaveKeys.list(projectId) });
      queryClient.setQueryData(
        branchWaveKeys.detail(projectId, response.detail.wave.id),
        response.detail,
      );
    },
  });
}
