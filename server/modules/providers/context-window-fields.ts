/**
 * @file 跨协议提取厂商模型列表返回的真实上下文窗口与最大输出字段。
 * @implementation 参考 OpenClaw `readLiveModelContextWindow`，扫描顶层及嵌套元数据对象中的主流上下文窗口字段，未上报时严格返回 undefined 而不猜测默认值。
 * @updated 2026-12-05T01:04:00+08:00
 */

const CONTEXT_WINDOW_KEYS = [
  'context_window',
  'contextWindow',
  'context_length',
  'contextLength',
  'context_size',
  'contextSize',
  'max_context_length',
  'maxContextLength',
  'max_model_len',
  'maxModelLen',
  'max_input_tokens',
  'maxInputTokens',
  'inputTokenLimit',
  'input_token_limit',
] as const;

const MAX_OUTPUT_KEYS = [
  'max_completion_tokens',
  'maxCompletionTokens',
  'max_output_tokens',
  'maxOutputTokens',
  'output_token_limit',
  'outputTokenLimit',
  'max_tokens',
  'maxTokens',
] as const;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function asPositiveSafeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const int = Math.floor(value);
  return int > 0 && Number.isSafeInteger(int) ? int : undefined;
}

function readFirstPositiveInt(
  records: readonly (Record<string, unknown> | undefined)[],
  keys: readonly string[],
): number | undefined {
  for (const record of records) {
    if (!record) continue;
    for (const key of keys) {
      const parsed = asPositiveSafeInt(record[key]);
      if (parsed !== undefined) return parsed;
    }
  }
  return undefined;
}

function collectMetadataRecords(
  root: Record<string, unknown>,
): readonly (Record<string, unknown> | undefined)[] {
  return [
    root,
    asRecord(root.capabilities),
    asRecord(root.architecture),
    asRecord(root.top_provider),
    asRecord(root.model_info),
  ];
}

/**
 * Extracts a model's live-reported context window from a raw provider `/models`
 * or route entry without fabricating guesses when unreported. When a structured
 * `limit: { context, input }` block is present (e.g. models.dev / OpenCode /
 * compatible gateways), `limit.input` caps `limit.context` when lower.
 */
export function readLiveContextWindow(raw: unknown): number | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;
  const direct = readFirstPositiveInt(collectMetadataRecords(root), CONTEXT_WINDOW_KEYS);
  if (direct !== undefined) return direct;
  const limit = asRecord(root.limit);
  if (!limit) return undefined;
  const context = asPositiveSafeInt(limit.context);
  const input = asPositiveSafeInt(limit.input);
  if (context !== undefined && input !== undefined) {
    return Math.min(context, input);
  }
  return input ?? context;
}

/**
 * Extracts a model's live-reported max output token ceiling when present.
 */
export function readLiveMaxOutputTokens(raw: unknown): number | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;
  const direct = readFirstPositiveInt(collectMetadataRecords(root), MAX_OUTPUT_KEYS);
  if (direct !== undefined) return direct;
  const limit = asRecord(root.limit);
  return limit ? asPositiveSafeInt(limit.output) : undefined;
}
