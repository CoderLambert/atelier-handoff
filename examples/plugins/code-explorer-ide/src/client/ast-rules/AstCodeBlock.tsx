/**
 * @file 语法高亮代码展示块组件，用于 AST 规则正反例、规则 YAML 与影响面命中样本。
 * @implementation 基于 ast-syntax-highlight 的纯语义化 token 渲染，零硬编码色值，自动适配亮/暗双主题并支持可选行号与最大高度滚动。
 * @updated 2026-12-27T12:41:00-08:00
 */
import { useMemo } from 'react';
import { tokenizeAstSnippet, type SyntaxLanguage } from './ast-syntax-highlight';

export interface AstCodeBlockProps {
  readonly code: string;
  readonly language: SyntaxLanguage;
  readonly showLineNumbers?: boolean;
  readonly className?: string;
}

export function AstCodeBlock({
  code,
  language,
  showLineNumbers = false,
  className = '',
}: AstCodeBlockProps) {
  const lines = useMemo(() => {
    const rawLines = code.split('\n');
    return rawLines.map((line) => tokenizeAstSnippet(line, language));
  }, [code, language]);

  return (
    <pre className={`ce-ast-codeblock ${className}`.trim()} data-lang={language}>
      <code>
        {lines.map((lineTokens, lineIdx) => (
          <span key={lineIdx} className="ce-ast-codeblock-line">
            {showLineNumbers && (
              <span className="ce-ast-codeblock-ln" aria-hidden="true">
                {lineIdx + 1}
              </span>
            )}
            <span className="ce-ast-codeblock-content">
              {lineTokens.length === 0
                ? ' '
                : lineTokens.map((tok, tokIdx) =>
                    tok.kind === 'plain' ? (
                      tok.text
                    ) : (
                      <span key={tokIdx} className={`ce-tok ce-tok--${tok.kind}`}>
                        {tok.text}
                      </span>
                    ),
                  )}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}
