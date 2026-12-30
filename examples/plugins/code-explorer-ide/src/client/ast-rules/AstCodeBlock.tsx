/**
 * @file 语法高亮代码展示块组件，用于 AST 规则正反例、规则 YAML 与影响面命中样本。
 * @implementation 对完整代码一次性分词再按换行拆分为行数组，保证跨行注释与模板字符串高亮不中断；零硬编码色值，自动适配亮/暗双主题并支持可选行号。
 * @updated 2026-12-27T13:18:00-08:00
 */
import { useMemo } from 'react';
import { tokenizeAstSnippet, type SyntaxLanguage, type SyntaxToken } from './ast-syntax-highlight';

export interface AstCodeBlockProps {
  readonly code: string;
  readonly language: SyntaxLanguage;
  readonly showLineNumbers?: boolean;
  readonly className?: string;
}

function splitTokensByLine(tokens: readonly SyntaxToken[]): SyntaxToken[][] {
  let currentLine: SyntaxToken[] = [];
  const lines: SyntaxToken[][] = [currentLine];
  for (const tok of tokens) {
    if (!tok.text.includes('\n')) {
      currentLine.push(tok);
      continue;
    }
    const parts = tok.text.split('\n');
    for (let i = 0; i < parts.length; i += 1) {
      if (i > 0) {
        currentLine = [];
        lines.push(currentLine);
      }
      const part = parts[i];
      if (part && part.length > 0) {
        currentLine.push({ kind: tok.kind, text: part });
      }
    }
  }
  return lines;
}

export function AstCodeBlock({
  code,
  language,
  showLineNumbers = false,
  className = '',
}: AstCodeBlockProps) {
  const lines = useMemo(
    () => splitTokensByLine(tokenizeAstSnippet(code, language)),
    [code, language],
  );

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
