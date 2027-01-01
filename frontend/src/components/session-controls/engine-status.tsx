/**
 * @file 解释会话及本机引擎不可用的原因。
 * @implementation 将运行时公开原因映射为双语提示，不展示底层进程输出。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { useUiTranslation } from '@/i18n';

export function Unavailable({ reason }: { reason?: string }) {
  const { t } = useUiTranslation('interop');
  switch (reason) {
    case 'missing_cli':
      return <p role="status">{t('missingCli')}</p>;
    case 'login_required':
      return <p role="status">{t('loginRequired')}</p>;
    case 'disabled':
      return <p role="status">{t('disabled')}</p>;
    case 'unsupported_version':
      return <p role="status">{t('unsupportedVersion')}</p>;
    case 'unsupported_profile':
      return <p role="status">{t('unsupportedProfile')}</p>;
    case 'profile_changed':
      return <p role="status">{t('profileChanged')}</p>;
    case 'no_models':
      return <p role="status">{t('noModels')}</p>;
    case 'mcp_conflict':
      return <p role="status">{t('mcpConflict')}</p>;
    case 'interop_peer_unavailable':
      return <p role="status">{t('interopPeerUnavailable')}</p>;

    default:
      return <p role="status">{t(reason === 'busy' ? 'probeBusy' : 'unavailable')}</p>;
  }
}
