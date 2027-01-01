/**
 * @file 串联原生角色手动起草、对话导入、预览和项目确认新建。
 * @implementation 区分表单派生与手改源码；版本冲突时保留两份候选，变更后撤销旧预览和保存票据。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/button';
import { FieldDescription, FieldError } from '@components/ui/field';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { useUiTranslation } from '@/i18n';
import {
  canApply,
  useDraftMutations,
  type ReviewedDraft,
} from '@/use-query/subagents/use-draft-mutations';
import { AgentDialog } from './components';
import { NativeChatImport } from './native-chat-import';
import { emptyFields, parseEditor, type EditorState } from './native-draft-model';
import { NativeFields } from './native-fields';
import { NativeReview } from './native-review';

export function NativeDraftDialog({
  projectId,
  projectName,
  onClose,
  onSaved,
}: {
  projectId: string;
  projectName: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const [editor, setEditor] = useState<EditorState>({
    tab: 'fields',
    fields: emptyFields,
    markdown: '',
    scope: 'project',
  });
  const [paste, setPaste] = useState('');
  const [manualSource, setManualSource] = useState(false);
  const [pendingSource, setPendingSource] =
    useState<Pick<EditorState, 'markdown' | 'file' | 'scope'>>();
  const [error, setError] = useState('');
  const [review, setReview] = useState<ReviewedDraft>();
  const { preview, apply } = useDraftMutations(projectId);
  const current = useRef<AbortController | null>(null);
  const saving = useRef(false);
  useEffect(() => () => current.current?.abort(), []);
  function invalidate() {
    current.current?.abort();
    current.current = null;
    setReview(undefined);
    setError('');
    preview.reset();
  }
  function edit(changes: Partial<EditorState>) {
    if (saving.current) return;
    invalidate();
    setPendingSource(undefined);
    if (changes.markdown !== undefined) setManualSource(true);
    setEditor((previous) => ({ ...previous, ...changes }));
  }
  function cancel() {
    if (saving.current) return;
    invalidate();
    onClose();
  }
  function switchTab(tab: EditorState['tab']) {
    if (tab === editor.tab) return;
    if (tab === 'markdown' && editor.tab === 'fields' && review) {
      const markdown = review.preview.markdown;
      if (manualSource && editor.markdown !== markdown) {
        invalidate();
        setPendingSource({ markdown, scope: editor.scope, file: editor.file });
        return;
      }
      edit({ tab, markdown });
      setManualSource(false);
    } else edit({ tab });
  }
  async function check() {
    if (saving.current || preview.isPending) return;
    invalidate();
    const parsed = parseEditor(editor);
    if (!parsed.success) {
      const path = parsed.error.issues[0]?.path;
      setError(
        path?.[0] === 'file'
          ? t('agents.nativeInvalidFile')
          : t('agents.nativeInvalidInput', { field: String(path?.[1] ?? 'draft') }),
      );
      return;
    }
    const request = new AbortController();
    current.current = request;
    const input = parsed.data;
    try {
      const result = await preview.mutateAsync({ input, signal: request.signal });
      if (!request.signal.aborted) setReview({ input, preview: result });
    } catch (cause) {
      if (!request.signal.aborted)
        setError(
          t('agents.nativePreviewError', { error: cause instanceof Error ? cause.message : '' }),
        );
    }
  }
  async function confirm() {
    if (
      saving.current ||
      !current.current ||
      current.current.signal.aborted ||
      !review ||
      !canApply(review)
    )
      return;
    saving.current = true;
    const { signal } = current.current;
    try {
      const saved = await apply.mutateAsync({ review, signal });
      if (signal.aborted) return;
      onSaved(
        t(saved.reloaded ? 'agents.nativeSaved' : 'agents.nativeRefreshNeeded', {
          target: saved.target,
        }),
      );
      onClose();
    } catch (cause) {
      if (signal.aborted) return;
      apply.reset();
      invalidate();
      setError(t('agents.nativeSaveError', { error: cause instanceof Error ? cause.message : '' }));
    } finally {
      saving.current = false;
    }
  }
  return (
    <AgentDialog
      wide
      busy={apply.isPending}
      title={t('agents.nativeCreate')}
      description={t('agents.nativeHint', { project: projectName })}
      onClose={cancel}
    >
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <fieldset disabled={apply.isPending} className="grid min-w-0 self-start gap-4">
          <SegmentedRadioGroup<EditorState['tab']>
            ariaLabel={t('agents.nativeMethod')}
            value={editor.tab}
            options={[
              { value: 'fields', label: t('agents.nativeForm') },
              { value: 'markdown', label: t('agents.nativeSource') },
              { value: 'chat', label: t('agents.nativeChat') },
            ]}
            onChange={switchTab}
          />
          {editor.tab === 'chat' ? (
            <NativeChatImport
              projectId={projectId}
              text={paste}
              onText={setPaste}
              onLoad={(draft) => {
                if (manualSource && editor.markdown !== draft.markdown) {
                  invalidate();
                  setPendingSource({ scope: editor.scope, file: editor.file, ...draft });
                } else edit({ ...draft, tab: 'markdown' });
              }}
            />
          ) : (
            <NativeFields editor={editor} onChange={edit} />
          )}
        </fieldset>
        {pendingSource ? (
          <section className="grid min-w-0 self-start gap-3 rounded-lg border border-border p-3">
            <p role="status">{t('agents.nativeSourceConflict')}</p>
            <pre className="max-h-[min(50vh,360px)] overflow-auto whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">
              {pendingSource.markdown}
            </pre>
            <Button type="button" onClick={() => edit({ tab: 'markdown' })}>
              {t('agents.nativeKeepSource')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                edit({ ...pendingSource, tab: 'markdown' });
                setManualSource(false);
              }}
            >
              {t('agents.nativeReplaceSource')}
            </Button>
          </section>
        ) : review ? (
          <NativeReview review={review} />
        ) : (
          <div className="grid min-w-0 self-start gap-3 rounded-lg border border-border p-4">
            <h3 className="font-medium">{t('agents.nativePreview')}</h3>
            <FieldDescription>{t('agents.nativeReviewHint')}</FieldDescription>
          </div>
        )}
      </div>
      {error ? <FieldError className="mt-3 [overflow-wrap:anywhere]">{error}</FieldError> : null}
      <footer className="agent-dialog-actions">
        <Button variant="secondary" disabled={apply.isPending} onClick={cancel}>
          {t('common.cancel')}
        </Button>
        {editor.tab !== 'chat' ? (
          <Button
            variant={review ? 'secondary' : 'default'}
            disabled={Boolean(pendingSource) || preview.isPending || apply.isPending}
            onClick={() => void check()}
          >
            {preview.isPending ? t('agents.nativeChecking') : t('agents.nativePreview')}
          </Button>
        ) : null}
        <Button
          disabled={!review || !canApply(review) || apply.isPending}
          onClick={() => void confirm()}
        >
          {apply.isPending ? t('agents.nativeSaving') : t('agents.nativeConfirm')}
        </Button>
      </footer>
    </AgentDialog>
  );
}
