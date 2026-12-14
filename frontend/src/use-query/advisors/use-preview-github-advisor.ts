/**
 * @file 拉取并瘦身转换单个 GitHub 顾问文件用于导入前预览。
 * @implementation 调用 POST /api/advisors/github/preview，返回标准 Markdown 与结构化解析结果。
 * @updated 2026-12-14T05:20:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  githubAdvisorPreviewResponseSchema,
  type GithubAdvisorPreviewInput,
} from '@shared/advisors';
import { api } from '@/api/client';

export function usePreviewGithubAdvisor() {
  return useMutation({
    mutationFn: (input: GithubAdvisorPreviewInput) =>
      api('/api/advisors/github/preview', {
        method: 'POST',
        body: input,
        schema: githubAdvisorPreviewResponseSchema,
      }),
  });
}
