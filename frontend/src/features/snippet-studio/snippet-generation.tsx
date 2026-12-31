/**
 * @file 提供当前片段的按需模型生成与只读代码预览。
 * @implementation 仅传语言、需求和正文；按完整草稿引用作废旧结果，经片段结构和诊断校验后可手动替换本地正文，不调用保存接口。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  diagnoseSnippetItem,
  normalizeSnippetBody,
  pluginSnippetItemSchema,
  type PluginSnippetItem,
  type SnippetPackFile,
} from '@shared/editor-extensions';
import { CodeViewer } from '@components/code/code-viewer';
import { resolveCodeLanguage } from '@components/code/code-highlighter';
import { Button } from '@components/ui/button';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { useSubagentPreview } from '@/use-query/subagents/use-subagent-preview';

interface SnippetGenerationProps {
  projectId: string;
  baseline: string;
  pack: SnippetPackFile;
  snippet: PluginSnippetItem;
  onAccept?: (snippet: PluginSnippetItem) => void;
}

export function SnippetGeneration({
  projectId,
  baseline,
  pack,
  snippet,
  onAccept,
}: SnippetGenerationProps) {
  const { t } = useUiTranslation('workbench');
  const [open, setOpen] = useState(false);
  const [requirement, setRequirement] = useState('');
  const source = useMemo(
    () => ({
      operationId: 'generate-snippet' as const,
      input: {
        language: pack.languages[0] ?? '',
        requirement,
        current: normalizeSnippetBody(snippet.body),
      },
    }),
    [pack, snippet, requirement],
  );
  const preview = useSubagentPreview(projectId, source, baseline);
  const code =
    preview.result?.operationId === 'generate-snippet' ? preview.result.output.code : undefined;
  const candidate = useMemo(() => {
    if (!code) return;
    const parsed = pluginSnippetItemSchema.safeParse({ ...snippet, body: code.split('\n') });
    if (
      !parsed.success ||
      diagnoseSnippetItem(parsed.data, pack.languages).some((d) => d.severity === 'error')
    )
      return;
    return { ...snippet, body: parsed.data.body };
  }, [code, snippet, pack]);
  const error = preview.expired
    ? t('snippetStudio.generate.expired')
    : preview.invalid
      ? t('snippetStudio.generate.invalid')
      : preview.failed || (code && !candidate)
        ? t('snippetStudio.generate.failed')
        : null;

  return (
    <section className="flex min-w-0 flex-col items-start gap-2 text-xs">
      <Button
        type="button"
        variant="outline"
        size="xs"
        aria-expanded={open}
        onClick={() => {
          if (open) preview.clear();
          setOpen(!open);
        }}
      >
        <Sparkles aria-hidden="true" />
        {t('snippetStudio.generate.open')}
      </Button>
      {open && (
        <>
          <label className="flex w-full flex-col gap-1">
            {t('snippetStudio.generate.requirement')}
            <Textarea
              className="min-h-20"
              rows={2}
              value={requirement}
              maxLength={4000}
              onChange={(event) => setRequirement(event.target.value)}
            />
          </label>
          <p className="text-muted-foreground">{t('snippetStudio.generate.notice')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {preview.pending ? (
              <>
                <span role="status">{t('snippetStudio.generate.pending')}</span>
                <Button type="button" size="xs" variant="outline" onClick={preview.clear}>
                  {t('snippetStudio.cancel')}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={preview.start}
                disabled={!requirement.trim()}
              >
                {t('snippetStudio.generate.start')}
              </Button>
            )}
            {error && (
              <span role="alert" className="text-destructive">
                {error}
              </span>
            )}
          </div>
          {candidate && code && (
            <>
              <CodeViewer
                className="w-full"
                maxHeightClassName="max-h-64"
                code={code}
                language={
                  resolveCodeLanguage(source.input.language) === 'json'
                    ? 'text'
                    : source.input.language
                }
              />
              <div className="flex flex-wrap items-center gap-2">
                {onAccept && (
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => {
                      preview.clear();
                      onAccept(candidate);
                    }}
                  >
                    {t('snippetStudio.generate.apply')}
                  </Button>
                )}
                <Button type="button" size="xs" variant="ghost" onClick={preview.clear}>
                  {t('snippetStudio.generate.dismiss')}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
