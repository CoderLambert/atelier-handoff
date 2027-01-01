/**
 * @file 在会话消息、子任务和执行轨迹中展示工具调用详情。
 * @implementation 折叠时间线隐藏输入，展开按需展示原生 Shell、差异、图片和 Bash 控件。
 * @updated 2027-01-01T20:20:25+08:00
 */
import { useUiTranslation } from '@/i18n';
import { useId, useRef, useState } from 'react';
import { Button } from '@components/ui/button';
import type { ToolCall } from '@shared/types';
import { ChevronRight, PanelBottom, Square } from 'lucide-react';
import { useControlBash } from '@/use-query/runs/use-control-bash';
import { StatusBadge, errorMessage, formatDate, formatDuration } from '../shared';
import { tokenizeShell } from '../shell-highlight';
import { CodexDiff } from './codex-diff';
import { ToolOutputImage } from './output-image';
import {
  formatWebSearchBadge,
  splitCommandForDisplay,
  toolDisplayStatus,
  toolInputView,
  toolOutputMessage,
  toolOutputPresentation,
  toolOutputView,
} from './detail-format';
import { AppTooltip } from '@components/ui/tooltip';
import { transcriptToolBinding } from '@/use-query/sessions/transcript-receipt';
import { ScopedToolDetailBody } from './transcript-tool-detail';

export { toolCallSummary } from './detail-format';

export interface ToolDetailProps {
  tool: ToolCall;
  automaticallyApproved: boolean;
  onOutput?: () => void;
  variant?: 'default' | 'compact';
}

function BashActions({ tool }: { tool: ToolCall }) {
  const { t } = useUiTranslation('inspector');
  const control = useControlBash(tool);
  const stopRef = useRef<HTMLButtonElement>(null);
  const execution = tool.bashExecution;
  const summary = transcriptToolBinding(tool)?.entry;
  const phase = summary?.bashPhase ?? execution?.phase;
  const controllable = summary?.bashControllable ?? execution?.controllable;
  const disabled = control.isPending || !controllable || !!tool.endedAt;
  return (
    <div className="tool-detail__section">
      <div className="flex flex-wrap items-center gap-2">
        {phase === 'foreground' ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            onClick={() =>
              control.mutate(
                { action: 'background' },
                {
                  onSuccess: () => stopRef.current?.focus({ preventScroll: true }),
                },
              )
            }
          >
            <PanelBottom data-icon="inline-start" aria-hidden="true" />
            {t('tool.moveBashToBackground')}
          </Button>
        ) : null}
        <Button
          ref={stopRef}
          type="button"
          variant="ghost"
          size="xs"
          disabled={disabled}
          onClick={() => control.mutate({ action: 'stop' })}
        >
          <Square data-icon="inline-start" aria-hidden="true" />
          {t('tool.stopBash')}
        </Button>
      </div>
      {control.isError ? (
        <p className="tool-detail__notice" role="alert">
          {errorMessage(control.error)}
        </p>
      ) : null}
    </div>
  );
}

function HighlightedShell({ text }: { text: string }) {
  return (
    <>
      {tokenizeShell(text).map((token, index) =>
        token.kind === 'plain' ? (
          token.value
        ) : (
          <span key={index} className={`tool-detail__sh-${token.kind}`}>
            {token.value}
          </span>
        ),
      )}
    </>
  );
}

function ToolText({
  label,
  text,
  preview = false,
  excerptLabel,
  showLabel = false,
  format,
}: {
  label: string;
  text: string;
  preview?: boolean;
  excerptLabel?: string;
  showLabel?: boolean;
  format?: 'shell';
}) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const excerpt = preview ? text.split('\n', 81).join('\n').slice(0, 8000) : text;
  const long = excerpt.length < text.length;
  const content = text.length ? (long && !expanded ? `${excerpt}\n…` : text) : t('tool.empty');
  const commandLines = format === 'shell' ? splitCommandForDisplay(content) : undefined;
  return (
    <div className="tool-detail__text">
      <div className="tool-detail__code-panel">
        {showLabel ? <p className="tool-detail__code-label">{label}</p> : null}
        <pre id={id} aria-label={label} className="tool-detail__pre" tabIndex={0}>
          {commandLines && commandLines.length > 1 ? (
            commandLines.map((line, index) => (
              <span key={index} className="tool-detail__command-line">
                <HighlightedShell text={line} />
              </span>
            ))
          ) : format === 'shell' && text.length ? (
            <HighlightedShell text={content} />
          ) : (
            content
          )}
        </pre>
      </div>
      {long ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-preserve-scroll
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((value) => !value)}
        >
          {t('tool.toggleExcerpt', {
            action: expanded ? t('tool.collapse') : t('tool.expand'),
            label: excerptLabel ?? t('tool.recordedOutput'),
            characters: t('tool.characters', { count: text.length }),
          })}
        </Button>
      ) : null}
    </div>
  );
}

/** Expanded content for execution events that already own a disclosure. */
export function ToolDetailBody(props: ToolDetailProps) {
  const binding = transcriptToolBinding(props.tool);
  if (!binding) return <LegacyToolDetailBody {...props} />;
  if (!binding.entry.hasDetails) return null;
  return (
    <ScopedToolDetailBody
      key={`${binding.scope.generation}:${binding.epoch}:${binding.entry.revision}`}
      binding={binding}
      tool={props.tool}
      variant={props.variant}
      onOutput={props.onOutput}
      actions={
        binding.entry.bashControllable || binding.entry.bashPhase === 'stopping' ? (
          <BashActions tool={props.tool} />
        ) : undefined
      }
    />
  );
}

function LegacyToolDetailBody({
  tool,
  automaticallyApproved,
  onOutput,
  variant = 'default',
}: ToolDetailProps) {
  const { t } = useUiTranslation('inspector');
  const input = toolInputView(tool);
  const output = toolOutputView(tool);
  const message = output.image ? undefined : toolOutputMessage(tool, output);
  const presentation = toolOutputPresentation(tool);
  const excerptLabel = tool.bashLog ? t('tool.sdkPreviewWithSpace') : t('tool.recordedOutput');
  const waiting =
    tool.status === 'running' ||
    tool.status === 'awaiting_permission' ||
    Boolean(output.backgroundTaskId && tool.status === 'succeeded');
  const longOutput = tool.output.length > 8000 || tool.output.split('\n', 82).length > 81;
  const showOutputAction = Boolean(
    onOutput && (output.image || tool.bashLog || tool.outputTruncated || longOutput),
  );
  return (
    <div className="tool-detail__body" data-variant={variant}>
      <p className="tool-detail__meta">
        <time dateTime={tool.startedAt}>{formatDate(tool.startedAt)}</time>
        <span>
          {formatDuration(
            tool.endedAt ? Date.parse(tool.endedAt) - Date.parse(tool.startedAt) : null,
          )}
        </span>
        {output.webSearch ? (
          <span>{formatWebSearchBadge(output.webSearch, { includeModel: true })}</span>
        ) : null}
        {automaticallyApproved ? <span>{t('common.approvalAutomatic')}</span> : null}
        {waiting && tool.bashExecution ? (
          <span>
            {t('tool.lastBashObservation', { time: formatDate(tool.bashExecution.lastObservedAt) })}
          </span>
        ) : null}
        <span className="tool-detail__id">{tool.id}</span>
      </p>
      {waiting &&
      tool.bashExecution &&
      (tool.bashExecution.controllable || tool.bashExecution.phase === 'stopping') ? (
        <BashActions tool={tool} />
      ) : null}
      <section
        aria-label={t('tool.parameters')}
        className="tool-detail__section tool-detail__section--input"
      >
        {!input.command ? <h4 className="tool-detail__label">{t('tool.parameters')}</h4> : null}
        {input.command ? (
          <ToolText label={t('tool.command')} text={input.command} showLabel format="shell" />
        ) : input.isCommand ? (
          <p className="tool-detail__notice">{t('tool.commandNotRecorded')}</p>
        ) : null}
        {input.explanation ? (
          <div className="tool-detail__section">
            <p className="tool-detail__label">{t('tool.explanation')}</p>
            <p className="tool-detail__explanation">{input.explanation}</p>
          </div>
        ) : null}
        {input.rawInput && input.command ? (
          <details className="tool-detail__raw">
            <summary data-preserve-scroll>{t('tool.rawParameters')}</summary>
            <p className="tool-detail__notice">{t('tool.invalidJson')}</p>
            <ToolText label={t('tool.parameters')} text={input.parameters} />
          </details>
        ) : (
          <>
            {input.rawInput ? <p className="tool-detail__notice">{t('tool.invalidJson')}</p> : null}
            {input.parameters.length ? (
              <ToolText
                label={t('tool.parameters')}
                text={input.parameters}
                showLabel={Boolean(input.command)}
              />
            ) : !input.command ? (
              <p className="tool-detail__notice">{t('tool.noParameters')}</p>
            ) : null}
          </>
        )}
      </section>
      <section aria-label={t('tool.output')} className="tool-detail__section">
        <h4 className="tool-detail__label">
          {tool.bashLog ? t('tool.sdkPreview') : t('tool.output')}
        </h4>
        {presentation.scope ? <p className="tool-detail__notice">{presentation.scope}</p> : null}
        {tool.bashExecution?.foregroundTimeoutMs !== undefined ? (
          <p className="tool-detail__notice">
            {t('tool.bashMovedAtTimeout', {
              duration: formatDuration(tool.bashExecution.foregroundTimeoutMs),
            })}
          </p>
        ) : null}
        {input.isCommand && !input.codex ? (
          <dl aria-label={t('tool.executionResult')} className="tool-detail__result">
            <div>
              <dt>{t('tool.exitCode')}</dt>
              <dd>{output.exitCode == null ? t('tool.notProvided') : output.exitCode}</dd>
            </div>
            {output.interrupted !== undefined ? (
              <div>
                <dt>{t('tool.interrupted')}</dt>
                <dd>{output.interrupted ? t('tool.yes') : t('tool.no')}</dd>
              </div>
            ) : null}
            {output.backgroundTaskId ? (
              <div>
                <dt>{t('tool.backgroundTask')}</dt>
                <dd>{output.backgroundTaskId}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {message ? (
          <p role={waiting ? 'status' : undefined} className="tool-detail__notice">
            {message}
          </p>
        ) : null}
        {output.image ? <ToolOutputImage key={tool.id} toolId={tool.id} /> : null}
        {output.sections
          .filter((section) => section.label !== t('tool.otherFields') && section.text.length > 0)
          .map((section) => {
            const text = (
              <ToolText
                key={section.label}
                label={section.label}
                text={section.text}
                preview
                excerptLabel={excerptLabel}
                showLabel
              />
            );
            return input.codex && tool.name === 'fileChange' && !output.truncated ? (
              <CodexDiff key={section.label} text={section.text}>
                {text}
              </CodexDiff>
            ) : (
              text
            );
          })}
        {output.sections.some((section) => section.label === t('tool.otherFields')) ? (
          <details className="tool-detail__raw">
            <summary data-preserve-scroll>{t('tool.rawReceipt')}</summary>
            <ToolText
              label={t('tool.rawReceipt')}
              text={tool.output}
              preview
              excerptLabel={excerptLabel}
            />
          </details>
        ) : null}
        {output.truncated ? (
          <p className="tool-detail__notice">
            {tool.bashLog
              ? t('tool.sdkTruncated')
              : tool.outputTruncated
                ? onOutput
                  ? t('tool.previewTruncated')
                  : t('tool.noFullOutput')
                : t('tool.runnerTruncated')}
          </p>
        ) : null}
        {showOutputAction ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={onOutput}>
              {output.image ? t('tool.openImage') : presentation.actionLabel}
              {!output.image && !tool.bashLog && tool.outputLength != null
                ? ` · ${t('tool.characters', { count: tool.outputLength })}`
                : ''}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export function ToolDetail({
  tool,
  automaticallyApproved,
  onOutput,
  variant = 'default',
}: ToolDetailProps) {
  const { t } = useUiTranslation('inspector');
  const input = toolInputView(tool);
  const output = toolOutputView(tool);
  const status = toolDisplayStatus(tool, output);
  const binding = transcriptToolBinding(tool);
  const target = binding && !input.codex ? binding.entry.label : input.target;
  const exitCode = binding ? binding.entry.exitCode : output.exitCode;
  const [showBody, setShowBody] = useState(false);
  const description = variant === 'compact' ? input.explanation : undefined;
  const failedExitCode =
    status === 'failed' && typeof exitCode === 'number' && exitCode !== 0 ? exitCode : undefined;
  return (
    <details
      className="tool-detail"
      data-tool-id={tool.id}
      data-variant={variant}
      onToggle={(event) => {
        if (binding || event.currentTarget.open) setShowBody(event.currentTarget.open);
      }}
    >
      {/* Mount in the activation event. Native toggle is deferred and also covers programmatic opens. */}
      <summary
        className="tool-detail__summary"
        data-preserve-scroll
        onClick={binding ? undefined : () => setShowBody(true)}
      >
        <ChevronRight aria-hidden="true" className="tool-detail__chevron" />
        <span className="tool-detail__identity">
          <span className="tool-detail__heading">
            <AppTooltip content={input.name}>
              <span className="tool-detail__name">{input.name}</span>
            </AppTooltip>
            {output.webSearch ? (
              <AppTooltip content={formatWebSearchBadge(output.webSearch, { includeModel: true })}>
                <span className="tool-detail__search-backend">
                  {formatWebSearchBadge(output.webSearch)}
                </span>
              </AppTooltip>
            ) : null}
            {description ? (
              <AppTooltip content={description}>
                <span className="tool-detail__description">{description}</span>
              </AppTooltip>
            ) : null}
          </span>
          {target ? (
            <AppTooltip content={target}>
              <span className="tool-detail__target" data-command={input.isCommand || undefined}>
                {input.isCommand && !binding ? <HighlightedShell text={target} /> : target}
              </span>
            </AppTooltip>
          ) : null}
        </span>
        {automaticallyApproved ? (
          <span className="tool-detail__approval">{t('common.approvalAutomatic')}</span>
        ) : null}
        <span className="tool-detail__status" data-status={status}>
          <StatusBadge status={status} />
          {failedExitCode !== undefined ? (
            <span className="tool-detail__exit-code">
              {t('tool.exitCodeSummary', { code: failedExitCode })}
            </span>
          ) : null}
        </span>
      </summary>
      {showBody ? (
        <ToolDetailBody
          tool={tool}
          automaticallyApproved={false}
          onOutput={onOutput}
          variant={variant}
        />
      ) : null}
    </details>
  );
}
