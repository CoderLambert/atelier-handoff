/**
 * @file 封装共享人工终端 MCP 工具的审批前输入校验、输出脱敏截断与目标终端解析。
 * @implementation 在审批弹窗前校验正则、按键/字节/耗时预算，并对输出应用密钥脱敏与长度上限保护。
 * @updated 2026-12-26T07:52:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type { TerminalToolService } from '../types.js';
import type { AgentTerminalListItem, TerminalInputAction } from '#shared/terminal/agent.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import {
  isValidKeyToken,
  MAX_BATCH_TOTAL_KEYSTROKES,
  MAX_INPUT_BYTES,
  MAX_OUTPUT_CHARS,
  MAX_PATTERNS,
  MAX_TEXT_TOTAL_TYPING_DELAY_MS,
} from './schemas.js';

export function sanitizeTerminalText(raw: string): {
  readonly text: string;
  readonly charTruncated: boolean;
} {
  const redacted = redactSecrets(raw, 'diagnostic');
  if (redacted.length <= MAX_OUTPUT_CHARS) {
    return { text: redacted, charTruncated: false };
  }
  return {
    text: redacted.slice(-MAX_OUTPUT_CHARS),
    charTruncated: true,
  };
}

export function isEscapeInterrupt(action: TerminalInputAction | undefined): boolean {
  return (
    action?.type === 'key' &&
    (action.key === 'Ctrl+C' || action.key === 'Escape') &&
    (action.repeat ?? 1) === 1
  );
}

export function formatActionItem(action: TerminalInputAction): string {
  if (action.type === 'key') {
    const suffix = action.repeat && action.repeat > 1 ? ` x${action.repeat}` : '';
    return `[key: ${action.key}${suffix}]`;
  }
  if (action.type === 'wait') return `[wait: ${action.ms}ms]`;
  const compact = action.value.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  const points = Array.from(compact);
  const delaySuffix = action.type === 'text' && action.delayMs ? `, ${action.delayMs}ms/char` : '';
  const enterSuffix = action.type === 'text' && action.appendEnter ? ' + Enter' : '';
  if (points.length <= 240) {
    return `${action.type}(${JSON.stringify(compact)}${delaySuffix}${enterSuffix})`;
  }
  const head = points.slice(0, 120).join('');
  const tail = points.slice(-80).join('');
  const totalBytes = Buffer.byteLength(action.value, 'utf8');
  return `${action.type}(${JSON.stringify(head)} …[${totalBytes}B total]… ${JSON.stringify(tail)}${delaySuffix}${enterSuffix})`;
}

export function assertPatternsValidBeforeApproval(
  pattern: string | undefined,
  patterns: readonly string[] | undefined,
  isRegex: boolean | undefined,
): void {
  const combined = new Set<string>();
  if (pattern !== undefined) combined.add(pattern);
  if (patterns) {
    for (const item of patterns) combined.add(item);
  }
  if (combined.size > MAX_PATTERNS) {
    throw new AppError('INVALID_INPUT', `终端等待模式最多支持 ${MAX_PATTERNS} 条。`, 400);
  }
  if (!isRegex) return;
  for (const item of combined) {
    try {
      new RegExp(item, 'u');
    } catch {
      throw new AppError('INVALID_INPUT', '终端等待模式不是有效的正则表达式。', 400);
    }
  }
}

export function assertActionsValidBeforeApproval(actions: readonly TerminalInputAction[]): void {
  let totalBytes = 0;
  let totalKeystrokes = 0;
  for (const action of actions) {
    if (action.type === 'text' || action.type === 'paste') {
      totalBytes += Buffer.byteLength(action.value, 'utf8');
      if (totalBytes > MAX_INPUT_BYTES) {
        throw new AppError(
          'INVALID_INPUT',
          `单批终端输入文本总字节数不能超过 ${MAX_INPUT_BYTES} 字节。`,
          400,
        );
      }
      if (action.type === 'text' && action.delayMs && action.delayMs > 0) {
        const charCount = Array.from(action.value).length;
        if (charCount * action.delayMs > MAX_TEXT_TOTAL_TYPING_DELAY_MS) {
          throw new AppError(
            'INVALID_INPUT',
            `逐字符输入总延迟不能超过 ${MAX_TEXT_TOTAL_TYPING_DELAY_MS}ms。`,
            400,
          );
        }
      }
    } else if (action.type === 'key') {
      if (!isValidKeyToken(action.key)) {
        throw new AppError(
          'INVALID_INPUT',
          `不支持的按键名称 ${JSON.stringify(action.key)}。请使用特殊键名、F1..F12、Ctrl/Alt+方向键、Ctrl+A..Z、Alt+<字符> 或单个可打印字符。`,
          400,
        );
      }
      const repeat = action.repeat ?? 1;
      totalKeystrokes += repeat;
      if (totalKeystrokes > MAX_BATCH_TOTAL_KEYSTROKES) {
        throw new AppError(
          'INVALID_INPUT',
          `单批累计按键次数不能超过 ${MAX_BATCH_TOTAL_KEYSTROKES} 次。`,
          400,
        );
      }
    }
  }
}

export function formatActionsPreview(
  target: AgentTerminalListItem,
  actions: readonly TerminalInputAction[],
): string {
  const label = target.title ? `${target.title} (${target.shellName})` : target.shellName;
  const cwd = target.liveCwd ?? target.initialCwd;
  const steps = actions.map(formatActionItem).join(' -> ');
  return `[terminal ${label} @ ${cwd}] ${steps}`;
}

export function resolveTargetTerminal(
  terminals: TerminalToolService,
  sessionId: string,
  requestedId: string | undefined,
): AgentTerminalListItem {
  const listed = terminals.listForAgent(sessionId);
  if (requestedId) {
    const found = listed.find((item) => item.terminalId === requestedId);
    if (!found) {
      throw new AppError('TERMINAL_NOT_FOUND', '当前会话未找到指定的终端。', 404);
    }
    return found;
  }
  if (listed.length === 1 && listed[0]) return listed[0];
  if (listed.length === 0) {
    throw new AppError('TERMINAL_NOT_FOUND', '当前会话没有打开的终端。', 404);
  }
  const summary = listed
    .map((item) => `${item.terminalId} (${item.title ?? item.shellName}, ${item.state})`)
    .join(', ');
  throw new AppError('INVALID_INPUT', `当前会话存在多个终端，请指定 terminalId：${summary}`, 400);
}
