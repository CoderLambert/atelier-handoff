/**
 * @file 拉取并解析单个 GitHub 智能体 Markdown 文件用于预填编辑器。
 * @implementation 调用 POST /api/agents/github/preview，返回标准化的名称、简介、指令与权限模式。
 * @updated 2026-12-11T07:22:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import type {
  GithubAgentPreviewInput,
  GithubAgentPreviewResponse,
} from '@shared/agents/github-import';
import { apiLegacy } from '@/api/client';

export function usePreviewGithubAgent() {
  return useMutation({
    mutationFn: (input: GithubAgentPreviewInput) =>
      apiLegacy<GithubAgentPreviewResponse>('/api/agents/github/preview', {
        method: 'POST',
        body: input,
      }),
  });
}
