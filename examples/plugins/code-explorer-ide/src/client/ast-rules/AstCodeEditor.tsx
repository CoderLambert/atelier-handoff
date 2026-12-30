/**
 * @file 零依赖实时语法高亮代码输入框组件（透明 textarea 叠加高亮 pre 层）。
 * @implementation 供 AST 造规则器 Before / After 与合法/非法测试用例输入使用，禁用拼写检查波浪线，保持光标与高亮层像素级同步，并支持 Ctrl/Cmd+Enter 快捷触发测试预览。
 * @updated 2026-12-29T22:27:00-08:00
 */
import { useMemo, useRef } from 'react';
import { HostTextarea } from '../host-ui-registry';
import { tokenizeAstSnippet, type SyntaxLanguage } from './ast-syntax-highlight';

export interface AstCodeEditorProps {
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly language: SyntaxLanguage;
  readonly placeholder?: string;
  readonly ariaLabel?: string;
  readonly minHeight?: number;
  readonly className?: string;
  readonly onSubmitShortcut?: () => void;
}

export function AstCodeEditor({
  value,
  onChange,
  language,
  placeholder,
  ariaLabel,
  minHeight = 68,
  className = '',
  onSubmitShortcut,
}: AstCodeEditorProps) {
  const preRef = useRef<HTMLPreElement | null>(null);
  const tokens = useMemo(() => tokenizeAstSnippet(value, language), [value, language]);

  const handleKeyDown = (ev: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    preventDefault(): void;
  }) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter' && onSubmitShortcut) {
      ev.preventDefault();
      onSubmitShortcut();
    }
  };

  return (
    <div
      className={`ce-ast-editor-shell ${className}`.trim()}
      style={{ minHeight: `${minHeight}px` }}
      data-lang={language}
    >
      <pre ref={preRef} className="ce-ast-editor-highlight" aria-hidden="true">
        {value ? (
          <>
            {tokens.map((tok, idx) =>
              tok.kind === 'plain' ? (
                tok.text
              ) : (
                <span key={idx} className={`ce-tok ce-tok--${tok.kind}`}>
                  {tok.text}
                </span>
              ),
            )}
            {value.endsWith('\n') ? ' ' : null}
          </>
        ) : (
          <span className="ce-ast-editor-placeholder">{placeholder ?? ''}</span>
        )}
      </pre>
      <HostTextarea
        className="ce-ast-editor-input"
        value={value}
        aria-label={ariaLabel}
        placeholder=""
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onKeyDown={handleKeyDown}
        onScroll={(ev) => {
          if (!preRef.current) return;
          preRef.current.scrollTop = ev.currentTarget.scrollTop;
          preRef.current.scrollLeft = ev.currentTarget.scrollLeft;
        }}
        onChange={(ev) => onChange(ev.target.value)}
      />
    </div>
  );
}
