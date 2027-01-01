/**
 * @file 提供长会话的交互视图和计划任务回执披露。
 * @implementation 仅在打开时组装有界输出，复用调用方既有的类型解析与视图。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { useState, type ReactNode } from 'react';
import { useUiTranslation } from '@/i18n';
import type { ToolCall } from '@shared/types';
import {
  bindTranscriptTool,
  transcriptToolBinding,
  type TranscriptToolBinding,
} from '@/use-query/sessions/transcript-receipt';
import { useTranscriptRenderedOutput } from '@/use-query/sessions/transcript-receipt-queries';
import { Loading, TranscriptReceiptError } from '@features/inspector';

type Props = { tool: ToolCall; render: (loaded: ToolCall) => ReactNode };

function RenderedReceipt({ binding, tool, render }: Props & { binding: TranscriptToolBinding }) {
  const { t } = useUiTranslation('inspector');
  const { query, current } = useTranscriptRenderedOutput(binding);
  if (!current) return null;
  if (query.isPending) return <Loading />;
  if (query.error)
    return <TranscriptReceiptError error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data?.output === undefined) return <p role="status">{t('tool.noOutput')}</p>;
  const loaded = { ...tool, output: query.data.output, inputSummary: query.data.input ?? '' };
  return render(bindTranscriptTool(loaded, binding.scope, binding.entry));
}

export function TranscriptSpecialReceipt({ tool, render }: Props) {
  const { t } = useUiTranslation('inspector');
  const [open, setOpen] = useState(false);
  const binding = transcriptToolBinding(tool);
  if (!binding) return render(tool);
  if (!binding.entry.hasDetails || tool.status !== 'succeeded') return null;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm" data-preserve-scroll>
        {t('tool.openRenderedOutput')}
      </summary>
      {open ? <RenderedReceipt binding={binding} tool={tool} render={render} /> : null}
    </details>
  );
}
