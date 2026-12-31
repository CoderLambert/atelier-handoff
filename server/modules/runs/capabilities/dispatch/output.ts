/**
 * @file 对工具回执脱敏、限制 UTF-8 字节数并生成原有 read_tool_output 的续读参数。
 * @implementation 先清理结构化凭据和宿主密钥再截断，按 UTF-16 码元标明保存内容的后续偏移。
 * @updated 2027-01-01T02:24:43+08:00
 */
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { inlineOutputLimit } from '#server/infra/tools/output-context.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import type { Receipt } from './types.js';

const sensitive =
  /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[_-]?key|(?:access|refresh|session|auth|id)?[_-]?token|(?:client|webhook)?[_-]?secret|password|passwd|private[_-]?key|signature|sig|atelierTicket|credentials)$/iu;

export function safeText(value: unknown): string {
  if (typeof value === 'string') return redactSecrets(value, 'checkpoint');
  return (
    JSON.stringify(value ?? null, (key, item: unknown) => {
      if (sensitive.test(key)) return '[redacted]';
      return typeof item === 'string' ? redactSecrets(item, 'checkpoint') : item;
    }) ?? 'null'
  );
}

function prefix(text: string, bytes: number) {
  if (Buffer.byteLength(text) <= bytes) return text;
  const buffer = Buffer.alloc(bytes);
  const count = buffer.write(text);
  return buffer.toString('utf8', 0, count);
}

export function summarize(tool: ToolDescriptor, toolCallId: string, value: unknown) {
  const full = safeText(value);
  const output = prefix(
    full,
    tool.source.sourceKind.startsWith('plugin-')
      ? Math.min(65536, tool.resultBudgetBytes)
      : tool.resultBudgetBytes,
  );
  const summary = prefix(output, inlineOutputLimit);
  const sourceTruncated =
    output !== full ||
    (typeof value === 'object' &&
      value !== null &&
      'truncated' in value &&
      value.truncated === true);
  const receipt: Receipt = {
    toolCallId,
    status: 'succeeded',
    summary,
    sourceTruncated,
    truncated: sourceTruncated || output !== summary,
    ...(output !== summary ? { page: { toolCallId, offset: summary.length } } : {}),
  };
  return { receipt, output };
}
