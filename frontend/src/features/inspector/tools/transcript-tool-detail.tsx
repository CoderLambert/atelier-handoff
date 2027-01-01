/**
 * @file 展示长会话中的工具详情、完整输出、Read 图片和 Bash 日志。
 * @implementation 按范围和修订加载命令与原生差异，按需读取分页正文或媒体。
 * @updated 2027-01-01T20:20:25+08:00
 */
import { useEffect, type ReactNode } from 'react';
import { parseNativeTool } from '@shared/sessions/interop/native-tool';
import type { ToolCall } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import {
  isTranscriptTargetUnavailable,
  useTranscriptReceipt,
} from '@/use-query/sessions/transcript-receipt-queries';
import type { TranscriptToolBinding } from '@/use-query/sessions/transcript-receipt';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Loading, formatDate, formatDuration, preClass } from '../shared';
import { toolOutputMessage, toolOutputPresentation, toolOutputView } from './detail-format';
import {
  TranscriptReceiptContent,
  TranscriptReceiptError,
  TranscriptReceiptMedia,
  TranscriptReceiptPages,
} from './transcript-receipt-content';

type ToolDetailIdentity = {
  binding: TranscriptToolBinding;
  tool: ToolCall;
};

function presentationFor(tool: ToolCall, binding: TranscriptToolBinding) {
  const status = binding.entry.savedLog;
  return toolOutputPresentation(status ? { ...tool, bashLog: { status } } : tool);
}

export function ScopedToolDetailBody({
  binding,
  tool,
  actions,
  variant = 'default',
  onOutput,
}: ToolDetailIdentity & {
  actions?: ReactNode;
  variant?: 'default' | 'compact';
  onOutput?: () => void;
}) {
  const { t } = useUiTranslation('inspector');
  const { query, current } = useTranscriptReceipt(binding);
  if (!current) return null;
  const entry = binding.entry;
  const image = entry.presentation === 'read-image';
  const log = entry.savedLog === 'complete' || entry.savedLog === 'partial';
  const presentation = presentationFor(tool, binding);
  const sections = query.error ? undefined : query.data?.sections;
  const output = sections?.find(({ kind }) => kind === 'output')?.content;
  const hasFullOutput = image || log || output?.format === 'reference';
  const native = parseNativeTool(tool.name, tool.inputSummary);
  const shell = native && tool.name === 'commandExecution';
  const command = sections?.find(({ kind }) => kind === 'command')?.content;
  const labels = {
    input: t(shell ? 'tool.command' : 'tool.parameters'),
    command: t('tool.command'),
    output: t(log ? 'tool.sdkPreview' : shell ? 'tool.mergedOutput' : 'tool.output'),
  };
  const waiting = tool.status === 'running' || tool.status === 'awaiting_permission';
  return (
    <div className="tool-detail__body" data-variant={variant} aria-busy={query.isFetching}>
      <p className="tool-detail__meta">
        <time dateTime={tool.startedAt}>{formatDate(tool.startedAt)}</time>
        <span>
          {formatDuration(
            tool.endedAt ? Date.parse(tool.endedAt) - Date.parse(tool.startedAt) : null,
          )}
        </span>
        <span className="tool-detail__id">{tool.id}</span>
      </p>
      {actions}
      {presentation.scope ? <p className="tool-detail__notice">{presentation.scope}</p> : null}
      {entry.exitCode !== undefined ? (
        <p className="tool-detail__notice">
          {entry.exitCode === null
            ? t('tool.notProvided')
            : t('tool.exitCodeSummary', { code: entry.exitCode })}
        </p>
      ) : null}
      {query.isPending ? <Loading /> : null}
      {query.error ? (
        <TranscriptReceiptError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {sections?.map(({ kind, content }) => {
        if (kind !== 'command' && kind !== 'input' && kind !== 'output') return null;
        const input =
          native && kind === 'input' && content.format === 'inline'
            ? parseNativeTool(tool.name, content.text)
            : undefined;
        if (shell && input && command?.format === 'inline' && command.text === input.summary)
          return null;
        return (
          <TranscriptReceiptContent
            key={kind}
            binding={binding}
            label={labels[kind]}
            text={input ? { format: 'inline', text: input.summary } : content}
            codex={
              native && kind === 'input'
                ? 'input'
                : native && tool.name === 'fileChange' && kind === 'output'
                  ? 'diff'
                  : undefined
            }
          />
        );
      })}
      {sections && image ? <TranscriptReceiptMedia binding={binding} view="image" /> : null}
      {sections && !output && !image ? (
        <p role={waiting ? 'status' : undefined} className="tool-detail__notice">
          {toolOutputMessage(tool, toolOutputView(tool))}
        </p>
      ) : null}
      {sections && onOutput && hasFullOutput ? (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={onOutput}>
            {image ? t('tool.openImage') : presentation.actionLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function ScopedToolOutputDialog({
  binding,
  tool,
  onOpenChange,
}: ToolDetailIdentity & { onOpenChange: (open: boolean) => void }) {
  const { t } = useUiTranslation('inspector');
  const { query, current } = useTranscriptReceipt(binding);
  useEffect(() => {
    if (!current || isTranscriptTargetUnavailable(query.error)) onOpenChange(false);
  }, [current, query.error, onOpenChange]);
  if (!current) return null;
  const image = binding.entry.presentation === 'read-image';
  const log = binding.entry.savedLog === 'complete' || binding.entry.savedLog === 'partial';
  const presentation = presentationFor(tool, binding);
  const output = query.error
    ? undefined
    : query.data?.sections.find(({ kind }) => kind === 'output')?.content;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="tool-output-dialog">
        <DialogHeader>
          <DialogTitle>{image ? t('tool.imageOutput') : presentation.title}</DialogTitle>
          <DialogDescription>
            {tool.name}
            {presentation.scope ? ` · ${presentation.scope}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="tool-output-dialog__reader" aria-busy={query.isFetching}>
          {query.isPending ? <Loading /> : null}
          {query.error ? (
            <TranscriptReceiptError error={query.error} onRetry={() => void query.refetch()} />
          ) : null}
          {query.data && !query.error ? (
            image || log ? (
              <TranscriptReceiptMedia
                binding={binding}
                view={image ? 'image' : 'bash-log'}
                downloadLabel={image ? t('tool.downloadSaved') : presentation.downloadLabel}
              />
            ) : output?.format === 'reference' ? (
              <TranscriptReceiptPages
                binding={binding}
                reference={output}
                codex={
                  tool.name === 'fileChange' && parseNativeTool(tool.name, tool.inputSummary)
                    ? 'diff'
                    : undefined
                }
                label={t('tool.outputContents')}
              />
            ) : (
              <pre aria-label={t('tool.outputContents')} className={preClass} tabIndex={0}>
                {output?.text || t('tool.emptyOutput')}
              </pre>
            )
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
