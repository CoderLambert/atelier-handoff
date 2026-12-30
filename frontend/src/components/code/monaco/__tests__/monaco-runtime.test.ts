/**
 * @file 验证 Monaco 裁剪运行时契约：禁止运行时导入 monaco-editor 全量根入口或 editor.main、禁止访问已裁剪的 typescript/lsp 命名空间，并确保排除全部未使用重型模块且保留核心 IDE 能力。
 * @implementation 剥离注释后对 frontend/src 运行时源码执行全文正则扫描（兼容无分号 ASI、多行 import、动态 import()、副作用 import、re-export、require、方括号与解构访问），同时验证 PrunedMonaco 类型收口与 monaco-runtime.ts 导入清单。
 * @updated 2026-12-28T15:05:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const FRONTEND_SRC_DIR = resolve(CURRENT_DIR, '../../../..');
const RUNTIME_FILE = resolve(CURRENT_DIR, '../monaco-runtime.ts');
const SETUP_FILE = resolve(CURRENT_DIR, '../../monaco-setup.ts');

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

const FORBIDDEN_MONACO_SPECIFIER =
  '(?:monaco-editor(?:\\/(?:esm\\/vs\\/)?editor\\/editor\\.main(?:\\.js)?)?)';

const STATIC_VALUE_IMPORT_RE = new RegExp(
  `(?:^|[;\\n])\\s*import\\s+(?!type\\b)(?:[^;\\n]*?\\s+from\\s+|\\{[^}]*\\}\\s+from\\s+)?['"]${FORBIDDEN_MONACO_SPECIFIER}['"]`,
);
const RE_EXPORT_ROOT_RE = new RegExp(
  `(?:^|[;\\n])\\s*export\\s+(?!type\\b)(?:[^;\\n]*?|\\{[^}]*\\})\\s+from\\s+['"]${FORBIDDEN_MONACO_SPECIFIER}['"]`,
);
const DYNAMIC_OR_REQUIRE_RE = new RegExp(
  `\\b(?:import|require)\\s*\\(\\s*['"]${FORBIDDEN_MONACO_SPECIFIER}['"]\\s*\\)`,
);
const EXCLUDED_NS_ACCESS_RE =
  /(?:\b\w*monaco\w*\s*(?:\.\s*(?:typescript|lsp)\b|\[\s*['"](?:typescript|lsp)['"]\s*\])|\{[^}]*\b(?:typescript|lsp)\b[^}]*\}\s*=\s*\w*monaco\w*)/i;

function hasForbiddenMonacoRootImport(code: string): boolean {
  return (
    STATIC_VALUE_IMPORT_RE.test(code) ||
    RE_EXPORT_ROOT_RE.test(code) ||
    DYNAMIC_OR_REQUIRE_RE.test(code)
  );
}

function hasExcludedNamespaceAccess(code: string): boolean {
  return EXCLUDED_NS_ACCESS_RE.test(code);
}

test('contract detectors catch ASI imports, editor.main, dynamic imports, bracket and destructured namespace access', () => {
  assert.equal(
    hasForbiddenMonacoRootImport("import type * as Monaco from 'monaco-editor'\n"),
    false,
  );
  assert.equal(
    hasForbiddenMonacoRootImport("export type { editor } from 'monaco-editor'\n"),
    false,
  );
  assert.equal(
    hasForbiddenMonacoRootImport("import * as m from 'monaco-editor'\nconst x = 1"),
    true,
  );
  assert.equal(hasForbiddenMonacoRootImport("import 'monaco-editor'\nconst x = 1"), true);
  assert.equal(hasForbiddenMonacoRootImport("import {\n  editor,\n} from 'monaco-editor'\n"), true);
  assert.equal(hasForbiddenMonacoRootImport("import 'monaco-editor/editor/editor.main'\n"), true);
  assert.equal(hasForbiddenMonacoRootImport("const m = await import('monaco-editor')"), true);
  assert.equal(hasForbiddenMonacoRootImport("export { editor } from 'monaco-editor'\n"), true);

  assert.equal(hasExcludedNamespaceAccess('monacoInstance.typescript.typescriptDefaults'), true);
  assert.equal(hasExcludedNamespaceAccess("monacoInstance['lsp']"), true);
  assert.equal(hasExcludedNamespaceAccess('const { typescript } = monacoInstance'), true);
  assert.equal(hasExcludedNamespaceAccess('monacoInstance.languages.registerHoverProvider'), false);
});

test('no frontend runtime source file imports the full monaco-editor root entrypoint or uses excluded namespaces', () => {
  const files = collectTsFiles(FRONTEND_SRC_DIR);
  const rootImportOffenders: string[] = [];
  const excludedNamespaceOffenders: string[] = [];

  for (const file of files) {
    const code = stripComments(readFileSync(file, 'utf-8'));
    if (hasForbiddenMonacoRootImport(code)) {
      rootImportOffenders.push(file);
    }
    if (hasExcludedNamespaceAccess(code)) {
      excludedNamespaceOffenders.push(file);
    }
  }

  assert.deepEqual(
    rootImportOffenders,
    [],
    `Expected zero runtime imports of 'monaco-editor' root/editor.main entrypoint, found: ${rootImportOffenders.join(', ')}`,
  );
  assert.deepEqual(
    excludedNamespaceOffenders,
    [],
    `Expected zero runtime accesses to excluded monaco.typescript / monaco.lsp namespaces, found: ${excludedNamespaceOffenders.join(', ')}`,
  );
});

test('monaco-runtime.ts excludes all unused heavy modules, exports PrunedMonaco, and keeps core IDE features', () => {
  assert.equal(existsSync(RUNTIME_FILE), true, 'monaco-runtime.ts must exist');
  const code = stripComments(readFileSync(RUNTIME_FILE, 'utf-8'));
  const setupCode = stripComments(readFileSync(SETUP_FILE, 'utf-8'));

  assert.match(
    code,
    /export\s+type\s+PrunedMonaco\s*=\s*Omit<\s*typeof\s+Monaco\s*,\s*['"]typescript['"]\s*\|\s*['"]lsp['"]\s*>/,
    'monaco-runtime.ts must export PrunedMonaco omitting typescript and lsp namespaces',
  );
  assert.match(
    setupCode,
    /export\s+function\s+ensureMonacoConfigured\(\)\s*:\s*PrunedMonaco\b/,
    'monaco-setup.ts must return PrunedMonaco from ensureMonacoConfigured()',
  );

  const excludedModules = [
    'editor/editor.main',
    'esm/vs/editor/editor.main',
    'languages/features/typescript/register',
    'monaco-lsp-client',
    'diffEditorBreadcrumbs',
    'structuralDiff.contribution',
    'gpuActions',
    'iPadShowKeyboard',
    'toggleHighContrast',
    'inspectTokens',
    'standaloneHelpQuickAccess',
  ];

  // Scan full stripped code (including multi-line imports and dynamic import()) for excluded specifiers
  for (const excluded of excludedModules) {
    assert.equal(
      code.includes(excluded),
      false,
      `monaco-runtime.ts must not reference excluded module ${excluded}`,
    );
  }

  const requiredImports = [
    'monaco-editor/editor/editor.api',
    'monaco-editor/editor/browser/widget/diffEditor/diffEditor.contribution',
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
      code.includes(`'${specifier}'`) || code.includes(`"${specifier}"`),
      `monaco-runtime.ts must actively import ${specifier}`,
    );
  }
});
