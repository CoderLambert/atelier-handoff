/**
 * @file 查询诊断文件快照并按需复查语言服务证据。
 * @implementation 首次查询只核对磁盘摘要，复查独立按路径触发，禁止后台刷新替换确认基线。
 * @updated 2027-01-01T03:22:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { diagnosticFileResult } from '@shared/sessions/interop/diagnostic-handoff';
import { api } from '@/api/client';
import { handoffKeys } from './keys';

export function useDiagnosticFile(
  event: string,
  projectId: string,
  path: string,
  hash: Promise<string>,
  verify = false,
) {
  return useQuery({
    queryKey: handoffKeys.file(event, projectId, path, verify),
    enabled: !verify,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ projectId, path, ...(verify && { verify: '1' }) });
      const data = await api('/api/interop/diagnostic-handoff?' + params, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        schema: diagnosticFileResult,
      });
      if (data.path !== path || data.projectId !== projectId) throw new Error('DIAGNOSTIC_CHANGED');
      return { ...data, editorVersion: await hash };
    },
  });
}
