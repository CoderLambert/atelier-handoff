/**
 * @file 调用服务端 AI 接口为脚本定时任务生成初始 Bash 草稿。
 * @implementation 封装 POST /api/schedules/script-draft 的标准化 TanStack Query mutation。
 * @updated 2026-12-02T07:25:00-06:00
 */
import { useMutation } from '@tanstack/react-query';
import type { GenerateScriptDraftInput, ScriptDraft } from '@shared/types';
import { api } from '@/api/client';

export function useGenerateScriptDraft() {
  return useMutation({
    mutationFn: async (input: GenerateScriptDraftInput) => {
      const result = await api<{ draft: ScriptDraft }>('/api/schedules/script-draft', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return result.draft;
    },
  });
}
