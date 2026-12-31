/**
 * @file 展示原生角色即将保存的文件、完整源码与权限诊断。
 * @implementation 以纯文本渲染不可信 Markdown，沿用宿主剪贴板；不将角色内容解释成 HTML。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useState } from 'react';
import { Button } from '@components/ui/button';
import { FieldError } from '@components/ui/field';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { canApply, type ReviewedDraft } from '@/use-query/subagents/use-draft-mutations';

export function NativeReview({ review }: { review: ReviewedDraft }) {
  const { t } = useUiTranslation('extensions');
  const { preview, input } = review;
  const [copied, setCopied] = useState<boolean>();
  const warnings = {
    UNMAPPED_FIELDS: t('agents.nativeWarning.unmappedFields'),
    TOOLS_RESTRICTED: t('agents.nativeWarning.toolsRestricted'),
    TOOLS_INHERITED: t('agents.nativeWarning.toolsInherited'),
    NO_TOOLS: t('agents.nativeWarning.noTools'),
    EMPTY_INSTRUCTIONS: t('agents.nativeWarning.emptyInstructions'),
    MODEL_UNVERIFIED: t('agents.nativeWarning.modelUnverified'),
  };
  async function copy() {
    try {
      await writeClipboardText(preview.markdown);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section
      className="grid min-w-0 self-start gap-3 rounded-lg border border-border bg-muted/30 p-3 text-sm [overflow-wrap:anywhere]"
      aria-label={t('agents.nativePreview')}
    >
      <div role="status">
        <h3 className="font-semibold">{preview.name}</h3>
        <code>{preview.target}</code>
      </div>
      <p>{t('agents.nativeToolPreview', { tools: preview.tools.join(', ') || '—' })}</p>
      {preview.warnings.length ? (
        <ul className="list-disc pl-4 text-xs text-warning">
          {preview.warnings.map((code) => (
            <li key={code}>{warnings[code]}</li>
          ))}
        </ul>
      ) : null}
      {!canApply(review) ? (
        <p className="text-warning" role="status">
          {input.scope === 'user' ? t('agents.nativePersonalHint') : t('agents.nativeManual')}
        </p>
      ) : null}
      <pre className="max-h-[min(50vh,360px)] overflow-auto whitespace-pre-wrap rounded-md bg-background p-3 font-mono text-xs leading-relaxed select-text">
        {preview.markdown}
      </pre>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => void copy()}>
          {t('agents.nativeCopy')}
        </Button>
        {copied === true ? (
          <span role="status">{t('agents.nativeCopied')}</span>
        ) : copied === false ? (
          <FieldError>{t('agents.nativeCopyFailed')}</FieldError>
        ) : null}
      </div>
    </section>
  );
}
