/**
 * @file 识别可选记忆分析中禁止发送的敏感片段。
 * @implementation 复用运行时动态密钥脱敏并保守排除登录信息、口令与双向控制字符。
 * @updated 2027-01-01T01:31:00+08:00
 */
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';

export function sensitiveText(text: string) {
  return (
    redactSecrets(text, 'checkpoint') !== text ||
    /(?:\b(?:bearer|basic)\s+\S{5,}|(?:token|password|passwd|secret|authorization|cookie|api[_-]?key|密码|密钥|口令|令牌|验证码|一次性密码|one[ -]time (?:code|password))["']?\s*(?:[:=：]|是|\s+\S+)|-----BEGIN [^-]*PRIVATE KEY|\b(?:sk[-_]|gh[pousr]_|github_pat_|AKIA|ASIA|xox[baprs]-)[\w-]{6,}|\beyJ[\w-]+\.[\w-]+\.|[\u202a-\u202e\u2066-\u2069])/iu.test(
      text,
    )
  );
}
