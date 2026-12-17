/**
 * @file 提供宿主与插件共享的通用只读代码查看器（CodeViewer）原语组件。
 * @implementation 位于 frontend/src/components/code/，支持行号、指定行高亮、换行切换与一键复制（含异常兜底与卸载定时清理），零重型依赖以守住 workspace chunk 体积预算。
 * @updated 2026-12-17T23:02:00+08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';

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
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lines = useMemo(() => code.replace(/\r\n/gu, '\n').split('\n'), [code]);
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
    void writeClipboardText(code)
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
      <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {filePath ? <span className="truncate font-mono font-medium">{filePath}</span> : null}
          {language ? (
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {language}
            </span>
          ) : null}
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={handleCopy}>
          {copied ? (
            <Check className="mr-1 h-3 w-3 text-success" aria-hidden="true" />
          ) : (
            <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
          )}
          {copied ? (labels?.copied ?? t('code.copied')) : (labels?.copy ?? t('code.copy'))}
        </Button>
      </div>
      <div className={cn('overflow-auto', maxHeightClassName)}>
        {lines.length > MAX_CODE_VIEWER_LINES ? (
          <div className="flex flex-col">
            <div className="border-b border-border/60 bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground">
              {labels?.truncated ?? t('code.truncated')}
            </div>
            <pre
              className={cn(
                'p-3 font-mono text-xs leading-5',
                wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
              )}
            >
              {code.slice(0, 128_000)}
            </pre>
          </div>
        ) : (
          <table className="w-full border-collapse font-mono text-xs leading-5">
            <tbody>
              {lines.map((line, index) => {
                const lineNumber = index + 1;
                const isHighlighted = highlighted.has(lineNumber);
                return (
                  <tr key={lineNumber} className={cn(isHighlighted && 'bg-primary/10')}>
                    {showLineNumbers ? (
                      <td className="min-w-10 select-none border-r border-border/50 px-2 text-right align-top text-muted-foreground">
                        {lineNumber}
                      </td>
                    ) : null}
                    <td
                      className={cn(
                        'px-3 align-top',
                        wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
                      )}
                    >
                      <code>{line || ' '}</code>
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
