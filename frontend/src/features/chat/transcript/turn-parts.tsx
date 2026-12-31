/**
 * @file 有序对话与旧历史共用的气泡、消息页脚、审批及运行结果。
 * @implementation 保留消息操作与时间格式，校验最近用户消息对应的验收回执，将显式点名呈现为独立于任务状态的历史徽章。
 * @updated 2026-12-31T22:47:00+08:00
 */
import { useMemo } from 'react';
import { Activity, Bot, File, FileCode2, Folder, RotateCcw, Shield } from 'lucide-react';
import type { Message, Permission, Run, ToolCall } from '@shared/types';
import { acceptanceReceipt } from '@shared/run/acceptance';
import { looksLikeFileReference } from '@/app/workspace/composer-insert';
import { useUiTranslation } from '@/i18n';
import { agentMentions, messageQuoteLines } from '@features/extensions';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { AdvisorSnapshotPill } from '@features/advisors';
import { ArtifactAction, permissionOperation, StatusBadge } from '@features/inspector';
import { AttachmentPreview } from '../attachment-preview';
import { isActive, recoverable, type RunSlice, type TurnActions, type TurnState } from './turns';
import { hasMessageForkAnchor, MessageActions } from '../messages/actions';
import { RunLiveStatus } from '../run/live-status';
import { RunSummary } from '../run/progress';
import { toolLabel } from '../run/stage';
import { TaskPlan } from '../plan/task-plan';
import { AppTooltip } from '@components/ui/tooltip';

export function formatMessageTime(value: string, timeFormat: Intl.DateTimeFormat) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : timeFormat.format(parsed);
}

function BrowserToolNotice({
  tools,
  onTrace,
}: {
  tools: readonly ToolCall[];
  onTrace: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const browserTools = tools.filter((tool) => tool.name.startsWith('mcp__atelier__browser_'));
  const last = browserTools.findLast((tool) => tool.status === 'failed');
  if (!last) return null;
  const continued = browserTools.some(
    (tool) => tool.status === 'succeeded' && last.endedAt && tool.startedAt >= last.endedAt,
  );
  return (
    <section
      className="run-recovery"
      data-status="failed"
      aria-label={t('conversation.browserIssue')}
    >
      <div role="status">
        <strong>{t('conversation.toolFailed', { name: toolLabel(last.name, t) })}</strong>
        <p className="break-words">{last.output.slice(0, 550) || t('conversation.traceHelp')}</p>
        {continued ? <p>{t('conversation.browserContinued')}</p> : null}
      </div>
      <div className="run-recovery-actions">
        <Button type="button" variant="outline" size="sm" onClick={onTrace}>
          <Activity data-icon="inline-start" aria-hidden="true" />
          {t('conversation.browserTrace')}
        </Button>
      </div>
    </section>
  );
}

function RunResult({
  run,
  hasText,
  acceptanceLabel,
  retryDisabled,
  onRetry,
  onTrace,
}: {
  run: Run;
  hasText: boolean;
  acceptanceLabel?: string;
  retryDisabled: boolean;
  onRetry: (id: string) => void;
  onTrace: (id: string) => void;
}) {
  const { t } = useUiTranslation('chat');
  if (isActive(run)) return null;
  const canRetry = recoverable(run);
  const detail =
    run.status === 'stopped' ? t('conversation.stoppedReason') : run.error || run.reason;
  if (!acceptanceLabel && !canRetry && !run.error && !run.reason) return null;
  const title = canRetry
    ? hasText
      ? t('conversation.partialReply')
      : t('conversation.incompleteReply')
    : t('conversation.executionResult');
  return (
    <section
      className="run-recovery"
      data-status={run.status}
      aria-label={t('conversation.runResult')}
    >
      <div className="run-recovery-heading">
        <strong>{acceptanceLabel ?? title}</strong>
        <div className="run-recovery-actions">
          <Button type="button" variant="outline" size="sm" onClick={() => onTrace(run.id)}>
            <Activity data-icon="inline-start" aria-hidden="true" />
            {t('conversation.viewTrace')}
          </Button>
          {canRetry ? (
            <Button
              type="button"
              size="sm"
              disabled={retryDisabled}
              onClick={() => onRetry(run.id)}
            >
              <RotateCcw data-icon="inline-start" aria-hidden="true" />
              {t('conversation.resumeReadOnly')}
            </Button>
          ) : null}
        </div>
      </div>
      {detail ? <p>{detail}</p> : null}
      {canRetry ? <p>{t('conversation.retryHelp')}</p> : null}
    </section>
  );
}

export function renderMentionText(text: string, keyPrefix: string): React.ReactNode[] {
  const mentions = agentMentions(text);
  if (!mentions.length) return renderFiles(text, keyPrefix);
  const nodes: React.ReactNode[] = [];
  let offset = 0;
  for (const { start, end, slug } of mentions) {
    if (start > offset)
      nodes.push(...renderFiles(text.slice(offset, start), `${keyPrefix}:${offset}`));
    nodes.push(
      <Badge key={`${keyPrefix}:agent:${start}`} variant="secondary" data-agent-mention={slug}>
        <Bot aria-hidden="true" data-icon="inline-start" />
        {text.slice(start, end)}
      </Badge>,
    );
    offset = end;
  }
  if (offset < text.length)
    nodes.push(...renderFiles(text.slice(offset), `${keyPrefix}:${offset}`));
  return nodes;
}

function renderFiles(text: string, keyPrefix: string) {
  const regex =
    /(?:^|(?<=[\s(\["']))@([a-zA-Z0-9_\-./]+(?::L\d+(?:-L\d+)?)?)(?=[,.;:!?)\]"'\s]|$)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const fullMatch = match[0];
    const rawPath = match[1];
    if (!rawPath || !looksLikeFileReference(rawPath)) continue;

    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const isDir = rawPath.endsWith('/');
    const cleanPath = isDir ? rawPath.slice(0, -1) : rawPath;
    const lastSlash = cleanPath.lastIndexOf('/');
    const dir = lastSlash >= 0 ? cleanPath.slice(0, lastSlash + 1) : '';
    const name = (lastSlash >= 0 ? cleanPath.slice(lastSlash + 1) : cleanPath) + (isDir ? '/' : '');

    nodes.push(
      <AppTooltip key={`${keyPrefix}:${match.index}`} content={rawPath} side="top">
        <span className="composer-file-mention-badge">
          {isDir ? (
            <Folder className="file-mention-icon" aria-hidden="true" />
          ) : (
            <File className="file-mention-icon" aria-hidden="true" />
          )}
          <span className="file-mention-at">@</span>
          {dir ? <span className="file-mention-dir">{dir}</span> : null}
          <strong className="file-mention-name">{name}</strong>
        </span>
      </AppTooltip>,
    );

    lastIndex = match.index + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length ? nodes : [text];
}

function splitUserMessageSegments(
  text: string,
): Array<{ kind: 'quote' | 'text'; content: string }> {
  const lines = text.split(/\r?\n/);
  const quotes = messageQuoteLines(text);
  const segments: Array<{ kind: 'quote' | 'text'; content: string }> = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line === undefined) break;
    if (quotes.has(i)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const current = lines[i];
        if (current === undefined || !quotes.has(i)) break;
        quoteLines.push(current.replace(/^> ?/, ''));
        i += 1;
      }
      segments.push({ kind: 'quote', content: quoteLines.join('\n').trimEnd() });
      // Swallow a single blank separator line between a quote card and following text
      const nextLine = lines[i];
      if (nextLine !== undefined && nextLine.trim() === '') {
        i += 1;
      }
      continue;
    }

    const textLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i];
      if (current === undefined || quotes.has(i)) break;
      textLines.push(current);
      i += 1;
    }
    const content = textLines.join('\n');
    if (content.length > 0) {
      segments.push({ kind: 'text', content });
    }
  }

  return segments;
}

function FormattedUserMessage({ text }: { text: string }) {
  const parts = useMemo(() => {
    if (!/(?:^|\n)>(?: |$)/.test(text)) {
      return renderMentionText(text, 'plain');
    }
    const segments = splitUserMessageSegments(text);
    return segments.map((segment, index) =>
      segment.kind === 'quote' ? (
        <blockquote key={`q:${index}`} className="user-message-quote">
          {segment.content}
        </blockquote>
      ) : (
        <div key={`t:${index}`} className="user-message-text-segment">
          {renderMentionText(segment.content, `t:${index}`)}
        </div>
      ),
    );
  }, [text]);

  return <>{parts}</>;
}

function MessageContext({ run, attachments }: { run: Run; attachments: RunSlice['attachments'] }) {
  const { t } = useUiTranslation('chat');
  const extensionRefs = (run.extensions || []).map((extension) => ({
    key: `extension:${extension.id}`,
    label: t('conversation.extension', {
      kind: extension.kind === 'mcp' ? 'MCP' : extension.kind === 'skill' ? 'Skill' : 'Command',
      name: extension.name,
    }),
  }));
  return run.contextPaths.length ||
    extensionRefs.length ||
    run.attachmentIds.length ||
    run.advisor ? (
    <ul className="message-context" aria-label={t('conversation.context')}>
      {run.advisor ? (
        <li key={`advisor:${run.advisor.id}:${run.advisor.hash}`}>
          <AdvisorSnapshotPill advisor={run.advisor} />
        </li>
      ) : null}
      {run.attachmentIds.map((id, index) => {
        const item = attachments[index];
        return item && !item.removed ? (
          <li key={`attachment:${id}`} className="message-attachment">
            <AttachmentPreview attachment={item}>
              {t('conversation.attachment', { name: item.name })}
            </AttachmentPreview>
          </li>
        ) : (
          <li key={`attachment:${id}`}>
            {t('conversation.attachmentUnavailable', { name: item?.name ?? id })}
          </li>
        );
      })}
      {run.contextPaths.map((path) => {
        const isDir = path.endsWith('/');
        const trimmed = isDir ? path.slice(0, -1) : path;
        const lastSlash = trimmed.lastIndexOf('/');
        const dir = lastSlash >= 0 ? trimmed.slice(0, lastSlash + 1) : '';
        const baseName = lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed;
        const displayName = isDir ? `${baseName}/` : baseName;
        const Icon = isDir ? Folder : FileCode2;
        return (
          <AppTooltip key={`file:${path}`} content={path} side="top">
            <li
              className="message-context-file"

              aria-label={t('conversation.readProjectFile', { path })}
            >
              <Icon className="message-context-file-icon" aria-hidden="true" />
              <code className="message-context-file-location">
                <strong className="message-context-file-name">{displayName}</strong>
                {dir ? <span className="message-context-file-dir">{dir}</span> : null}
              </code>
            </li>
          </AppTooltip>
        );
      })}
      {extensionRefs.map((reference) => (
        <li key={reference.key}>{reference.label}</li>
      ))}
    </ul>
  ) : null;
}

export function ChatApproval({
  permission,
  onPermission,
}: {
  permission: Permission;
  onPermission: TurnActions['onPermission'];
}) {
  const { t } = useUiTranslation('chat');
  const pending = permission.status === 'pending';
  return (
    <section className="chat-approval" data-pending={pending}>
      <div className="chat-approval-copy">
        <div className="chat-approval-title" role="status">
          <strong>
            <Shield data-icon="inline-start" aria-hidden="true" />
            {pending ? t('conversation.approvalRequired') : permissionOperation(permission)}
          </strong>
          {pending ? (
            <span>{permissionOperation(permission)}</span>
          ) : (
            <StatusBadge status={permission.status} />
          )}
        </div>
        {permission.path || permission.command ? (
          <p className="chat-approval-target">{permission.path || permission.command}</p>
        ) : null}
        {pending && permission.reason ? (
          <p className="chat-approval-reason">{permission.reason}</p>
        ) : null}
      </div>
      <Button
        type="button"
        size="sm"
        variant={pending ? 'default' : 'outline'}
        onClick={() => onPermission(permission)}
      >
        {pending ? t('conversation.reviewApproval') : t('conversation.approvalHistory')}
      </Button>
    </section>
  );
}

export function UserMessageBubble({
  text,
  run,
  attachments,
  contextRestarted,
}: Pick<RunSlice, 'run' | 'attachments' | 'contextRestarted'> & { text: string }) {
  const { t } = useUiTranslation('chat');
  return (
    <div className="user-message-bubble">
      <div className="message-text">
        <FormattedUserMessage text={text} />
      </div>
      {run ? <MessageContext run={run} attachments={attachments} /> : null}
      {contextRestarted ? (
        <p className="message-placeholder">{t('conversation.branchRestored')}</p>
      ) : null}
    </div>
  );
}

type FooterState = Pick<
  TurnState,
  | 'sessionId'
  | 'submitting'
  | 'archived'
  | 'forkingMessageId'
  | 'rewindDisabledReason'
  | 'actions'
  | 'messageTime'
>;

export function MessageFooter({
  message,
  at,
  hasSubsequent,
  legacyHasText,
  streaming = false,
  state,
}: {
  message: Message;
  at: string;
  hasSubsequent: boolean;
  legacyHasText?: boolean;
  streaming?: boolean;
  state: FooterState;
}) {
  const {
    actions,
    submitting,
    archived,
    forkingMessageId,
    rewindDisabledReason,
    sessionId,
    messageTime,
  } = state;
  const showActions =
    legacyHasText !== false ||
    (hasMessageForkAnchor(message) && (actions.onForkMessage || actions.onRewindMessage));
  return (
    <footer className="message-footer">
      <AppTooltip content={formatMessageTime(at, messageTime.full)} side="top">
        <time dateTime={at}>{formatMessageTime(at, messageTime.short)}</time>
      </AppTooltip>
      {showActions ? (
        <MessageActions
          key={legacyHasText === undefined ? undefined : `${sessionId}:${message.id}`}
          message={message}
          disabled={submitting || archived}
          onEdit={actions.onEditMessage}
          onQuote={actions.onQuoteMessage}
          onFork={actions.onForkMessage}
          onStartSideChat={archived ? undefined : actions.onStartSideChat}
          onRewind={actions.onRewindMessage}
          subsequentMessageCount={hasSubsequent ? 1 : 0}
          rewindDisabledReason={rewindDisabledReason}
          forking={forkingMessageId === message.id}
          forkDisabled={submitting || Boolean(forkingMessageId)}
          streaming={streaming}
        />
      ) : null}
    </footer>
  );
}

type EndState = Pick<TurnState, 'retryDisabled' | 'actions'>;
type EndSlice = RunSlice & { run: Run };

export function RunEndExtras({
  slice: { run, tools, artifacts, messages, events },
  state: { retryDisabled, actions },
  hasText,
  showSummary,
}: {
  slice: EndSlice;
  state: EndState;
  hasText: boolean;
  showSummary?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const active = isActive(run);
  const onTrace = () => actions.onTrace(run.id);
  const finalReceipt = useMemo(() => {
    if (run.status !== 'completed' && run.status !== 'failed') return;
    const payload = events.findLast((event) => event.type === 'run.acceptance_checked')?.payload;
    if (!payload) return;
    const receipt = acceptanceReceipt.safeParse(payload);
    if (!receipt.success || receipt.data.correctionRequested) return;
    const latestUser = messages.findLast((message) => message.role === 'user');
    if (!latestUser || receipt.data.messageId !== latestUser.id) return;
    return receipt.data;
  }, [events, messages, run.status]);
  const checked = finalReceipt?.checks;
  const passed = Boolean(checked?.every((check) => check.status === 'passed'));
  let acceptanceLabel: string | undefined;
  if (checked) {
    if (passed && run.status === 'completed')
      acceptanceLabel = t('conversation.acceptancePassed', { count: checked.length });
    else if (!passed)
      acceptanceLabel = checked.some((check) => check.status === 'failed')
        ? t('conversation.acceptanceFailed')
        : t('conversation.acceptanceUnverified');
  }
  return (
    <>
      <BrowserToolNotice tools={tools} onTrace={onTrace} />
      {showSummary && !active ? <RunSummary run={run} tools={tools} onTrace={onTrace} /> : null}
      <RunResult
        run={run}
        hasText={hasText}
        acceptanceLabel={acceptanceLabel}
        retryDisabled={retryDisabled}
        onRetry={actions.onRetry}
        onTrace={actions.onTrace}
      />
      {!active && artifacts.length ? (
        <section className="chat-deliverables" aria-label={t('conversation.deliverables')}>
          <h3 className="sr-only">{t('conversation.deliverables')}</h3>
          <ul>
            {artifacts.map((artifact) => (
              <li key={artifact.id}>
                <ArtifactAction artifact={artifact} showDownload variant="compact" />
                {passed &&
                run.status === 'completed' &&
                checked?.some(
                  (check) =>
                    check.artifactId === artifact.id && check.fingerprint === artifact.fingerprint,
                ) ? (
                  <span className="text-xs text-muted-foreground">
                    {t('conversation.acceptanceVersion')}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function RunEndSummary({ slice, state }: { slice: EndSlice; state: TurnState }) {
  const { run, tools, events, subagents, hasAssistantText } = slice;
  const active = isActive(run);
  return (
    <div
      className="transcript-run-end"
      data-transcript-kind={!active ? 'summary' : undefined}
      data-run-id={run.id}
    >
      {!state.isComposerPlanOwner && run.plan.length > 0 ? (
        <TaskPlan steps={run.plan} embedded={!active} />
      ) : null}
      <RunEndExtras slice={slice} state={state} hasText={hasAssistantText} showSummary />
      {active ? (
        <RunLiveStatus
          run={run}
          tools={tools}
          events={events}
          subagents={subagents}
          stopPending={state.stopPending}
        />
      ) : null}
    </div>
  );
}
