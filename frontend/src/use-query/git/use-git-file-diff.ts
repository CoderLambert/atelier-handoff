/**
 * @file 查询单个 Git 文件及其变动层的差异。
 * @implementation 用文件路径、索引层、重命名前路径和工作树身份隔离结果，并透传 previousPath 辅助服务端窄化状态查询。
 * @updated 2026-12-28T23:46:00-08:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitDiffSchema, type GitDiffLayer } from '@shared/git/git-workbench';
import { gitKeys, gitTreeUrl } from './keys';

export function useGitFileDiff(
  projectId: string,
  treeId?: string,
  file?: { path: string; layer: GitDiffLayer; previousPath?: string },
) {
  return useQuery({
    queryKey: gitKeys.diff(projectId, treeId, file?.path, file?.layer, file?.previousPath),
    queryFn:
      treeId && file
        ? ({ signal }) => {
            const params = new URLSearchParams({
              path: file.path,
              layer: file.layer,
              ...(file.previousPath ? { previousPath: file.previousPath } : {}),
            });
            return api(gitTreeUrl(projectId, treeId) + '/diff?' + params, {
              signal,
              schema: gitDiffSchema,
            });
          }
        : skipToken,
    retry: false,
  });
}
