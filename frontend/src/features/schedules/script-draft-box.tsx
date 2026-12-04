/**
 * @file 本地脚本定时任务表单的 AI 生成脚本草稿助手面板。
 * @implementation 展示自然语言目标输入、生成错误提示与脚本草稿预览，支持一键应用草稿。
 * @updated 2026-12-04T08:00:00Z
 */
import { Sparkles } from 'lucide-react';
import type { ScriptDraft } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useUiTranslation } from '@/i18n';

export interface ScriptDraftBoxProps {
  goal: string;
  onGoalChange: (value: string) => void;
  pending: boolean;
  errorMessage?: string;
  draft: ScriptDraft | null;
  onGenerate: () => void;
  onApply: () => void;
}

export function ScriptDraftBox({
  goal,
  onGoalChange,
  pending,
  errorMessage,
  draft,
  onGenerate,
  onApply,
}: ScriptDraftBoxProps) {
  const { t } = useUiTranslation('schedules');

  return (
    <div className="schedules-ai-draft-box">
      <p className="schedules-ai-draft-title">{t('aiDraft.title')}</p>
      <Textarea
        rows={2}
        value={goal}
        onChange={(e) => onGoalChange(e.target.value)}
        placeholder={t('aiDraft.goalPlaceholder')}
      />
      {errorMessage ? (
        <p className="schedules-history-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
      <div className="schedules-ai-draft-actions">
        <span className="schedules-muted">{t('aiDraft.reviewHint')}</span>
        <Button
          type="button"
          size="sm"
          disabled={pending || goal.trim().length < 2}
          onClick={onGenerate}
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span>{pending ? t('actions.aiGenerating') : t('aiDraft.submit')}</span>
        </Button>
      </div>
      {draft ? (
        <div className="schedules-ai-draft-preview">
          <div className="schedules-ai-draft-preview-head">
            <strong>{draft.title}</strong>
            <Button type="button" variant="secondary" size="sm" onClick={onApply}>
              {t('actions.applyDraft')}
            </Button>
          </div>
          {draft.explanation ? <p className="schedules-muted">{draft.explanation}</p> : null}
          {draft.requiredTools?.length ? (
            <p className="schedules-muted">
              {t('aiDraft.requiredTools', {
                tools: draft.requiredTools.join(', '),
              })}
            </p>
          ) : null}
          <pre className="schedules-code-preview">{draft.script}</pre>
        </div>
      ) : null}
    </div>
  );
}
