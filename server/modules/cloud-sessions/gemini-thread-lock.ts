/**
 * @file 串行处理同一项目 Gemini 远端线程的自动提交。
 * @implementation 普通会话与分支共用进程内锁，未核对的提交仍持有锁。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { AppError } from '#shared/errors.js';

const owners = new Map<string, string>();

export function acquireGeminiThread(
  projectId: string,
  sessionUrl: string,
  owner: string,
): () => void {
  // Aliases such as /app and /u/0/app can identify the same thread.
  const remoteId = sessionUrl.split('/').at(-1);
  const key = JSON.stringify([projectId, remoteId]);
  const current = owners.get(key);
  if (current && current !== owner) {
    throw new AppError('CLOUD_GEMINI_THREAD_BUSY', '该 Gemini 线程有未完成或待核对的提交。', 409);
  }
  owners.set(key, owner);
  return () => {
    if (owners.get(key) === owner) owners.delete(key);
  };
}
