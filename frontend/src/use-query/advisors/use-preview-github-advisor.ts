/**
 * @file 拉取并瘦身转换单个 GitHub 顾问文件用于导入前预览。
 * @implementation 调用 POST /api/advisors/github/preview，返回标准 Markdown 与结构化解析结果。
 * @updated 2026-12-11T06:04:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import type { GithubAdvisorPreviewInput, GithubAdvisorPreviewResponse } from '@shared/advisors';
import { apiLegacy } from '@/api/client';

export function usePreviewGithubAdvisor() {
  return useMutation({
    mutationFn: (input: GithubAdvisorPreviewInput) =>
      apiLegacy<GithubAdvisorPreviewResponse>('/api/advisors/github/preview', {
        method: 'POST',
        body: input,
      }),
  });
}
