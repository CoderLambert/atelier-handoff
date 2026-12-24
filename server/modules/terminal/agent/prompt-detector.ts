/**
 * @file 基于光标当前行前缀与中英双语行尾锚定规则检测交互式敏感输入提示。
 * @implementation 仅检测光标所在行 0..cursorX 前缀，排除 Shell Prompt 态与 alternate 全屏编辑器正文，防止历史滚屏/源码误报与中文 sudo 漏报。
 * @updated 2026-12-24T21:55:00+08:00
 */
import type { TerminalBufferType, TerminalCommandPhase } from '#shared/terminal/agent.js';

export interface SensitivePromptInput {
  readonly cursorLinePrefix: string;
  readonly bufferType: TerminalBufferType;
  readonly commandPhase: TerminalCommandPhase;
}

const PASSWORD_PROMPT_PATTERNS: readonly RegExp[] = [
  /\[sudo\][^\r\n]*?(?:password|密码)[^\r\n]*[:：]$/iu,
  /^(?:Password|密码)\s*[:：]$/iu,
  /\bdoas\s*\([^)]+\)\s*password\s*:$/iu,
  /(?:passphrase|password)\s+for\b[^\r\n]*[:：]$/iu,
  /\b[\w.-]+@[\w.-]+'s password\s*:$/iu,
  /\bEnter (?:PIN|OTP|passcode|verification code)\b[^\r\n]*[:：]$/iu,
  /(?:^|\s)(?:current|new|retype\s+new|unix)\s+password\s*[:：]$/iu,
];

export function isSensitivePasswordPrompt(input: SensitivePromptInput): boolean {
  if (input.bufferType === 'alternate') return false;
  if (input.commandPhase === 'prompt') return false;

  const candidate = input.cursorLinePrefix.trimEnd();
  if (!candidate) return false;
  const lastChar = candidate[candidate.length - 1];
  if (lastChar !== ':' && lastChar !== '：') return false;

  return PASSWORD_PROMPT_PATTERNS.some((pattern) => pattern.test(candidate));
}
