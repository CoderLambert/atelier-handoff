/**
 * @file 基于光标当前行前缀与中英双语行尾锚定规则检测交互式敏感输入与非密码确认提示。
 * @implementation 仅检测光标所在行 0..cursorX 前缀，排除 Shell Prompt 态与 alternate 全屏编辑器正文；密码提示优先于普通交互确认提示，防止长任务监控在 [Y/n] 等提示处干等。
 * @updated 2026-12-24T23:55:00+08:00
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

const INTERACTIVE_INPUT_PROMPT_PATTERNS: readonly RegExp[] = [
  /\[(?:Y\/n|y\/N|y\/n|Y\/N|yes\/no)\]\s*[:：?？]?$/u,
  /\((?:Y\/n|y\/N|y\/n|Y\/N|yes\/no|yes\/no\/\[fingerprint\])\)\s*[:：?？]?$/iu,
  /(?:\(|\[)default=[^\]\)\r\n]{1,32}(?:\)|\])\s*[:：?？]?$/iu,
  /\b(?:Proceed with installation|Do you want to continue|Continue|Overwrite|Replace [^\r\n]{1,80})\?\s*(?:\[[^\]]{1,16}\])?\s*[:：]?$/iu,
  /\bPress (?:Enter|RETURN|any key) to continue\b[^\r\n]{0,24}$/iu,
  /(?:按(?:回车|Enter|任意键)继续|是否继续|确认继续)\s*(?:[?？:：]|\([yYnN/]+\)|\[[yYnN/]+\])?$/iu,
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

export function isInteractiveInputPrompt(input: SensitivePromptInput): boolean {
  if (input.bufferType === 'alternate') return false;
  if (input.commandPhase === 'prompt') return false;
  if (isSensitivePasswordPrompt(input)) return false;

  const candidate = input.cursorLinePrefix.trimEnd();
  if (!candidate) return false;

  return INTERACTIVE_INPUT_PROMPT_PATTERNS.some((pattern) => pattern.test(candidate));
}
