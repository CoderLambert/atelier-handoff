/**
 * @file 为本机 Ollama 端点通过 /api/show 动态读取模型真实上下文窗口。
 * @implementation 参考 OpenClaw Ollama 发现策略，优先读取 Modelfile `num_ctx` 覆盖，再读取 `model_info["*.context_length"]`，对非 Ollama 或失败响应快速短路而不阻塞模型列表。
 * @updated 2026-12-05T01:30:00+08:00
 */
import { isLoopbackHostname, type ProviderEndpoint } from '#shared/types.js';

const MAX_OLLAMA_SHOW_MODELS = 24;
const OLLAMA_SHOW_CONCURRENCY = 4;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function asPositiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const int = Math.floor(value);
  return int > 0 && Number.isSafeInteger(int) ? int : undefined;
}

export function isLikelyOllamaEndpoint(
  endpoint: Pick<ProviderEndpoint, 'id' | 'baseUrl'>,
  ownedByValues: readonly (string | undefined)[] = [],
): boolean {
  try {
    const parsed = new URL(endpoint.baseUrl);
    if (!isLoopbackHostname(parsed.hostname)) return false;
    if (/ollama/iu.test(endpoint.id)) return true;
    if (parsed.port === '11434') return true;
    return ownedByValues.some((owner) => owner?.toLowerCase() === 'library');
  } catch {
    return false;
  }
}

export function parseOllamaShowContextWindow(raw: unknown): number | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;

  if (typeof root.parameters === 'string') {
    const match = /\bnum_ctx\s+(\d+)\b/iu.exec(root.parameters);
    if (match) {
      const parsed = asPositiveInt(Number(match[1]));
      if (parsed !== undefined) return parsed;
    }
  }

  const modelInfo = asRecord(root.model_info);
  if (!modelInfo) return undefined;
  for (const [key, value] of Object.entries(modelInfo)) {
    if (key === 'context_length' || key.endsWith('.context_length')) {
      const parsed = asPositiveInt(value);
      if (parsed !== undefined) return parsed;
    }
  }
  return undefined;
}

export async function fetchOllamaContextWindows(
  endpoint: Pick<ProviderEndpoint, 'baseUrl'>,
  modelIds: readonly string[],
  headers: Record<string, string>,
  cancellation?: AbortSignal,
): Promise<Map<string, number>> {
  const resolved = new Map<string, number>();
  if (modelIds.length === 0) return resolved;

  let showUrl: URL;
  try {
    showUrl = new URL('/api/show', new URL(endpoint.baseUrl).origin);
  } catch {
    return resolved;
  }

  const targets = modelIds.slice(0, MAX_OLLAMA_SHOW_MODELS);
  let unsupported = false;

  const probeOne = async (modelId: string): Promise<void> => {
    if (unsupported || cancellation?.aborted) return;
    const timeout = AbortSignal.timeout(1500);
    const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
    try {
      const response = await fetch(showUrl, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelId }),
        redirect: 'error',
        signal,
      });
      if (response.status === 404 || response.status === 405) {
        unsupported = true;
        return;
      }
      if (!response.ok) return;
      const contextWindow = parseOllamaShowContextWindow(await response.json());
      if (contextWindow !== undefined) {
        resolved.set(modelId, contextWindow);
      }
    } catch {
      /* Ignore per-model /api/show failures; caller keeps discovered row as-is. */
    }
  };

  // Probe the first model before fanning out so non-Ollama servers short-circuit in 1 request.
  const first = targets[0];
  if (first) await probeOne(first);
  if (unsupported) return resolved;

  for (let index = 1; index < targets.length; index += OLLAMA_SHOW_CONCURRENCY) {
    if (unsupported || cancellation?.aborted) break;
    const batch = targets.slice(index, index + OLLAMA_SHOW_CONCURRENCY);
    await Promise.all(batch.map(probeOne));
  }
  return resolved;
}
