/**
 * @file 问题面板筛选、按文件/按规则分组及批量 AI 修复提示词单元测试。
 * @implementation 验证来源分类（oxlint/typescript/ast-grep）、组合过滤、按规则频次降序分组以及单条/批量发给 AI 的上下文构造。
 * @updated 2026-12-28T14:58:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LspDiagnostic } from '@atelier/plugin-sdk';
import {
  buildProblemsAiFixPrompt,
  classifyDiagnosticSource,
  filterDiagnostics,
  groupDiagnostics,
} from './problems-helpers';

const SAMPLE_DIAGS: readonly LspDiagnostic[] = [
  {
    path: 'src/a.ts',
    line: 4,
    column: 3,
    endLine: 4,
    endColumn: 12,
    severity: 'error',
    source: 'oxc',
    serverId: 'oxlint-workspace',
    code: 'eslint(no-debugger)',
    message: 'Debugger statement is not allowed',
  },
  {
    path: 'src/b.ts',
    line: 2,
    column: 1,
    endLine: 2,
    endColumn: 20,
    severity: 'warning',
    source: 'oxc',
    serverId: 'oxlint-workspace',
    code: 'import(no-duplicates)',
    message: 'Duplicate import',
  },
  {
    path: 'src/a.ts',
    line: 8,
    column: 1,
    endLine: 8,
    endColumn: 20,
    severity: 'warning',
    source: 'oxc',
    serverId: 'oxlint',
    code: 'import(no-duplicates)',
    message: 'Duplicate import',
  },
  {
    path: 'src/c.ts',
    line: 10,
    column: 5,
    endLine: 10,
    endColumn: 15,
    severity: 'error',
    source: 'typescript',
    serverId: 'typescript',
    code: '2322',
    message: 'Type string is not assignable to number',
  },
  {
    path: 'src/d.ts',
    line: 12,
    column: 1,
    endLine: 12,
    endColumn: 10,
    severity: 'warning',
    source: 'ast-grep',
    code: 'repo-no-shell-true',
    message: 'Avoid shell: true',
  },
];

test('classifyDiagnosticSource distinguishes oxlint, typescript, and ast-grep', () => {
  assert.equal(classifyDiagnosticSource(SAMPLE_DIAGS[0]!), 'oxlint');
  assert.equal(classifyDiagnosticSource(SAMPLE_DIAGS[2]!), 'oxlint');
  assert.equal(classifyDiagnosticSource(SAMPLE_DIAGS[3]!), 'typescript');
  assert.equal(classifyDiagnosticSource(SAMPLE_DIAGS[4]!), 'ast-grep');
});

test('filterDiagnostics combines severity, source, and text query', () => {
  const onlyOxlintWarnings = filterDiagnostics(SAMPLE_DIAGS, {
    severity: 'warning',
    source: 'oxlint',
    query: 'duplicates',
  });
  assert.equal(onlyOxlintWarnings.length, 2);
  assert.ok(onlyOxlintWarnings.every((d) => d.code === 'import(no-duplicates)'));

  const byPath = filterDiagnostics(SAMPLE_DIAGS, {
    severity: 'all',
    source: 'all',
    query: 'src/c.ts',
  });
  assert.equal(byPath.length, 1);
  assert.equal(byPath[0]?.source, 'typescript');
});

test('groupDiagnostics groups by file (current file first) or by rule (count desc)', () => {
  const byFile = groupDiagnostics(SAMPLE_DIAGS, {
    groupBy: 'file',
    currentFilePath: 'src/c.ts',
  });
  assert.equal(byFile[0]?.key, 'src/c.ts');
  assert.equal(byFile[1]?.key, 'src/a.ts');
  assert.equal(byFile[1]?.items.length, 2);

  const byRule = groupDiagnostics(SAMPLE_DIAGS, {
    groupBy: 'rule',
    currentFilePath: 'src/c.ts',
  });
  assert.equal(byRule[0]?.key, 'oxc · import(no-duplicates)');
  assert.equal(byRule[0]?.items.length, 2);
});

test('buildProblemsAiFixPrompt includes surrounding buffer code and oxlint-disable constraint', () => {
  const contentMap = new Map([['src/a.ts', 'line1\nline2\nline3\n  debugger;\nline5\n']]);
  const prompt = buildProblemsAiFixPrompt([SAMPLE_DIAGS[0]!], contentMap, 'zh');
  assert.ok(prompt.includes('src/a.ts:4:3'));
  assert.ok(prompt.includes('> 4 |   debugger;'));
  assert.ok(prompt.includes('oxlint-disable'));
});
