/**
 * @file 检查前端数据请求与查询层边界。
 * @implementation 复用共享只读 Babel AST 识别请求及查询调用，强制所有前端服务端读写收敛至 frontend/src/use-query/<领域>/use-*.ts（排除测试文件与 frontend/src/test-helpers/ 测试辅助目录），禁止向 api() 的内联 options.body 属性传入 JSON.stringify(...)，并隔离上报单文件语法错误。
 * @updated 2026-12-29T12:00:00+08:00
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { SourceParseError, createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';

const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));
const queryMethods = new Set([
  'useQuery',
  'useQueries',
  'useSuspenseQuery',
  'useSuspenseQueries',
  'useInfiniteQuery',
  'useMutation',
  'queryOptions',
  'infiniteQueryOptions',
  'mutationOptions',
  'useQueryClient',
]);
const trackedMethod = (module: string, name: string) =>
  (module === '@tanstack/react-query' && queryMethods.has(name)) ||
  (module.endsWith('/api/client') && ['api', 'apiAudio', 'bootstrap'].includes(name)) ||
  name === 'useResource';

function unwrapExpression(node: t.Node): t.Node {
  let current: t.Node = node;
  while (
    t.isParenthesizedExpression(current) ||
    t.isTSAsExpression(current) ||
    t.isTSSatisfiesExpression(current) ||
    t.isTSNonNullExpression(current) ||
    t.isTSTypeAssertion(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isJsonIdentifier(node: t.Node): boolean {
  const unwrapped = unwrapExpression(node);
  if (t.isIdentifier(unwrapped, { name: 'JSON' })) return true;
  if (
    t.isMemberExpression(unwrapped) &&
    !unwrapped.computed &&
    t.isIdentifier(unwrapped.object) &&
    ['window', 'globalThis'].includes(unwrapped.object.name) &&
    t.isIdentifier(unwrapped.property, { name: 'JSON' })
  ) {
    return true;
  }
  return false;
}

function containsJsonStringifyCall(node: t.Node): boolean {
  const unwrapped = unwrapExpression(node);
  if (t.isCallExpression(unwrapped)) {
    const callee = unwrapExpression(unwrapped.callee);
    if (t.isMemberExpression(callee) && isJsonIdentifier(callee.object)) {
      if (!callee.computed && t.isIdentifier(callee.property, { name: 'stringify' })) return true;
      if (callee.computed && t.isStringLiteral(callee.property, { value: 'stringify' })) {
        return true;
      }
    }
    if (t.isIdentifier(callee, { name: 'String' }) && unwrapped.arguments.length > 0) {
      return unwrapped.arguments.some((arg) => containsJsonStringifyCall(arg));
    }
    return false;
  }
  if (t.isTemplateLiteral(unwrapped)) {
    return unwrapped.expressions.some((expr) => containsJsonStringifyCall(expr));
  }
  if (t.isBinaryExpression(unwrapped) && unwrapped.operator === '+') {
    return containsJsonStringifyCall(unwrapped.left) || containsJsonStringifyCall(unwrapped.right);
  }
  if (t.isConditionalExpression(unwrapped)) {
    return (
      containsJsonStringifyCall(unwrapped.consequent) ||
      containsJsonStringifyCall(unwrapped.alternate)
    );
  }
  if (t.isLogicalExpression(unwrapped)) {
    return containsJsonStringifyCall(unwrapped.left) || containsJsonStringifyCall(unwrapped.right);
  }
  return false;
}

function isBodyProperty(prop: t.ObjectMember | t.SpreadElement): prop is t.ObjectProperty {
  if (!t.isObjectProperty(prop)) return false;
  if (!prop.computed && t.isIdentifier(prop.key, { name: 'body' })) return true;
  if (t.isStringLiteral(prop.key, { value: 'body' })) return true;
  return false;
}

function findApiStringifiedBodyErrors(file: string, tree: t.File): string[] {
  const apiFns = new Set<string>();
  const apiNamespaces = new Set<string>();
  for (const node of tree.program.body) {
    if (!t.isImportDeclaration(node) || node.importKind === 'type') continue;
    if (!node.source.value.endsWith('/api/client')) continue;
    for (const spec of node.specifiers) {
      if (t.isImportNamespaceSpecifier(spec)) apiNamespaces.add(spec.local.name);
      if (!t.isImportSpecifier(spec) || spec.importKind === 'type') continue;
      const importedName = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
      if (importedName === 'api' || importedName === 'apiAudio') {
        apiFns.add(spec.local.name);
      }
    }
  }
  if (apiFns.size === 0 && apiNamespaces.size === 0) return [];

  const found: string[] = [];
  t.traverseFast(tree, (node) => {
    if (!t.isCallExpression(node)) return;
    const fn = node.callee;
    const isApiCall =
      (t.isIdentifier(fn) && apiFns.has(fn.name)) ||
      (t.isMemberExpression(fn) &&
        !fn.computed &&
        t.isIdentifier(fn.object) &&
        apiNamespaces.has(fn.object.name) &&
        t.isIdentifier(fn.property) &&
        (fn.property.name === 'api' || fn.property.name === 'apiAudio'));
    if (!isApiCall) return;

    const optionsArg = node.arguments[1];
    if (!optionsArg) return;
    const unwrappedOptions = unwrapExpression(optionsArg);
    if (!t.isObjectExpression(unwrappedOptions)) return;

    for (const prop of unwrappedOptions.properties) {
      if (!isBodyProperty(prop)) continue;
      if (containsJsonStringifyCall(prop.value)) {
        const line = prop.loc?.start.line;
        const location = line ? `${file}:${line}` : file;
        found.push(
          `${location}: api() 会自动序列化 JSON 请求体，禁止向 body 属性传入 JSON.stringify(...)。`,
        );
      }
    }
  });
  return found;
}

function findQueryBoundaryErrorsInTree(file: string, tree: t.File): string[] {
  const errors: string[] = [...findApiStringifiedBodyErrors(file, tree)];
  const hooks = new Map<string, string>();
  const namespaces = new Map<string, string>();
  for (const node of tree.program.body) {
    if (!t.isImportDeclaration(node) || node.importKind === 'type') continue;
    for (const spec of node.specifiers) {
      if (t.isImportNamespaceSpecifier(spec)) namespaces.set(spec.local.name, node.source.value);
      if (!t.isImportSpecifier(spec) || spec.importKind === 'type') continue;
      const name = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
      if (trackedMethod(node.source.value, name)) hooks.set(spec.local.name, name);
    }
  }
  let requests = 0;
  const inQuery = file.startsWith('use-query/');
  t.traverseFast(tree, (node) => {
    if (!t.isCallExpression(node)) return;
    const fn = node.callee;
    let operation: string | undefined;
    if (t.isIdentifier(fn)) operation = fn.name === 'fetch' ? 'fetch' : hooks.get(fn.name);
    if (t.isMemberExpression(fn) && t.isIdentifier(fn.object) && t.isIdentifier(fn.property)) {
      const mod = namespaces.get(fn.object.name);
      if (mod && trackedMethod(mod, fn.property.name)) operation = fn.property.name;
      if (['window', 'globalThis'].includes(fn.object.name) && fn.property.name === 'fetch')
        operation = 'fetch';
    }
    if (!operation) return;
    if (operation === 'api' || operation === 'apiAudio' || operation === 'fetch') requests++;
    if (inQuery) return;
    const line = node.loc?.start.line;
    const location = line ? `${file}:${line}` : file;
    errors.push(
      `${location}: ${operation} 应移入 frontend/src/use-query/<领域>/，业务编排放入功能 hook。`,
    );
  });
  if (inQuery && requests) {
    if (!/^use-query\/[\w-]+\/use-[\w-]+\.ts$/.test(file) || requests > 1)
      errors.push(`${file}: 每个 API 操作应有独立的 use-query/<领域>/use-*.ts 文件。`);
  }
  return errors;
}

export function runQueryBoundariesSelfTest(): void {
  const cases: ReadonlyArray<{ name: string; source: string; expectError: boolean }> = [
    {
      name: 'direct JSON.stringify in api body',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: JSON.stringify({ a: 1 }) });`,
      expectError: true,
    },
    {
      name: 'aliased api import with globalThis.JSON.stringify',
      source: `import { api as callApi } from '@/api/client'; callApi('/api/x', { method: 'POST', body: globalThis.JSON.stringify({ a: 1 }) });`,
      expectError: true,
    },
    {
      name: 'namespace import with conditional JSON.stringify',
      source: `import * as client from '@/api/client'; client.api('/api/x', { method: 'POST', body: cond ? JSON.stringify(a) : b });`,
      expectError: true,
    },
    {
      name: 'template literal wrapping JSON.stringify',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: \`\${JSON.stringify({ a: 1 })}\` });`,
      expectError: true,
    },
    {
      name: 'String() wrapping JSON.stringify',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: String(JSON.stringify({ a: 1 })) });`,
      expectError: true,
    },
    {
      name: 'plain object body passes',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: { a: 1 } });`,
      expectError: false,
    },
    {
      name: 'nested object field using JSON.stringify passes',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: { serialized: JSON.stringify({ a: 1 }) } });`,
      expectError: false,
    },
    {
      name: 'rawBody Blob passes',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', rawBody: new Blob(['a']) });`,
      expectError: false,
    },
  ];
  for (const testCase of cases) {
    const tree = parse(testCase.source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
    const found = findApiStringifiedBodyErrors('self-test.ts', tree);
    assert.equal(
      found.length > 0,
      testCase.expectError,
      `self-test failed for "${testCase.name}": got ${JSON.stringify(found)}`,
    );
  }

  // Zero-tolerance query boundary placement checks
  const directApiTree = parse(`import { api } from '@/api/client'; api('/api/x');`, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
  });
  assert.ok(
    findQueryBoundaryErrorsInTree('features/demo.tsx', directApiTree).some((e) =>
      e.includes('use-query'),
    ),
    'direct api() outside use-query/ must fail',
  );
  assert.deepEqual(findQueryBoundaryErrorsInTree('use-query/demo/use-x.ts', directApiTree), []);

  const multiRequestTree = parse(
    `import { api } from '@/api/client'; api('/api/x'); api('/api/y');`,
    {
      sourceType: 'module',
      plugins: ['typescript', 'jsx'],
    },
  );
  assert.ok(
    findQueryBoundaryErrorsInTree('use-query/demo/use-x.ts', multiRequestTree).some((e) =>
      e.includes('独立的 use-query'),
    ),
    'multiple api() calls in one use-query hook must fail',
  );

  assert.equal(
    isQueryBoundarySourceFile('frontend/src/test-helpers/browser-mount.ts', 'browser-mount.ts'),
    false,
    'frontend/src/test-helpers/ must be excluded from query boundary checks',
  );
  assert.equal(
    isQueryBoundarySourceFile('frontend/src/features/demo.ts', 'demo.ts'),
    true,
    'frontend feature source files must remain checked',
  );

  console.log(`Query boundaries self-test passed (${cases.length + 5} cases).`);
}

function isQueryBoundarySourceFile(relPath: string, name: string): boolean {
  if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) return false;
  if (relPath.startsWith('frontend/src/test-helpers/')) return false;
  return true;
}

export async function runQueryBoundariesCheck(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(repoRoot);
  const errors: string[] = [];

  const sourceFiles = await snapshot.listFiles(['frontend/src'], isQueryBoundarySourceFile);

  for (const entry of sourceFiles) {
    const file = entry.relPath.slice('frontend/src/'.length);
    if (file === 'api/client.ts') continue;
    let tree: t.File;
    try {
      tree = snapshot.parseAst(entry.relPath, entry.content);
    } catch (error) {
      if (error instanceof SourceParseError) {
        errors.push(error.message);
        continue;
      }
      throw error;
    }
    errors.push(...findQueryBoundaryErrorsInTree(file, tree));
  }

  return {
    errors,
    summary: 'Query boundaries checked.',
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runQueryBoundariesSelfTest();
  } else {
    const { errors, summary } = await runQueryBoundariesCheck(defaultRepoRoot);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(summary);
  }
}
