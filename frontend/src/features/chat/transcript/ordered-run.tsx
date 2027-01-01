/**
 * @file 按运行时到达顺序展示思考过程、正文、工具和可见通知。
 * @implementation 渲染完整运行或可单独测量的行，保留正文、审批、折叠批次及按需回执，复用只读通知。
 * @updated 2027-01-01T16:57:00+08:00
 */
import { memo, useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { BookOpen, ChevronRight, Sparkles } from 'lucide-react';
import type { Permission, ToolCall } from '@shared/types';
import {
  parseRenderUiToolOutput,
  RENDER_UI_TOOL_NAME,
  type AtelierUiSpec,
} from '@shared/ui-catalog';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { transcriptToolBinding } from '@/use-query/sessions/transcript-receipt';
import { TranscriptSpecialReceipt } from './transcript-special-receipt';
import { Button } from '@components/ui/button';
import {
  ToolDetail,
  formatDuration,
  toolDisplayStatus,
  toolOutputView,
  SubagentProgress,
  groupRunWork,
} from '@features/inspector';
import {
  parseScheduledTaskFromTool,
  ScheduledRunBanner,
  ScheduledTaskCard,
} from '@features/schedules';
import { CompactRunRow } from './compact-run';
import { MessageContinuation } from './message-continuation';
import { ChatApproval, MessageFooter, RunEndSummary, UserMessageBubble } from './turn-parts';
import {
  areArrayElementsEqual,
  areOrderedTurnPropsEqual,
  isActive,
  type OrderedTurnProps,
} from './turns';
import { RenderUiCard } from '../genui';
import { Markdown } from '../markdown';
import { orderedTranscriptRows, readActivityKind, type TranscriptRow } from './ordered-model';

function TranscriptThinkingRow({
  text,
  order,
  partId,
  messageId,
  part,
  runId,
  streaming,
  onLinkClick,
}: {
  text: string;
  order: number;
  partId: string;
  messageId: string;
  part?: object;
  runId: string;
  streaming: boolean;
  onLinkClick: OrderedTurnProps['actions']['onLinkClick'];
}) {
  const { t } = useUiTranslation('chat');
  const panelId = useId();
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const open = userExpanded ?? streaming;

  return (
    <div
      className="transcript-thinking"
      data-transcript-kind="thinking"
      data-transcript-order={order}
      data-transcript-part-id={partId}
      data-message-id={messageId}
      data-run-id={runId}
      data-streaming={streaming || undefined}
    >
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="transcript-thinking-toggle"
        data-preserve-scroll
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setUserExpanded(!open)}
      >
        <Sparkles className="transcript-thinking-icon" aria-hidden="true" />
        <span>{t(streaming ? 'transcript.thinkingLive' : 'transcript.thinkingDone')}</span>
        <ChevronRight
          className={cn('transcript-thinking-chevron', open && 'is-open')}
          aria-hidden="true"
        />
      </Button>
      {open ? (
        <div id={panelId} className="transcript-thinking-body">
          <Markdown text={text} streaming={streaming} onLinkClick={onLinkClick} />
          <MessageContinuation message={part} />
        </div>
      ) : null}
    </div>
  );
}

export function TranscriptNoticeRow({
  notice,
}: Pick<Extract<TranscriptRow, { kind: 'notice' }>, 'notice'>) {
  const { t } = useUiTranslation('chat');
  return (
    <p
      className="transcript-notice"
      role="status"
      data-transcript-kind="notice"
      data-transcript-order={notice.order}
      data-transcript-notice-kind={notice.kind}
    >
      {notice.kind === 'api_error'
        ? t('transcript.apiError', { code: notice.code })
        : notice.kind === 'tool_preparing'
          ? t('transcript.toolPreparing', { name: notice.toolName })
          : notice.kind === 'tool_interrupted'
            ? t('transcript.toolInterrupted', { name: notice.toolName })
            : t('transcript.toolBlocked', { name: notice.toolName })}
    </p>
  );
}

function TranscriptToolsView({
  tools,
  permissions,
  onPermission,
  onOutput,
  children,
}: {
  tools: ToolCall[];
  permissions: Permission[];
  onPermission: (permission: Permission) => ReactNode;
  onOutput: (tool: ToolCall) => void;
  children?: (tool: ToolCall) => ReactNode;
}) {
  const { t, locale } = useUiTranslation('chat');
  const id = useId();
  const [expanded, setExpanded] = useState<boolean>();
  const [pinned, setPinned] = useState(false);
  const foldable =
    tools.length > 1 &&
    tools.every((tool) => toolDisplayStatus(tool, toolOutputView(tool)) === 'succeeded') &&
    !permissions.some((permission) => permission.status === 'pending');
  const open = !foldable || Boolean(expanded) || pinned;
  let reads = 0;
  let searches = 0;
  let from = Infinity;
  let to = -Infinity;
  if (foldable) {
    for (const tool of tools) {
      if (readActivityKind(tool) === 'read') reads += 1;
      else searches += 1;
      from = Math.min(from, Date.parse(tool.startedAt));
      to = Math.max(to, tool.endedAt ? Date.parse(tool.endedAt) : Number.NaN);
    }
  }
  const label =
    reads && searches
      ? t('transcript.readSearchSummary', { reads, searches })
      : reads
        ? t('transcript.readSummary', { count: reads })
        : t('transcript.searchSummary', { count: searches });
  return (
    <div
      className="transcript-tools"
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPinned(false);
      }}
    >
      {foldable ? (
        <Button
          key="toggle"
          className="transcript-batch-toggle"
          aria-label={label}
          type="button"
          variant="ghost"
          size="xs"
          data-preserve-scroll
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setPinned(false);
            setExpanded(!open);
          }}
        >
          <ChevronRight
            data-icon="inline-start"
            className={cn(open && 'rotate-90')}
            aria-hidden="true"
          />
          <BookOpen data-icon="inline-start" aria-hidden="true" />
          <span>{label}</span>
          {Number.isFinite(to - from) && to > from ? (
            <span className="tabular-nums">{formatDuration(to - from, locale)}</span>
          ) : null}
        </Button>
      ) : null}
      <div
        key="tools"
        id={id}
        hidden={!open}
        className="transcript-tool-list"
        onFocusCapture={() => setPinned(true)}
      >
        {/* Retain nested disclosures once the user has visited this batch. */}
        {(open || expanded !== undefined) &&
          tools.map((tool) => (
            <div
              key={tool.id}
              data-transcript-kind="tool"
              data-transcript-order={tool.transcriptOrder}
              data-run-id={tool.runId}
            >
              <ToolDetail
                tool={tool}
                variant="compact"
                automaticallyApproved={permissions.some(
                  (permission) =>
                    permission.toolCallId === tool.id && permission.decisionSource === 'automatic',
                )}
                onOutput={() => onOutput(tool)}
              />
              {permissions
                .filter(
                  (permission) =>
                    permission.toolCallId === tool.id && permission.decisionSource !== 'automatic',
                )
                .map((permission) => (
                  <div key={permission.id}>{onPermission(permission)}</div>
                ))}
              {children?.(tool)}
            </div>
          ))}
      </div>
    </div>
  );
}

// Streaming text rebuilds row arrays, but TanStack Query preserves unchanged entities.
const TranscriptTools = memo(
  TranscriptToolsView,
  (prev, next) =>
    prev.onPermission === next.onPermission &&
    prev.onOutput === next.onOutput &&
    prev.children === next.children &&
    areArrayElementsEqual(prev.tools, next.tools) &&
    areArrayElementsEqual(prev.permissions, next.permissions),
);

export interface OrderedRunWindow {
  readonly kind: 'head' | 'row' | 'tail';
  readonly row?: TranscriptRow;
  readonly lastContentOrder?: number;
  readonly firstUserKey?: string;
  readonly lastRowKey?: string;
}

type OrderedRunProps = OrderedTurnProps & { window?: OrderedRunWindow };

export const OrderedRun = memo(
  function OrderedRun(props: OrderedRunProps) {
    const { t } = useUiTranslation('chat');
    const { turn, sessionId, actions, hasFork, window } = props;
    const { slice, hasGlobalLastMessage, lastRealMessageId } = turn;
    const { run, messages, tools, permissions, subagents, attachments, contextRestarted } = slice;
    const { onPermission, onOutput, onOpenSchedule, onLinkClick } = actions;
    const onTrace = () => actions.onTrace(run.id);
    const renderPermission = useCallback(
      (item: Permission) => <ChatApproval permission={item} onPermission={onPermission} />,
      [onPermission],
    );
    const rows = useMemo(
      () =>
        window
          ? window.row
            ? [window.row]
            : []
          : orderedTranscriptRows(run, messages, tools, permissions),
      [run, messages, tools, permissions, window],
    );
    const work = useMemo(
      () => groupRunWork({ session: { id: sessionId }, tools, permissions, subagents }, run),
      [sessionId, tools, permissions, subagents, run],
    );
    const permissionsByTool = new Map<string, Permission[]>();
    for (const item of work.permissions) {
      const list = permissionsByTool.get(item.toolCallId);
      if (list) list.push(item);
      else permissionsByTool.set(item.toolCallId, [item]);
    }
    const childByTool = new Map(work.subagents.map((group) => [group.id, group]));
    const childProgress = (groups: typeof work.subagents) => (
      <SubagentProgress
        groups={groups}
        run={run}
        onPermission={onPermission}
        onToolOutput={onOutput}
        onTrace={onTrace}
      />
    );
    const positionedToolIds = new Set(
      work.tools.filter((tool) => tool.transcriptOrder !== undefined).map((tool) => tool.id),
    );
    const latestContentOrder = window
      ? window.lastContentOrder
      : rows.findLast((row) => row.kind === 'text' || row.kind === 'user')?.order;
    const firstUserKey = window
      ? window.firstUserKey
      : rows.find((row) => row.kind === 'user')?.key;
    const latestRowKey = window ? window.lastRowKey : rows.at(-1)?.key;
    const scheduleCards = useMemo(
      () =>
        tools
          .map((tool) => parseScheduledTaskFromTool(tool))
          .filter((task): task is NonNullable<typeof task> => task !== undefined),
      [tools],
    );
    const resolveBaseUiSpec = useCallback(
      (targetToolId?: string): AtelierUiSpec | undefined => {
        const candidates = tools.filter(
          (item) => item.name === RENDER_UI_TOOL_NAME && item.status === 'succeeded',
        );
        const target = targetToolId
          ? candidates.find((item) => item.id === targetToolId)
          : candidates.at(-1);
        if (!target) return undefined;
        const parsed = parseRenderUiToolOutput(target.output);
        return parsed.ok ? parsed.data.spec : undefined;
      },
      [tools],
    );
    const renderUi = (tool: ToolCall, loaded: ToolCall) => (
      <RenderUiCard
        tool={loaded}
        disabled={props.archived || props.submitting}
        resolveBaseSpec={resolveBaseUiSpec}
        canOpenFile={props.canOpenUiFile ?? true}
        canOpenPanel={props.canOpenUiFile ?? true}
        canCreateTicketDraft={props.canOpenUiFile ?? true}
        onOutput={() => onOutput(tool)}
        onLinkClick={onLinkClick}
        onSendUiReply={actions.onSendUiReply}
        onOpenUiFile={actions.onOpenUiFile}
        onOpenUiUrl={actions.onOpenUiUrl}
        onOpenUiPanel={actions.onOpenUiPanel}
        onCreateTicketDraft={actions.onCreateTicketDraft}
      />
    );
    if (run.purpose === 'compact') {
      return <CompactRunRow slice={slice} actions={actions} />;
    }
    return (
      <section className="ordered-run" data-run-id={run.id}>
        {(!window || window.kind === 'head') && run.scheduleMeta ? (
          <ScheduledRunBanner meta={run.scheduleMeta} onOpen={onOpenSchedule} />
        ) : null}
        {rows.map((row) => (
          <div key={row.key}>
            {row.kind === 'ui' ? (
              row.tool.status === 'succeeded' ? (
                <TranscriptSpecialReceipt
                  tool={row.tool}
                  render={(loaded) => renderUi(row.tool, loaded)}
                />
              ) : (
                renderUi(row.tool, row.tool)
              )
            ) : row.kind === 'tool' ? (
              <TranscriptTools
                tools={row.tools}
                permissions={row.tools.flatMap((tool) => permissionsByTool.get(tool.id) ?? [])}
                onPermission={renderPermission}
                onOutput={onOutput}
              >
                {row.tools.some(
                  (tool) =>
                    childByTool.has(tool.id) ||
                    transcriptToolBinding(tool)?.entry.presentation === 'scheduled-task',
                )
                  ? (tool) => {
                      const group = childByTool.get(tool.id);
                      const scheduled =
                        transcriptToolBinding(tool)?.entry.presentation === 'scheduled-task';
                      return (
                        <>
                          {group ? childProgress([group]) : null}
                          {scheduled ? (
                            <TranscriptSpecialReceipt
                              tool={tool}
                              render={(loaded) => {
                                const task = parseScheduledTaskFromTool(loaded);
                                return task ? (
                                  <ScheduledTaskCard task={task} onOpen={onOpenSchedule} />
                                ) : null;
                              }}
                            />
                          ) : null}
                        </>
                      );
                    }
                  : undefined}
              </TranscriptTools>
            ) : row.kind === 'notice' ? (
              row.notice.kind === 'tool_preparing' &&
              row.notice.toolName === RENDER_UI_TOOL_NAME ? (
                <RenderUiCard
                  resolveBaseSpec={resolveBaseUiSpec}
                  tool={{
                    id: row.notice.toolCallId,
                    runId: run.id,
                    sessionId,
                    name: row.notice.toolName,
                    transcriptOrder: row.notice.order,
                    inputSummary: row.notice.inputPreview ?? '',
                    status: 'running',
                    output: '',
                    startedAt: row.notice.at,
                    endedAt: null,
                  }}
                  disabled={true}
                  canOpenFile={false}
                  onOutput={onOutput}
                  onLinkClick={onLinkClick}
                />
              ) : (
                <TranscriptNoticeRow notice={row.notice} />
              )
            ) : row.kind === 'thinking' ? (
              <TranscriptThinkingRow
                text={row.text}
                order={row.order}
                partId={row.key}
                messageId={row.message.id}
                part={row.message.transcriptParts?.find((part) => part.id === row.key)}
                runId={run.id}
                streaming={isActive(run) && row.key === latestRowKey}
                onLinkClick={onLinkClick}
              />
            ) : (
              <article
                className={cn(
                  'message',
                  row.kind === 'text' ? 'assistant-message' : 'user-message',
                )}
                aria-label={t(row.kind === 'text' ? 'conversation.assistant' : 'conversation.you')}
                data-message-id={row.message.id}
                data-run-id={run.id}
                data-transcript-kind={row.kind}
                data-last-message={
                  (row.order === latestContentOrder && hasGlobalLastMessage) || undefined
                }
                data-transcript-order={row.order}
                data-transcript-part-id={row.kind === 'text' ? row.key : undefined}
              >
                <div className="message-body">
                  {row.kind === 'text' ? (
                    <Markdown
                      text={row.text}
                      streaming={isActive(run) && row.footer}
                      onLinkClick={onLinkClick}
                    />
                  ) : (
                    <UserMessageBubble
                      initial={firstUserKey === row.key}
                      text={row.text}
                      run={run}
                      attachments={attachments}
                      contextRestarted={hasFork && contextRestarted}
                    />
                  )}
                  {row.footer ? <MessageContinuation message={row.message} /> : null}
                  {row.footer ? (
                    <MessageFooter
                      message={row.message}
                      at={row.at}
                      hasSubsequent={row.message.id !== lastRealMessageId}
                      streaming={isActive(run)}
                      state={props}
                    />
                  ) : null}
                </div>
              </article>
            )}
          </div>
        ))}
        {!window || window.kind === 'tail' ? (
          <>
            {childProgress(work.subagents.filter((group) => !positionedToolIds.has(group.id)))}
            {work.permissions
              .filter(
                (permission) =>
                  !positionedToolIds.has(permission.toolCallId) &&
                  permission.decisionSource !== 'automatic',
              )
              .map((permission) => (
                <div key={permission.id}>{renderPermission(permission)}</div>
              ))}
            {scheduleCards.length > 0 && (
              <div className="schedule-chat-cards">
                {scheduleCards.map((task) => (
                  <ScheduledTaskCard key={task.id} task={task} onOpen={onOpenSchedule} />
                ))}
              </div>
            )}
            <RunEndSummary slice={slice} state={props} />
          </>
        ) : null}
      </section>
    );
  },
  (previous, next) => previous.window === next.window && areOrderedTurnPropsEqual(previous, next),
);
