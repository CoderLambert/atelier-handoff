/**
 * @file 提供宿主与插件共享的通用只读代码与 JSON 查看器（CodeViewer）原语组件。
 * @implementation 位于 frontend/src/components/code/，内置轻量语法高亮（JSON/HTTP Headers/YAML/HTML/XML/JS/TS）、JSON 自动格式化（Pretty/Raw 切换）、可折叠结构树视图（Tree/Code 切换）、自动换行开关、行号与一键复制，零重型依赖以守住 workspace chunk 体积预算。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Braces, Check, Code2, Copy, ListTree, WrapText } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import {
  CODE_TOKEN_CLASS,
  resolveCodeLanguage,
  tokenizeLine,
  tryParseJson,
} from './code-highlighter';
import { JsonTreeView } from './json-tree-view';
import { AppTooltip } from '@components/ui/tooltip';

export interface CodeViewerProps {
  readonly code: string;
  readonly filePath?: string;
  readonly language?: string;
  readonly showLineNumbers?: boolean;
  readonly highlightLines?: readonly number[];
  readonly wrapLines?: boolean;
  readonly maxHeightClassName?: string;
  readonly className?: string;
  readonly labels?: {
    readonly copy?: string;
    readonly copied?: string;
    readonly truncated?: string;
  };
}

export const MAX_CODE_VIEWER_LINES = 4000;

export function CodeViewer({
  code,
  filePath,
  language,
  showLineNumbers = true,
  highlightLines,
  wrapLines = false,
  maxHeightClassName = 'max-h-[32rem]',
  className,
  labels,
}: CodeViewerProps) {
  const { t } = useUiTranslation('plugins');
  const [copied, setCopied] = useState(false);
  const [wrapOverride, setWrapOverride] = useState<{ base: boolean; value: boolean } | null>(null);
  const wrapEnabled = wrapOverride?.base === wrapLines ? wrapOverride.value : wrapLines;
  const [prettyJson, setPrettyJson] = useState(true);
  const [viewMode, setViewMode] = useState<'code' | 'tree'>('code');
  const [expandCommand, setExpandCommand] = useState<{
    readonly seq: number;
    readonly expand: boolean;
  }>();
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolvedLanguage = useMemo(
    () => resolveCodeLanguage(language, filePath),
    [language, filePath],
  );
  const parsedJson = useMemo(
    () => (resolvedLanguage === 'json' ? tryParseJson(code) : ({ ok: false } as const)),
    [code, resolvedLanguage],
  );
  const canUseJsonTools =
    parsedJson.ok && typeof parsedJson.value === 'object' && parsedJson.value !== null;
  const effectiveViewMode = canUseJsonTools ? viewMode : 'code';

  const displayCode = useMemo(() => {
    if (canUseJsonTools && prettyJson) {
      return parsedJson.formatted;
    }
    return code;
  }, [canUseJsonTools, code, parsedJson, prettyJson]);

  const lines = useMemo(() => displayCode.replace(/\r\n/gu, '\n').split('\n'), [displayCode]);
  const highlighted = useMemo(() => new Set(highlightLines ?? []), [highlightLines]);

  useEffect(() => {
    setCopied(false);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [code]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    },
    [],
  );

  const handleCopy = () => {
    void writeClipboardText(displayCode)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => {
          copyTimerRef.current = null;
          setCopied(false);
        }, 1500);
      })
      .catch(() => {
        setCopied(false);
      });
  };

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {filePath ? <span className="truncate font-mono font-medium">{filePath}</span> : null}
          {language ? (
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs uppercase tracking-wide text-muted-foreground">
              {language}
            </span>
          ) : null}
          <span className="text-2xs text-muted-foreground">
            {t('code.lines', { count: lines.length })}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {canUseJsonTools ? (
            <div
              role="group"
              aria-label={t('code.viewMode')}
              className="inline-flex items-center rounded-md border border-border/70 bg-background/80 p-0.5"
            >
              <button
                type="button"
                aria-pressed={effectiveViewMode === 'code'}
                onClick={() => setViewMode('code')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs transition-colors',
                  effectiveViewMode === 'code'
                    ? 'bg-muted font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Code2 className="h-3 w-3" aria-hidden="true" />
                {t('code.code')}
              </button>
              <button
                type="button"
                aria-pressed={effectiveViewMode === 'tree'}
                onClick={() => setViewMode('tree')}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs transition-colors',
                  effectiveViewMode === 'tree'
                    ? 'bg-muted font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <ListTree className="h-3 w-3" aria-hidden="true" />
                {t('code.tree')}
              </button>
            </div>
          ) : null}

          {canUseJsonTools && effectiveViewMode === 'code' ? (
            <Button
              type="button"
              size="xs"
              variant={prettyJson ? 'secondary' : 'ghost'}
              aria-pressed={prettyJson}
              onClick={() => setPrettyJson((prev) => !prev)}
            >
              <Braces className="mr-1 h-3 w-3" aria-hidden="true" />
              {prettyJson ? t('code.pretty') : t('code.raw')}
            </Button>
          ) : null}

          {canUseJsonTools && effectiveViewMode === 'tree' ? (
            <>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() =>
                  setExpandCommand((prev) => ({ seq: (prev?.seq ?? 0) + 1, expand: true }))
                }
              >
                {t('code.expandAll')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() =>
                  setExpandCommand((prev) => ({ seq: (prev?.seq ?? 0) + 1, expand: false }))
                }
              >
                {t('code.collapseAll')}
              </Button>
            </>
          ) : null}

          {effectiveViewMode === 'code' ? (
            <AppTooltip content={t('code.wrap')}>
              <Button
                type="button"
                size="xs"
                variant={wrapEnabled ? 'secondary' : 'ghost'}
                aria-pressed={wrapEnabled}
                aria-label={t('code.wrap')}
                onClick={() => setWrapOverride({ base: wrapLines, value: !wrapEnabled })}
              >
                <WrapText className="h-3 w-3" aria-hidden="true" />
              </Button>
            </AppTooltip>
          ) : null}

          <Button type="button" size="xs" variant="ghost" onClick={handleCopy}>
            {copied ? (
              <Check className="mr-1 h-3 w-3 text-success" aria-hidden="true" />
            ) : (
              <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
            )}
            {copied ? (labels?.copied ?? t('code.copied')) : (labels?.copy ?? t('code.copy'))}
          </Button>
        </div>
      </div>

      <div className={cn('overflow-auto', maxHeightClassName)}>
        {effectiveViewMode === 'tree' && parsedJson.ok ? (
          <JsonTreeView value={parsedJson.value} expandCommand={expandCommand} />
        ) : lines.length > MAX_CODE_VIEWER_LINES ? (
          <div className="flex flex-col">
            <div className="border-b border-border/60 bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground">
              {labels?.truncated ?? t('code.truncated')}
            </div>
            <pre
              className={cn(
                'p-3 font-mono text-xs leading-5',
                wrapEnabled ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
              )}
            >
              {displayCode.slice(0, 128_000)}
            </pre>
          </div>
        ) : (
          <table className="w-full border-collapse font-mono text-xs leading-5">
            <tbody>
              {lines.map((line, index) => {
                const lineNumber = index + 1;
                const isHighlighted = highlighted.has(lineNumber);
                const tokens = tokenizeLine(line, resolvedLanguage);
                return (
                  <tr
                    key={lineNumber}
                    className={cn(
                      'hover:bg-muted/35',
                      isHighlighted && 'bg-primary/10 hover:bg-primary/15',
                    )}
                  >
                    {showLineNumbers ? (
                      <td className="w-10 min-w-10 select-none border-r border-border/50 px-2 text-right align-top text-muted-foreground/80">
                        {lineNumber}
                      </td>
                    ) : null}
                    <td
                      className={cn(
                        'px-3 align-top',
                        wrapEnabled ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
                      )}
                    >
                      <code>
                        {tokens.length === 0
                          ? ' '
                          : tokens.map((token, tokenIndex) => (
                              <span key={tokenIndex} className={CODE_TOKEN_CLASS[token.kind]}>
                                {token.text}
                              </span>
                            ))}
                      </code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
