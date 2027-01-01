/**
 * @file 读取已保存的工具输出与原生 Bash 日志。
 * @implementation 维持原有展示回执格式，向文件读取传播取消并复核会话删除状态。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import { readCapturedBashLog } from '#server/infra/tools/bash-log-capture.js';
import type { Store } from '#server/store.js';
import { fingerprint } from './files.js';

export async function readToolOutput(
  store: Pick<Store, 'get' | 'directory'>,
  id: string,
  display: boolean,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  const tool = store.get('tools', id);
  store.get('sessions', tool.sessionId);
  if (
    display &&
    tool.name === 'Bash' &&
    tool.bashLog &&
    ['complete', 'partial'].includes(tool.bashLog.status)
  ) {
    let text: string;
    try {
      text = await readCapturedBashLog(store.directory, fingerprint(id), tool.bashLog, signal);
    } catch {
      signal?.throwIfAborted();
      store.get('sessions', tool.sessionId);
      throw new AppError(
        'OUTPUT_UNAVAILABLE',
        '已采集的命令日志丢失或损坏，原始回执仍可查看。',
        404,
      );
    }
    store.get('sessions', tool.sessionId);
    signal?.throwIfAborted();
    return text;
  }
  let text = tool.output;
  if (tool.outputTruncated) {
    try {
      text = await readFile(join(store.directory, 'tool-output', fingerprint(id)), {
        encoding: 'utf8',
        signal,
      });
    } catch {
      signal?.throwIfAborted();
      store.get('sessions', tool.sessionId);
      throw new AppError('OUTPUT_UNAVAILABLE', '完整工具输出已丢失，短预览仍可查看。', 404);
    }
    store.get('sessions', tool.sessionId);
  }
  signal?.throwIfAborted();
  if (!display || !['Bash', 'mcp__atelier__run_command', 'run_command'].includes(tool.name))
    return text;
  try {
    const result: unknown = JSON.parse(text);
    if (typeof result !== 'object' || result === null) return text;
    if (
      tool.name === 'Bash' &&
      'stdout' in result &&
      'stderr' in result &&
      typeof result.stdout === 'string' &&
      typeof result.stderr === 'string'
    ) {
      return (
        [result.stdout && `stdout\n${result.stdout}`, result.stderr && `stderr\n${result.stderr}`]
          .filter(Boolean)
          .join('\n\n') || text
      );
    }
    if (
      tool.name !== 'Bash' &&
      'output' in result &&
      typeof result.output === 'string' &&
      result.output
    )
      return result.output;
  } catch {
    /* Historic text and command errors can be rendered directly. */
  }
  return text;
}
