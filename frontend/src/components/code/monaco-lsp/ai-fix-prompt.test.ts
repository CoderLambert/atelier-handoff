/**
 * @file 诊断上下文结构化 AI 修复提示词生成器单元测试。
 * @implementation 验证单条诊断（含未保存缓冲区前后源码行与禁用抑制规则约束）与批量诊断（含上限截断与中英文文案）格式化结果。
 * @updated 2026-12-28T14:48:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LspDiagnostic } from '@shared/lsp';
import { buildDiagnosticAiFixPrompt, extractSurroundingCodeSnippet } from './ai-fix-prompt';

test('extractSurroundingCodeSnippet returns numbered lines around target line with marker', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `const v${i + 1} = ${i + 1};`).join('\n');
  const snippet = extractSurroundingCodeSnippet(lines, 15, 2);
  assert.ok(snippet);
  assert.ok(snippet.includes('13 | const v13 = 13;'));
  assert.ok(snippet.includes('> 15 | const v15 = 15;'));
  assert.ok(snippet.includes('17 | const v17 = 17;'));
  assert.ok(!snippet.includes('12 |'));
  assert.ok(!snippet.includes('18 |'));
});

test('buildDiagnosticAiFixPrompt includes file path, line:col, rule, live buffer snippet, and no-disable constraint', () => {
  const diag: LspDiagnostic = {
    path: 'frontend/src/app/demo.tsx',
    line: 2,
    column: 3,
    endLine: 2,
    endColumn: 12,
    severity: 'error',
    source: 'oxc',
    code: 'eslint(no-debugger)',
    message: 'Debugger statement is not allowed',
  };
  const buffer = 'export function demo() {\n  debugger;\n  return 1;\n}\n';
  const prompt = buildDiagnosticAiFixPrompt({
    diagnostics: [diag],
    fileContentByPath: new Map([[diag.path, buffer]]),
    locale: 'zh',
  });

  assert.ok(prompt.includes('frontend/src/app/demo.tsx:2:3'));
  assert.ok(prompt.includes('eslint(no-debugger)'));
  assert.ok(prompt.includes('Debugger statement is not allowed'));
  assert.ok(prompt.includes('> 2 |   debugger;'));
  assert.ok(prompt.includes('oxlint-disable'));
});

test('buildDiagnosticAiFixPrompt formats batch diagnostics and caps overflow cleanly', () => {
  const diags: LspDiagnostic[] = Array.from({ length: 25 }, (_, idx) => ({
    path: `src/file${idx}.ts`,
    line: idx + 1,
    column: 1,
    endLine: idx + 1,
    endColumn: 10,
    severity: 'warning',
    source: 'oxc',
    code: 'import(no-duplicates)',
    message: 'Duplicate import',
  }));
  const prompt = buildDiagnosticAiFixPrompt({
    diagnostics: diags,
    locale: 'en',
    maxItems: 20,
  });

  assert.ok(prompt.includes('25'));
  assert.ok(prompt.includes('src/file0.ts:1:1'));
  assert.ok(prompt.includes('src/file19.ts:20:1'));
  assert.ok(!prompt.includes('src/file20.ts:21:1'));
  assert.ok(prompt.includes('5 more'));
  assert.ok(prompt.includes('oxlint-disable'));
});
