/**
 * @file 选择输入框对应的上下文快照。
 * @implementation 限定 SDK 会话归属，携带动态窗口解析溯源，并标记来自旧运行或旧模型的样本。
 * @updated 2026-12-05T01:10:00+08:00
 */
import type { ContextUsage } from '@shared/run/context-usage';
import type { ResolvedContextWindow, Run } from '@shared/types';

export function selectContextUsage(
  runs: readonly Pick<Run, 'id' | 'config' | 'contextUsage' | 'resolvedContext'>[],
  sdkSessionId: string | null,
  activeRunId: string | undefined,
  selectedModel: string,
):
  | { context: ContextUsage; previous: boolean; resolvedContext?: ResolvedContextWindow }
  | undefined {
  if (!sdkSessionId) return undefined;
  const owner = runs.findLast(({ contextUsage }) => contextUsage?.sdkSessionId === sdkSessionId);
  if (!owner?.contextUsage) return undefined;
  return {
    context: owner.contextUsage,
    previous: owner.id !== (activeRunId ?? runs.at(-1)?.id) || owner.config.model !== selectedModel,
    ...(owner.resolvedContext ? { resolvedContext: owner.resolvedContext } : {}),
  };
}
