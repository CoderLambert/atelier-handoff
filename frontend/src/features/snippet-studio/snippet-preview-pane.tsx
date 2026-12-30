/**
 * @file 渲染代码片段的实时展开预览、派生占位符变量表与 O(N) 实时诊断结果。
 * @implementation 复用 renderSnippetPreview、extractSnippetVariables 与 diagnoseSnippetItem，采用静默工具感右栏检查器布局，确保长代码可独立滚动且零截断。
 * @updated 2026-12-30T05:22:00-08:00
 */
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import {
  extractSnippetVariables,
  normalizeSnippetBody,
  normalizeSnippetPrefixes,
  type PluginSnippetItem,
  type SnippetDiagnostic,
} from '@shared/editor-extensions';
import { CODE_TOKEN_CLASS, tokenizeLine } from '@components/code/code-highlighter';
import {
  formatImportSpecPreview,
  renderSnippetPreview,
} from '@components/code/extensions/snippet-pack';
import { Badge } from '@components/ui/badge';
import { useUiTranslation } from '@/i18n';

export interface SnippetPreviewPaneProps {
  readonly snippet: PluginSnippetItem | null;
  readonly language?: string;
  readonly diagnostics: readonly SnippetDiagnostic[];
}

export function SnippetPreviewPane({ snippet, language, diagnostics }: SnippetPreviewPaneProps) {
  const { t } = useUiTranslation('workbench');

  if (!snippet) {
    return (
      <aside className="flex min-h-0 flex-col items-center justify-center border-l border-border bg-muted/20 p-4 text-center">
        <p className="text-xs text-muted-foreground">{t('snippetStudio.emptySnippets')}</p>
      </aside>
    );
  }

  const bodyStr = normalizeSnippetBody(snippet.body);
  const rendered = renderSnippetPreview(bodyStr);
  const variables = extractSnippetVariables(bodyStr);
  const primaryPrefix = normalizeSnippetPrefixes(snippet.prefix)[0] ?? '';
  const hasError = diagnostics.some((d) => d.severity === 'error');

  return (
    <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-l border-border bg-muted/20 p-3.5">
      <section className="flex flex-col gap-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="whitespace-nowrap text-xs font-medium text-foreground">
              {t('snippetStudio.preview.title')}
            </h3>
            {language ? (
              <span className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                {language}
              </span>
            ) : null}
          </div>
          {primaryPrefix ? (
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs font-medium text-primary">
                {primaryPrefix}
              </span>
            </div>
          ) : null}
        </div>
        <pre className="max-h-64 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground">
          <code>
            {rendered
              ? rendered.split('\n').map((line, lineIdx, arr) => {
                  const tokens = tokenizeLine(line, (language ?? '').trim().toLowerCase());
                  return (
                    <span key={lineIdx}>
                      {tokens.length > 0
                        ? tokens.map((tok, tokIdx) => (
                            <span key={tokIdx} className={CODE_TOKEN_CLASS[tok.kind]}>
                              {tok.text}
                            </span>
                          ))
                        : null}
                      {lineIdx < arr.length - 1 ? '\n' : null}
                    </span>
                  );
                })
              : ' '}
          </code>
        </pre>
      </section>

      {snippet.imports && snippet.imports.length > 0 ? (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-foreground">
              {t('snippetStudio.preview.imports')}
            </h3>
            <Badge variant="outline" className="px-1.5 py-0 text-xs tabular-nums">
              {snippet.imports.length}
            </Badge>
          </div>
          <pre className="max-h-36 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-xs leading-relaxed text-foreground">
            <code>
              {snippet.imports.map((spec, idx, arr) => {
                const line = formatImportSpecPreview(spec, language ?? 'typescript');
                const tokens = tokenizeLine(line, (language ?? 'typescript').trim().toLowerCase());
                return (
                  <span key={`${spec.module}-${idx}`}>
                    {tokens.length > 0
                      ? tokens.map((tok, tokIdx) => (
                          <span key={tokIdx} className={CODE_TOKEN_CLASS[tok.kind]}>
                            {tok.text}
                          </span>
                        ))
                      : line}
                    {idx < arr.length - 1 ? '\n' : null}
                  </span>
                );
              })}
            </code>
          </pre>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-foreground">
            {t('snippetStudio.preview.variables')}
          </h3>
          <Badge variant="outline" className="px-1.5 py-0 text-xs tabular-nums">
            {variables.length}
          </Badge>
        </div>
        {variables.length === 0 ? (
          <p className="rounded-md border border-dashed border-border/80 px-2.5 py-2 text-xs text-muted-foreground">
            {t('snippetStudio.preview.noVariables')}
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {variables.map((v) => (
              <div
                key={v.index}
                className="flex items-center justify-between gap-2 rounded-md border border-border/80 bg-background px-2.5 py-1.5 text-xs"
              >
                <span className="shrink-0 font-mono font-medium text-primary">${v.index}</span>
                <span className="truncate font-mono text-xs text-muted-foreground">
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

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-foreground">
            {t('snippetStudio.diagnostics.title')}
          </h3>
          <Badge
            variant={hasError ? 'destructive' : 'outline'}
            className="px-1.5 py-0 text-xs tabular-nums"
          >
            {diagnostics.length}
          </Badge>
        </div>
        {diagnostics.length === 0 ? (
          <div className="flex items-center gap-2 rounded-md border border-border/80 bg-background px-2.5 py-2 text-xs text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            <span>{t('snippetStudio.diagnostics.clean')}</span>
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {diagnostics.map((d, idx) => (
              <li
                key={`${d.code}-${idx}`}
                className="flex items-start gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs"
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
                  <p className="mt-0.5 break-words leading-snug text-foreground">{d.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
