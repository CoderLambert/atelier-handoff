/**
 * @file 展示当前编译产物的版本号、Git 分支、提交哈希、提交时间与编译时间。
 * @implementation 读取前端编译期注入的构建信息并提供一键复制能力，便于判断本地桌面端是否已更新到最新编译版本。
 * @updated 2026-12-09T11:45:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiLanguage, useUiTranslation } from '@/i18n';
import {
  formatBuildCopyText,
  formatBuildTime,
  formatBuildVersion,
  getBuildInfo,
} from '@/utils/build-info';
import { writeClipboardText } from '@/utils/clipboard';

export function BuildInfoCard() {
  const { t } = useUiTranslation('inspector');
  const { locale } = useUiLanguage();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);
  const info = getBuildInfo();
  const commitTime = formatBuildTime(info.committedAt, locale);
  const builtTime = formatBuildTime(info.builtAt, locale);
  const versionText = formatBuildVersion(info.version);
  const commitText = `${info.commit}${info.dirty ? '*' : ''}`;

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await writeClipboardText(formatBuildCopyText(info, builtTime, commitTime));
      setCopied(true);
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Ignore clipboard unavailability in restricted contexts. */
    }
  }

  return (
    <div className="settings-page-build-info" aria-label={t('settings.buildInfoTitle')}>
      <div className="settings-page-build-header">
        <span className="settings-page-build-title">{t('settings.buildInfoTitle')}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="settings-page-build-copy"
          aria-label={t(copied ? 'settings.buildCopied' : 'settings.buildCopy')}
          title={t(copied ? 'settings.buildCopied' : 'settings.buildCopy')}
          onClick={() => void handleCopy()}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
      </div>
      <dl className="settings-page-build-list">
        <div className="settings-page-build-row">
          <dt>{t('settings.buildVersion')}</dt>
          <dd title={versionText}>{versionText}</dd>
        </div>
        <div className="settings-page-build-row">
          <dt>{t('settings.buildBranch')}</dt>
          <dd title={info.branch}>{info.branch}</dd>
        </div>
        <div className="settings-page-build-row">
          <dt>{t('settings.buildCommit')}</dt>
          <dd
            title={info.dirty ? `${info.commit} (${t('settings.buildDirtyBadge')})` : info.commit}
          >
            {commitText}
          </dd>
        </div>
        {commitTime ? (
          <div className="settings-page-build-row">
            <dt>{t('settings.buildCommitTime')}</dt>
            <dd title={info.committedAt}>{commitTime}</dd>
          </div>
        ) : null}
        {builtTime ? (
          <div className="settings-page-build-row">
            <dt>{t('settings.buildTime')}</dt>
            <dd title={info.builtAt}>{builtTime}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}
