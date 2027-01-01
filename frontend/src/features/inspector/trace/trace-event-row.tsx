/**
 * @file 渲染运行轨迹面板中的单条可折叠事件行与分类筛选选项。
 * @implementation 按会话和运行核实子任务事件后展示其标题和进度，保留工具详情或原始载荷。
 * @updated 2027-01-01T20:36:00+08:00
 */
import { subagentSchema } from '@shared/run/subagents';
import { useState } from 'react';
import { useUiTranslation } from '@/i18n';
import type { RunEvent, ToolCall } from '@shared/types';
import { ToolDetailBody, toolCallSummary } from '../tools/detail';
import { eventName, formatDate, preClass } from '../shared';
import { AppTooltip } from '@components/ui/tooltip';

export const TRACE_EVENT_CATEGORIES = [
  { value: '', labelKey: 'trace.allEvents' },
  { value: 'run', labelKey: 'common.run' },
  { value: 'sdk', labelKey: 'trace.sdkCategory' },
  { value: 'harness', labelKey: 'trace.progress' },
  { value: 'tool', labelKey: 'trace.tool' },
  { value: 'subagent', labelKey: 'trace.subtask' },
  { value: 'permission', labelKey: 'trace.approval' },
  { value: 'mcp', labelKey: 'trace.mcpCategory' },
  { value: 'skill', labelKey: 'trace.skillCategory' },
  { value: 'artifact', labelKey: 'common.artifacts' },
  { value: 'process', labelKey: 'trace.process' },
  { value: 'usage', labelKey: 'trace.usage' },
  { value: 'plan', labelKey: 'trace.plan' },
  { value: 'extensions', labelKey: 'trace.extension' },
] as const;

export function TraceEvent({
  event,
  stopSequence,
  tool,
  automaticallyApproved,
  onOutput,
}: {
  event: RunEvent;
  stopSequence?: number;
  tool?: ToolCall;
  automaticallyApproved: boolean;
  onOutput: (tool: ToolCall) => void;
}) {
  const { t } = useUiTranslation('inspector');
  const [open, setOpen] = useState(false);
  const name = eventName(event.type);
  let label = name;
  if (event.type === 'sdk.api_retry') {
    if (
      event.payload.afterStopRequested === true ||
      (stopSequence !== undefined && event.seq > stopSequence)
    )
      label = `${name} · ${t('trace.retryAfterStop')}`;
    else if (stopSequence !== undefined) label = `${name} · ${t('trace.retryBeforeStop')}`;
  } else if (event.type.startsWith('subagent.')) {
    const child = subagentSchema.safeParse(event.payload.subagent).data;
    if (child && child.sessionId === event.sessionId && child.runId === event.runId)
      label = [name, child.title, child.summary?.slice(0, 180)].filter(Boolean).join(' · ');
  } else if (tool) label = `${name} · ${toolCallSummary(tool)}`;
  else if (event.type === 'permission.resolved' && event.payload.decisionSource === 'automatic')
    label = t('trace.approvedOperation');
  else if (event.type.startsWith('harness.') && typeof event.payload.summary === 'string')
    label = `${event.payload.kind === 'stalled' || event.type === 'harness.stalled' ? t('trace.stalled') : t('trace.progress')} · ${event.payload.summary}`;
  else if (event.type === 'sdk.initialized' && typeof event.payload.model === 'string')
    label = `${name} · ${event.payload.model}`;
  else if (event.type === 'skills.discovered' && typeof event.payload.count === 'number')
    label = `${name} · ${t('trace.skillAvailable', { count: event.payload.count })}`;
  else if (event.type === 'tool.blocked' && typeof event.payload.tool === 'string')
    label = `${name} · ${event.payload.tool}`;
  else if (event.type === 'run.finished' && typeof event.payload.reason === 'string')
    label = `${name} · ${event.payload.reason}`;
  else if (event.type === 'run.acceptance_checked' && event.payload.correctionRequested === true)
    label = t('event.acceptanceCorrection');
  else if (event.type === 'run.acceptance_checked' && event.payload.phase === 'recheck')
    label = t('event.acceptanceRecheck');
  return (
    <details
      className="group"
      data-event-type={event.type}
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 text-xs hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <AppTooltip content={label}>
          <span className="min-w-0 truncate">{label}</span>
        </AppTooltip>
        <time dateTime={event.at} className="shrink-0 text-2xs text-muted-foreground">
          {formatDate(event.at)}
        </time>
      </summary>
      {open ? (
        <div className="min-w-0 px-4 pb-4">
          {tool ? (
            <ToolDetailBody
              tool={tool}
              automaticallyApproved={automaticallyApproved}
              onOutput={() => onOutput(tool)}
            />
          ) : (
            <pre className={preClass}>
              {JSON.stringify(
                {
                  type: event.type,
                  sequence: event.seq,
                  timestamp: event.at,
                  payload: event.payload,
                },
                null,
                2,
              )}
            </pre>
          )}
        </div>
      ) : null}
    </details>
  );
}
