/**
 * @file 渲染代码片段的实时展开预览、派生占位符变量表与 O(N) 实时诊断结果。
 * @implementation 复用 renderSnippetPreview、extractSnippetVariables 与 diagnoseSnippetItem，保证编辑态预览与补全弹窗效果完全一致。
 * @updated 2026-12-30T16:33:00+08:00
 */
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  extractSnippetVariables,
  normalizeSnippetBody,
  type PluginSnippetItem,
  type SnippetDiagnostic,
} from '@shared/editor-extensions';
import { renderSnippetPreview } from '@components/code/extensions/snippet-pack';
import { Badge } from '@components/ui/badge';
import { useUiTranslation } from '@/i18n';

export interface SnippetPreviewPaneProps {
  readonly snippet: PluginSnippetItem | null;
  readonly diagnostics: readonly SnippetDiagnostic[];
}

export function SnippetPreviewPane({ snippet, diagnostics }: SnippetPreviewPaneProps) {
  const { t } = useUiTranslation('workbench');

  if (!snippet) {
    return (
      <aside className="flex w-80 shrink-0 flex-col border-l border-border bg-muted/10 p-4">
        <p className="text-xs text-muted-foreground">{t('snippetStudio.emptySnippets')}</p>
      </aside>
    );
  }

  const bodyStr = normalizeSnippetBody(snippet.body);
  const rendered = renderSnippetPreview(bodyStr);
  const variables = extractSnippetVariables(bodyStr);

  return (
    <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-muted/10 p-3">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-foreground">{t('snippetStudio.preview.title')}</h3>
        <pre className="max-h-52 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-xs leading-relaxed text-foreground">
          <code>{rendered || ' '}</code>
        </pre>
      </section>

      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-foreground">
            {t('snippetStudio.preview.variables')}
          </h3>
          <Badge variant="outline" className="px-1.5 py-0 text-xs">
            {variables.length}
          </Badge>
        </div>
        {variables.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('snippetStudio.preview.noVariables')}</p>
        ) : (
          <div className="flex flex-col gap-1">
            {variables.map((v) => (
              <div
                key={v.index}
                className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1 text-xs"
              >
                <span className="font-mono font-medium text-primary">${v.index}</span>
                <span className="truncate font-mono text-muted-foreground">
                  {v.choices
                    ? v.choices.join(' | ')
                    : (v.defaultValue ??
                      (v.hasTransform
                        ? t('snippetStudio.preview.kindTransform')
                        : t('snippetStudio.preview.kindTabstop')))}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-foreground">
            {t('snippetStudio.diagnostics.title')}
          </h3>
          <Badge
            variant={diagnostics.some((d) => d.severity === 'error') ? 'destructive' : 'outline'}
            className="px-1.5 py-0 text-xs"
          >
            {diagnostics.length}
          </Badge>
        </div>
        {diagnostics.length === 0 ? (
          <div className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            <span>{t('snippetStudio.diagnostics.clean')}</span>
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {diagnostics.map((d, idx) => (
              <li
                key={`${d.code}-${idx}`}
                className="flex items-start gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
              >
                {d.severity === 'error' ? (
                  <AlertCircle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                ) : d.severity === 'warning' ? (
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning"
                    aria-hidden="true"
                  />
                ) : (
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs font-medium text-muted-foreground">
                    {d.code}
                  </div>
                  <p className="break-words text-foreground">{d.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
