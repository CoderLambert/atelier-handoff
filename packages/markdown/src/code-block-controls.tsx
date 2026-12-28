/**
 * @file 提供 Markdown 代码块的自动换行切换与剪贴板复制控制组件。
 * @implementation 支持 1.8s 原位已复制状态反馈、剪贴板失败自动全选代码区，以及代码块行内换行切换。
 * @updated 2026-12-27T21:12:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import { CodeBlock, useIsCodeFenceIncomplete } from 'streamdown';

import type { MarkdownMessages } from './messages.js';

const COPY_RESET_MS = 1800;

function CopyIcon() {
  return (
    <svg
      aria-hidden="true"
      color="currentColor"
      height={14}
      strokeLinejoin="round"
      viewBox="0 0 16 16"
      width={14}
    >
      <path
        clipRule="evenodd"
        d="M2.75 0.5C1.7835 0.5 1 1.2835 1 2.25V9.75C1 10.7165 1.7835 11.5 2.75 11.5H3.75H4.5V10H3.75H2.75C2.61193 10 2.5 9.88807 2.5 9.75V2.25C2.5 2.11193 2.61193 2 2.75 2H8.25C8.38807 2 8.5 2.11193 8.5 2.25V3H10V2.25C10 1.2835 9.2165 0.5 8.25 0.5H2.75ZM7.75 4.5C6.7835 4.5 6 5.2835 6 6.25V13.75C6 14.7165 6.7835 15.5 7.75 15.5H13.25C14.2165 15.5 15 14.7165 15 13.75V6.25C15 5.2835 14.2165 4.5 13.25 4.5H7.75ZM7.5 6.25C7.5 6.11193 7.61193 6 7.75 6H13.25C13.3881 6 13.5 6.11193 13.5 6.25V13.75C13.5 13.8881 13.3881 14 13.25 14H7.75C7.61193 14 7.5 13.8881 7.5 13.75V6.25Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      color="currentColor"
      height={14}
      strokeLinejoin="round"
      viewBox="0 0 16 16"
      width={14}
    >
      <path
        clipRule="evenodd"
        d="M15.5607 3.99999L15.0303 4.53032L6.23744 13.3232C5.55403 14.0066 4.44599 14.0066 3.76257 13.3232L4.2929 12.7929L3.76257 13.3232L0.969676 10.5303L0.439346 9.99999L1.50001 8.93933L2.03034 9.46966L4.82323 12.2626C4.92086 12.3602 5.07915 12.3602 5.17678 12.2626L13.9697 3.46966L14.5 2.93933L15.5607 3.99999Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg aria-hidden="true" color="currentColor" height={14} viewBox="0 0 16 16" width={14}>
      <path
        clipRule="evenodd"
        d="M7.134 2.134a1 1 0 0 1 1.732 0l5.6 9.7A1 1 0 0 1 13.6 13.334H2.4a1 1 0 0 1-.866-1.5l5.6-9.7ZM8 5.25a.75.75 0 0 1 .75.75v2.75a.75.75 0 0 1-1.5 0V6A.75.75 0 0 1 8 5.25Zm0 6.5a.875.875 0 1 0 0-1.75.875.875 0 0 0 0 1.75Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

function WrapIcon() {
  return (
    <svg aria-hidden="true" color="currentColor" height={14} viewBox="0 0 16 16" width={14}>
      <path
        d="M2 3.5h12M2 8h8.75a2.25 2.25 0 0 1 0 4.5H8.5m0 0 1.75-1.75M8.5 12.5l1.75 1.75M2 12.5h3.5"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.4}
      />
    </svg>
  );
}

function selectCodeBlockText(trigger: HTMLButtonElement | null): void {
  if (!trigger || typeof window === 'undefined' || typeof document === 'undefined') return;
  const codeNode = trigger
    .closest('[data-streamdown="code-block"]')
    ?.querySelector('[data-streamdown="code-block-body"] code');
  if (!codeNode) return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(codeNode);
  selection.removeAllRanges();
  selection.addRange(range);
}

function MarkdownCodeWrapButton({
  messages,
  wrapped,
  onToggle,
}: {
  messages: MarkdownMessages;
  wrapped: boolean;
  onToggle: () => void;
}) {
  const isIncomplete = useIsCodeFenceIncomplete();
  return (
    <button
      aria-label={messages.toggleWrap}
      aria-pressed={wrapped}
      className="am:cursor-pointer am:p-1 am:text-muted-foreground am:transition-all am:hover:text-foreground am:disabled:cursor-not-allowed am:disabled:opacity-50"
      data-active={wrapped ? 'true' : undefined}
      data-streamdown="code-block-wrap-button"
      disabled={isIncomplete}
      onClick={onToggle}
      title={messages.toggleWrap}
      type="button"
    >
      <WrapIcon />
    </button>
  );
}

function MarkdownCodeCopyButton({
  code,
  messages,
  onCopyText,
}: {
  code: string;
  messages: MarkdownMessages;
  onCopyText: (text: string) => Promise<unknown>;
}) {
  const isIncomplete = useIsCodeFenceIncomplete();
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  async function handleCopy() {
    if (status === 'copied' || isIncomplete) return;
    if (status === 'error') {
      setStatus('idle');
    }
    try {
      await onCopyText(code);
      setStatus('copied');
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setStatus('idle'), COPY_RESET_MS);
    } catch {
      window.clearTimeout(timerRef.current);
      setStatus('error');
      selectCodeBlockText(buttonRef.current);
    }
  }

  const label =
    status === 'copied'
      ? messages.copied
      : status === 'error'
        ? messages.copyFailed
        : messages.copyCode;

  return (
    <>
      <button
        ref={buttonRef}
        aria-label={label}
        className="am:cursor-pointer am:p-1 am:text-muted-foreground am:transition-all am:hover:text-foreground am:disabled:cursor-not-allowed am:disabled:opacity-50"
        data-state={status}
        data-streamdown="code-block-copy-button"
        disabled={isIncomplete}
        onBlur={() => {
          if (status === 'error') setStatus('idle');
        }}
        onClick={() => void handleCopy()}
        title={label}
        type="button"
      >
        {status === 'copied' ? (
          <>
            <CheckIcon />
            <span className="am-code-action-label">{messages.copied}</span>
          </>
        ) : status === 'error' ? (
          <WarningIcon />
        ) : (
          <CopyIcon />
        )}
      </button>
      {status !== 'idle' ? (
        <output aria-live="polite" className="am:sr-only">
          {status === 'copied' ? messages.copied : messages.copyFailed}
        </output>
      ) : null}
    </>
  );
}

export function MarkdownCodeBlock({
  code,
  className,
  isIncomplete,
  language,
  lineNumbers,
  messages,
  startLine,
  onCopyText,
  rest,
}: {
  code: string;
  className?: string;
  isIncomplete: boolean;
  language: string;
  lineNumbers: boolean;
  messages: MarkdownMessages;
  startLine?: number;
  onCopyText: (text: string) => Promise<unknown>;
  rest: Record<string, unknown>;
}) {
  const [wrapped, setWrapped] = useState(false);
  return (
    <CodeBlock
      className={className}
      code={code}
      data-wrap={wrapped ? 'true' : undefined}
      isIncomplete={isIncomplete}
      language={language}
      lineNumbers={lineNumbers}
      startLine={startLine}
      {...rest}
    >
      <MarkdownCodeWrapButton
        messages={messages}
        wrapped={wrapped}
        onToggle={() => setWrapped((prev) => !prev)}
      />
      <MarkdownCodeCopyButton code={code} messages={messages} onCopyText={onCopyText} />
    </CodeBlock>
  );
}
