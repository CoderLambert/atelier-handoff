/**
 * @file 管理全文件审查的折叠状态与批量展开提示。
 * @implementation 复用文件体积与行数阈值，按提交或分支对比范围隔离显式展开和折叠选择。
 * @updated 2027-01-01T00:53:00+08:00
 */
import { useCallback, useMemo, useState } from 'react';
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import { useUiTranslation } from '@/i18n';
import {
  commitFileKey,
  getAllCollapsedSummaryKeys,
  getInitialCollapsedSummaryKeys,
} from '../commit-diff-collapse';

const LARGE_EXPAND_ALL_NOTICE_THRESHOLD = 30;

export function useFileCollapse(
  files: readonly GitCommitFileSummary[],
  scopeKey: string,
  showToast?: (message: string, type: 'success') => void,
) {
  const { t } = useUiTranslation('git');
  const [override, setOverride] = useState<{ oid: string; keys: ReadonlySet<string> }>();
  const defaults = useMemo(() => getInitialCollapsedSummaryKeys(files), [files]);
  const collapsed = override?.oid === scopeKey ? override.keys : defaults;
  const setKeyCollapsed = useCallback(
    (key: string, value: boolean) => {
      setOverride((prev) => {
        const keys = new Set(prev?.oid === scopeKey ? prev.keys : defaults);
        if (value) keys.add(key);
        else keys.delete(key);
        return { oid: scopeKey, keys };
      });
    },
    [scopeKey, defaults],
  );
  return {
    setKeyCollapsed,
    toggleCollapse: (key: string) => setKeyCollapsed(key, !collapsed.has(key)),
    isKeyCollapsed: (key: string) => collapsed.has(key),
    hasExpandedFiles: files.some((file, index) => !collapsed.has(commitFileKey(file, index))),
    hasCollapsedFiles: files.some((file, index) => collapsed.has(commitFileKey(file, index))),
    handleCollapseAll: () =>
      setOverride({ oid: scopeKey, keys: getAllCollapsedSummaryKeys(files) }),
    handleExpandAll: () => {
      setOverride({ oid: scopeKey, keys: new Set() });
      if (files.length > LARGE_EXPAND_ALL_NOTICE_THRESHOLD) {
        showToast?.(t('diff.expandAllLargeNotice', { count: files.length }), 'success');
      }
    },
  };
}
