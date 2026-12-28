/**
 * @file 验证 Monaco 裁剪运行时契约：禁止运行时导入 monaco-editor 全量根入口、禁止访问已裁剪的 typescript/lsp 命名空间，并确保排除全部 10 项未使用模块且保留核心 IDE 能力。
 * @implementation 剥离注释后扫描 frontend/src 运行时源码（覆盖多行 import、动态 import()、副作用 import、re-export 与 require）以及 monaco-runtime.ts 的实际导入行。
 * @updated 2026-12-28T14:52:00-08:00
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

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

test('no frontend runtime source file imports the full monaco-editor root entrypoint or uses excluded namespaces', () => {
  const files = collectTsFiles(FRONTEND_SRC_DIR);
  const rootImportOffenders: string[] = [];
  const excludedNamespaceOffenders: string[] = [];

  // Matches static value imports (single/multi-line), side-effect imports, re-exports, dynamic import(), and require()
  const staticValueImport =
    /^\s*import\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]monaco-editor['"]\s*$/;
  const reExportRoot = /^\s*export\s+(?!type\b)[\s\S]*?\s+from\s+['"]monaco-editor['"]\s*$/;
  const dynamicOrRequire = /\b(?:import|require)\s*\(\s*['"]monaco-editor['"]\s*\)/;
  const excludedNsAccess = /\bmonaco\s*\.\s*(?:typescript|lsp)\b/;

  for (const file of files) {
    const code = stripComments(readFileSync(file, 'utf-8'));
    const statements = code.split(';');
    const hasRootImport =
      dynamicOrRequire.test(code) ||
      statements.some((stmt) => staticValueImport.test(stmt) || reExportRoot.test(stmt));
    if (hasRootImport) {
      rootImportOffenders.push(file);
    }
    if (excludedNsAccess.test(code)) {
      excludedNamespaceOffenders.push(file);
    }
  }

  assert.deepEqual(
    rootImportOffenders,
    [],
    `Expected zero runtime imports of 'monaco-editor' root entrypoint, found: ${rootImportOffenders.join(', ')}`,
  );
  assert.deepEqual(
    excludedNamespaceOffenders,
    [],
    `Expected zero runtime accesses to excluded monaco.typescript / monaco.lsp namespaces, found: ${excludedNamespaceOffenders.join(', ')}`,
  );
});

test('monaco-runtime.ts excludes all 10 unused heavy modules while keeping core IDE features', () => {
  assert.equal(existsSync(RUNTIME_FILE), true, 'monaco-runtime.ts must exist');
  const code = stripComments(readFileSync(RUNTIME_FILE, 'utf-8'));
  const importLines = code
    .split('\n')
    .filter((line) => /^\s*import\b/.test(line))
    .join('\n');

  const excludedModules = [
    'languages/features/typescript/register',
    'monaco-lsp-client',
    'diffEditor.contribution',
    'diffEditorBreadcrumbs',
    'structuralDiff.contribution',
    'gpuActions',
    'iPadShowKeyboard',
    'toggleHighContrast',
    'inspectTokens',
    'standaloneHelpQuickAccess',
  ];

  for (const excluded of excludedModules) {
    assert.equal(
      importLines.includes(excluded),
      false,
      `monaco-runtime.ts must not import excluded module ${excluded}`,
    );
  }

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
    assert.ok(
      importLines.includes(`'${specifier}'`) || importLines.includes(`"${specifier}"`),
      `monaco-runtime.ts must actively import ${specifier}`,
    );
  }
});
