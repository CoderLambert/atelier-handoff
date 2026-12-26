/**
 * @file 编排多分支云端 Web 会话的串行错峰批量启动与错误隔离。
 * @implementation 按配置间隔依次调用 launchCloudSession，单个任务异常不会中断同批次其余分支会话的启动。
 * @updated 2026-12-26T13:32:00Z
 */
import { launchCloudSession } from './launch-single.js';
import { defaultSleep } from './snapshot-parser.js';
import type {
  CloudSessionBrowserDriver,
  LaunchCloudSessionBatchOptions,
  LaunchCloudSessionRequest,
  LaunchCloudSessionResult,
} from './types.js';

const DEFAULT_STAGGER_MS = 2_000;

export async function launchCloudSessionBatch(
  requests: readonly LaunchCloudSessionRequest[],
  driver: CloudSessionBrowserDriver,
  options: LaunchCloudSessionBatchOptions = {},
): Promise<LaunchCloudSessionResult[]> {
  const staggerMs = options.staggerMs ?? DEFAULT_STAGGER_MS;
  const sleepFn = options.sleep ?? defaultSleep;
  const results: LaunchCloudSessionResult[] = [];

  for (let index = 0; index < requests.length; index += 1) {
    const req = requests[index];
    if (!req) continue;
    if (index > 0 && staggerMs > 0) {
      await sleepFn(staggerMs, options.signal ?? req.signal);
    }
    try {
      const outcome = await launchCloudSession(
        {
          ...req,
          signal: req.signal ?? options.signal,
        },
        driver,
      );
      results.push(outcome);
    } catch (error) {
      results.push({
        branchName: req.branchName,
        providerId: req.provider.id,
        status: 'failed',
        promptText: req.promptText,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return results;
}
