/**
 * @file 查询 Git 变动中的单个图片版本。
 * @implementation 在授权工作树中按来源取二进制响应，校验 MIME 和字节数，离开面板立即回收。
 * @updated 2026-12-31T22:31:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { apiRawResponse, ApiError } from '@/api/client';
import { gitImageMaxBytes, gitImageMime } from '@shared/git/git-image';
import type { GitWorkingFileSource } from '@shared/git/git-workbench';
import { gitKeys, gitTreeUrl } from './keys';

export function useGitFileImage(
  projectId: string,
  treeId: string,
  path: string,
  source: GitWorkingFileSource,
) {
  return useQuery({
    queryKey: gitKeys.fileImage(projectId, treeId, source, path),
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ path, source });
      const response = await apiRawResponse(
        gitTreeUrl(projectId, treeId) + '/file-image?' + params,
        { signal },
      );
      const mime = gitImageMime.safeParse(response.headers.get('content-type'));
      const size = Number(response.headers.get('content-length'));
      if (!mime.success || !Number.isSafeInteger(size) || size <= 0 || size > gitImageMaxBytes) {
        await response.body?.cancel();
        throw new ApiError('Invalid image response', 415, 'GIT_IMAGE_INVALID');
      }
      const blob = await response.blob();
      if (blob.size !== size)
        throw new ApiError('Invalid image response', 415, 'GIT_IMAGE_INVALID');
      return blob;
    },
    gcTime: 0,
    retry: false,
  });
}
