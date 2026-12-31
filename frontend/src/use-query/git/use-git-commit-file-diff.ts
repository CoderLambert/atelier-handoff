/**
 * @file 按需查询提交中单个文件的差异补丁。
 * @implementation 内置最多 4 并发的客户端请求池并响应 AbortSignal 取消，按提交 SHA 与路径长效缓存不可变单文件 Diff，传递忽略空白选项。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { gitDiffSchema } from '@shared/git/git-workbench';
import { gitKeys, gitUrl } from './keys';

const IMMUTABLE_COMMIT_STALE_MS = 10 * 60_000;
const MAX_CONCURRENT_FILE_DIFFS = 4;

interface QueuedTask {
  resolve: () => void;
  reject: (reason: unknown) => void;
  cleanup: () => void;
}

let activeRequests = 0;
const waitQueue: QueuedTask[] = [];

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Aborted', 'AbortError');
  }
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

function acquireSlot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? createAbortError());
  }
  if (activeRequests < MAX_CONCURRENT_FILE_DIFFS) {
    activeRequests += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      const idx = waitQueue.indexOf(task);
      if (idx !== -1) waitQueue.splice(idx, 1);
      task.cleanup();
      reject(signal?.reason ?? createAbortError());
    };
    const task: QueuedTask = {
      resolve: () => {
        task.cleanup();
        resolve();
      },
      reject,
      cleanup: () => {
        signal?.removeEventListener('abort', onAbort);
      },
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    waitQueue.push(task);
  });
}

function releaseSlot(): void {
  const next = waitQueue.shift();
  if (next) {
    next.resolve();
    return;
  }
  activeRequests = Math.max(0, activeRequests - 1);
}

async function runLimited<T>(signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T> {
  await acquireSlot(signal);
  try {
    return await fn();
  } finally {
    releaseSlot();
  }
}

export function useGitCommitFileDiff(
  projectId: string,
  oid: string | undefined,
  path: string | undefined,
  previousPath: string | undefined,
  enabled: boolean,
  ignoreWhitespace = false,
) {
  return useQuery({
    queryKey: gitKeys.commitFileDiff(projectId, oid, path, previousPath, ignoreWhitespace),
    queryFn:
      oid && path && enabled
        ? ({ signal }) => {
            const params = new URLSearchParams({ path });
            if (ignoreWhitespace) params.set('ignoreWhitespace', 'true');
            if (previousPath) params.set('previousPath', previousPath);
            return runLimited(signal, () =>
              api(
                gitUrl(projectId) +
                  '/commits/' +
                  encodeURIComponent(oid) +
                  '/files/diff?' +
                  params.toString(),
                {
                  signal,
                  schema: gitDiffSchema,
                },
              ),
            );
          }
        : skipToken,
    staleTime: IMMUTABLE_COMMIT_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
