/**
 * @file 翻译运行时固定的跨引擎审批原因。
 * @implementation 仅匹配已知原生请求标识及工作台协作提示，其他原因保留原文。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { interop } from '@shared/i18n/catalogs/interop/selector';
import { getTranslator } from '@/i18n';

export function interopPermissionReason(reason: string) {
  const t = getTranslator('interop');
  if (reason === 'codex · native' || reason === 'acp · native')
    return t('nativeReason', { engine: reason.startsWith('codex') ? 'Codex' : 'ACP' });
  for (const key of ['delegateReason', 'sendReason', 'cancelReason'] as const) {
    if (reason === interop[key][0]) return t(key);
  }
  return reason;
}
