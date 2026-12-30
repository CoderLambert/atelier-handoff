/**
 * @file 诊断上下文结构化 AI 修复提示词与 Hover 命令链接生成器单元测试。
 * @implementation 验证单条/批量诊断提示词、未保存缓冲区上下文、禁用抑制约束，以及 Hover command URI 括号转义与最小权限 isTrusted 白名单。
 * @updated 2026-12-28T15:05:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LspDiagnostic } from '@shared/lsp';
import {
  buildDiagnosticAiFixPrompt,
  buildHoverSendToAiMarkdown,
  extractSurroundingCodeSnippet,
} from '../ai-fix-prompt';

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

test('buildHoverSendToAiMarkdown escapes parentheses in URI args and scopes isTrusted to a single command', () => {
  const md = buildHoverSendToAiMarkdown({
    commandId: 'atelier.lsp.sendDiagnosticToAi',
    projectId: 'proj-1',
    filePath: 'src/app/(routes)/page.tsx',
    modelUri: 'atelier://proj-1/src/app/(routes)/page.tsx',
    line: 12,
    column: 4,
    locale: 'zh',
  });

  assert.deepEqual(md.isTrusted, {
    enabledCommands: ['atelier.lsp.sendDiagnosticToAi'],
  });
  const match =
    /^\[✨ 直接发给 AI 修复\]\(command:atelier\.lsp\.sendDiagnosticToAi\?([^()]+)\)$/u.exec(
      md.value,
    );
  assert.ok(
    match,
    `Expected well-formed Markdown command link without raw parentheses: ${md.value}`,
  );
  const decoded = JSON.parse(decodeURIComponent(match[1]!)) as Array<Record<string, unknown>>;
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0]?.filePath, 'src/app/(routes)/page.tsx');
  assert.equal(decoded[0]?.line, 12);
  assert.equal(decoded[0]?.column, 4);
  assert.equal('diagnostics' in (decoded[0] ?? {}), false);
});
