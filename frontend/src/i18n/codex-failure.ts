/**
 * @file 翻译 Codex 原生运行错误。
 * @implementation 只匹配对外公开的失败代码，保留其他引擎和未知错误。
 * @updated 2027-01-01T20:10:00+08:00
 */
import { getTranslator } from '@/i18n';
export function codexFailure(reason?: string | null) {
  const t = getTranslator('interop');
  switch (reason) {
    case 'codex_auth_required':
      return t('codexAuthRequired');
    case 'codex_request_failed':
      return t('codexRequestFailed');
    case 'codex_network_error':
      return t('codexNetworkError');
    case 'codex_rate_limit':
      return t('codexRateLimit');
    case 'codex_effort_unavailable':
      return t('codexEffortUnavailable');
    default:
      return reason;
  }
}
