/**
 * @file 验证 Monaco 裁剪运行时契约：禁止运行时导入 monaco-editor 全量根入口，确保排除 ts.worker/monaco-lsp-client/diffEditor 且保留核心 IDE 能力与语法高亮。
 * @implementation 扫描 frontend/src 源码与 monaco-runtime.ts 导入清单，防止回归引入 6.9MB ts.worker 或误删核心编辑器功能。
 * @updated 2026-12-28T14:46:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const FRONTEND_SRC_DIR = resolve(CURRENT_DIR, '../../..');
const RUNTIME_FILE = resolve(CURRENT_DIR, 'monaco-runtime.ts');

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectTsFiles(full, out);
    } else if (
      /\.(ts|tsx)$/.test(entry) &&
      !entry.endsWith('.test.ts') &&
      !entry.endsWith('.test.tsx')
    ) {
      out.push(full);
    }
  }
  return out;
}

test('no frontend runtime source file imports the full monaco-editor root entrypoint', () => {
  const files = collectTsFiles(FRONTEND_SRC_DIR);
  const offenders: string[] = [];
  const runtimeRootImport = /^\s*import\s+(?!type\b)[^;\n]+\s+from\s+['"]monaco-editor['"]\s*;?/m;

  for (const file of files) {
    const src = readFileSync(file, 'utf-8');
    if (runtimeRootImport.test(src)) {
      offenders.push(file);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `Expected zero runtime imports of 'monaco-editor' root entrypoint, found: ${offenders.join(', ')}`,
  );
});

test('monaco-runtime.ts excludes ts.worker, monaco-lsp-client, and diffEditor while keeping core IDE features', () => {
  assert.equal(existsSync(RUNTIME_FILE), true, 'monaco-runtime.ts must exist');
  const src = readFileSync(RUNTIME_FILE, 'utf-8');

  // Extract only actual import statements (ignore comments)
  const importLines = src
    .split('\n')
    .filter((line) => /^\s*import\b/.test(line))
    .join('\n');

  // Must exclude heavy unused modules
  assert.doesNotMatch(importLines, /languages\/features\/typescript\/register/);
  assert.doesNotMatch(importLines, /monaco-lsp-client/);
  assert.doesNotMatch(importLines, /diffEditor\.contribution/);
  assert.doesNotMatch(importLines, /structuralDiff\.contribution/);

  // Must retain core API, TS/JS Monarch syntax highlighting, JSON/CSS/HTML features, and essential IDE contribs
  const requiredImports = [
    'monaco-editor/editor/editor.api',
    'monaco-editor/languages/definitions/typescript/register',
    'monaco-editor/languages/definitions/javascript/register',
    'monaco-editor/languages/features/json/register',
    'monaco-editor/languages/features/css/register',
    'monaco-editor/languages/features/html/register',
    'monaco-editor/editor/contrib/codeAction/browser/codeActionContributions',
    'monaco-editor/editor/contrib/find/browser/findController',
    'monaco-editor/editor/contrib/suggest/browser/suggestController',
    'monaco-editor/editor/contrib/hover/browser/hoverContribution',
    'monaco-editor/editor/contrib/rename/browser/rename',
    'monaco-editor/editor/contrib/gotoSymbol/browser/goToCommands',
    'monaco-editor/editor/standalone/browser/referenceSearch/standaloneReferenceSearch',
    'monaco-editor/editor/contrib/format/browser/formatActions',
    'monaco-editor/editor/contrib/inlayHints/browser/inlayHintsContribution',
    'monaco-editor/editor/contrib/stickyScroll/browser/stickyScrollContribution',
    'monaco-editor/features/codicon/register',
  ];

  for (const specifier of requiredImports) {
    assert.ok(src.includes(specifier), `monaco-runtime.ts must import ${specifier}`);
  }
});
