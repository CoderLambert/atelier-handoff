/**
 * @file 提供受管独立工作树存储目录的应用层设置卡片。
 * @implementation 复用原生目录选择器与 worktree-root 设置接口，在无活跃独立工作树时允许自定义或恢复默认目录，并展示路径冲突与占用提示。
 * @updated 2026-12-07T08:45:00-06:00
 */
import { useEffect, useId, useState } from 'react';
import { FolderOpen, RotateCcw } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { usePickProjectDirectory } from '@/use-query/projects/use-pick-project-directory';
import { useWorktreeRoot } from '@/use-query/settings/use-worktree-root';
import { useUpdateWorktreeRoot } from '@/use-query/settings/use-update-worktree-root';
import { errorMessage } from '../shared';

export function WorktreeRootCard() {
  const { t } = useUiTranslation('inspector');
  const inputId = useId();
  const query = useWorktreeRoot();
  const update = useUpdateWorktreeRoot();
  const pick = usePickProjectDirectory();
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const data = query.data;
  useEffect(() => {
    if (data) {
      setDraft(data.customRoot ?? '');
    }
  }, [data]);

  const trimmed = draft.trim();
  const busy = update.isPending || pick.isPending;
  const locked = data ? !data.canModify : false;
  const dirty = data ? trimmed !== (data.customRoot ?? '') : false;

  async function handlePick() {
    setFeedback(null);
    try {
      const result = await pick.mutateAsync(new AbortController().signal);
      if (result.path) {
        setDraft(result.path);
      }
    } catch (err) {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    }
  }

  async function handleSave() {
    setFeedback(null);
    try {
      await update.mutateAsync({ customRoot: trimmed ? trimmed : null });
      setFeedback({ tone: 'ok', text: t('settings.worktreeRootSaved') });
    } catch (err) {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    }
  }

  async function handleReset() {
    setFeedback(null);
    try {
      await update.mutateAsync({ customRoot: null });
      setDraft('');
      setFeedback({ tone: 'ok', text: t('settings.worktreeRootResetDone') });
    } catch (err) {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    }
  }

  return (
    <div className="settings-card" style={{ marginTop: 16 }}>
      <div className="settings-card-header">
        <div>
          <h3>{t('settings.worktreeRootTitle')}</h3>
          <p className="settings-card-description">{t('settings.worktreeRootDescription')}</p>
        </div>
      </div>

      <div className="settings-field">
        <label htmlFor={inputId}>{t('settings.worktreeRootInputLabel')}</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            id={inputId}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setFeedback(null);
            }}
            placeholder={data?.defaultRoot ?? t('settings.worktreeRootPlaceholder')}
            disabled={busy || locked}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || locked}
            onClick={() => void handlePick()}
          >
            <FolderOpen size={14} aria-hidden="true" />
            {t('settings.worktreeRootBrowse')}
          </Button>
        </div>
        {data ? (
          <p className="settings-field-hint">
            {t('settings.worktreeRootEffective', { path: data.effectiveRoot })}
          </p>
        ) : null}
        {locked && data ? (
          <p className="settings-field-hint" role="status">
            {t('settings.worktreeRootLocked', {
              count: data.activeLinkedCount + data.pendingOperationsCount,
            })}
          </p>
        ) : null}
        {feedback ? (
          <p
            className="settings-field-hint"
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            style={{
              color: feedback.tone === 'error' ? 'var(--ui-danger)' : 'var(--text-muted)',
            }}
          >
            {feedback.text}
          </p>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <Button
          type="button"
          size="sm"
          disabled={busy || locked || !dirty}
          onClick={() => void handleSave()}
        >
          {t('settings.worktreeRootSave')}
        </Button>
        {data?.customRoot ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || locked}
            onClick={() => void handleReset()}
          >
            <RotateCcw size={13} aria-hidden="true" />
            {t('settings.worktreeRootReset')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
