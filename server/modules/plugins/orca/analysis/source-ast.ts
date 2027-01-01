/**
 * @file Extracts Orca method, import and runtime requirements from JavaScript and TypeScript ASTs.
 * @implementation Traverses runtime nodes with lexical aliases, literal arguments, source locations and a shared work budget.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { Evidence } from './evidence.js';

class Scope {
  private readonly names = new Map<string, string>();
  readonly depth: number;
  constructor(readonly parent?: Scope) {
    this.depth = (parent?.depth ?? 0) + 1;
  }
  get(key: string): string | undefined {
    return this.names.get(key) ?? this.parent?.get(key);
  }
  set(key: string, value: string) {
    this.names.set(key, value);
  }
}
interface AnalysisInput {
  file: string;
  line: number;
  source: string;
  evidence: Evidence;
  budget: { nodes: number };
  dependency: (specifier: string, line: number) => void;
}
function property(n: t.Node | undefined | null, computed: boolean): string | undefined {
  return t.isStringLiteral(n) ? n.value : !computed && t.isIdentifier(n) ? n.name : undefined;
}
function resolved(n: t.Node | undefined | null, scope: Scope, depth = 0): string | undefined {
  if (!n || depth > 15) return;
  if (t.isIdentifier(n))
    return (
      scope.get(n.name) ??
      ([
        'orca',
        'window',
        'globalThis',
        'require',
        'fetch',
        'WebSocket',
        'Worker',
        'eval',
        'Function',
        'document',
        'navigator',
        'localStorage',
      ].includes(n.name)
        ? n.name
        : undefined)
    );
  if (
    t.isTSAsExpression(n) ||
    t.isTSNonNullExpression(n) ||
    t.isParenthesizedExpression(n) ||
    t.isTSSatisfiesExpression(n)
  )
    return resolved(n.expression, scope, depth + 1);
  if (t.isMemberExpression(n) || t.isOptionalMemberExpression(n)) {
    const obj = resolved(n.object, scope, depth + 1);
    const prop =
      property(n.property, n.computed) ??
      (t.isIdentifier(n.property) ? scope.get('#' + n.property.name) : undefined);
    if (!obj) return;
    if ((obj === 'window' || obj === 'globalThis') && prop === 'orca') return 'orca';
    return obj + '.' + (prop ?? '*');
  }
  if (t.isCallExpression(n) || t.isOptionalCallExpression(n)) {
    const name = resolved(n.callee, scope, depth + 1);
    if (name?.endsWith('.bind')) return name.slice(0, -5);
  }
  return;
}
function literal(n: t.Node | undefined | null, scope: Scope) {
  if (t.isStringLiteral(n)) return n.value;
  if (t.isTemplateLiteral(n) && !n.expressions.length)
    return n.quasis[0]?.value.cooked ?? undefined;
  return t.isIdentifier(n) ? scope.get('#' + n.name) : undefined;
}
function declare(pattern: t.Node, value: string | undefined, scope: Scope) {
  if (t.isIdentifier(pattern)) {
    scope.set(pattern.name, value ?? '');
    scope.set('#' + pattern.name, '');
    return;
  }
  if (t.isObjectPattern(pattern))
    for (const item of pattern.properties) {
      if (t.isObjectProperty(item)) {
        const key = property(item.key, item.computed);
        declare(item.value, value && key ? value + '.' + key : undefined, scope);
      }
    }
}
const unsafeBrowser = new Set([
  'fetch',
  'WebSocket',
  'Worker',
  'eval',
  'Function',
  'navigator.clipboard.writeText',
  'navigator.clipboard.readText',
  'window.open',
  'window.fetch',
  'globalThis.fetch',
]);
function needsDiffReview(args: t.Node | undefined): boolean {
  if (!args) return false;
  if (!t.isObjectExpression(args)) return true;
  return args.properties.some(
    (p) =>
      !t.isObjectProperty(p) ||
      p.computed ||
      (['staged', 'untracked'].includes(property(p.key, false) ?? '') &&
        !t.isBooleanLiteral(p.value, { value: false })),
  );
}
function observeCall(
  node: t.CallExpression | t.OptionalCallExpression | t.NewExpression,
  scope: Scope,
  line: number,
  input: AnalysisInput,
) {
  const { file, evidence, dependency } = input;
  const name = resolved(node.callee, scope);
  const arg = literal(node.arguments[0], scope);
  if (name === 'require' || node.callee.type === 'Import') {
    if (arg) dependency(arg, line);
    else evidence.uncertain('unresolved_import', file, line, 'import:*');
    return;
  }
  if (name && unsafeBrowser.has(name)) {
    const reviewed = name === 'Worker' && evidence.reviewedEditor === 'sqlite-browser';
    if (!reviewed) evidence.warnings.add('unsupported_browser_api');
    evidence.add('browser:' + name, reviewed ? 'covered' : 'missing', file, line);
    return;
  }
  if (name === 'adapter.git') {
    evidence.orca(
      'plugin.request',
      'git',
      arg,
      file,
      line,
      arg === 'diff' && needsDiffReview(node.arguments[1]),
    );
    return;
  }
  if (!name?.startsWith('orca.') || name.endsWith('.bind')) return;
  const options = node.arguments[1];
  const fields = t.isObjectExpression(options)
    ? options.properties.filter((p) => t.isObjectProperty(p))
    : [];
  const op = fields.find((p) => property(p.key, p.computed) === 'op');
  const nested = fields.find((p) => property(p.key, p.computed) === 'args')?.value;
  const partialDiff = needsDiffReview(nested ?? options);
  evidence.orca(
    name.slice(5),
    arg,
    op ? literal(op.value, scope) : undefined,
    file,
    line,
    partialDiff,
  );
}
export function inspectSource(input: AnalysisInput) {
  const { file, source, evidence } = input;
  const ast = parse(source, {
    sourceType: 'unambiguous',
    plugins: /\.[cm]?ts$/iu.test(file) ? ['typescript'] : ['typescript', 'jsx'],
    createImportExpressions: true,
    attachComment: false,
  });
  const stack: { node: t.Node; scope: Scope }[] = [{ node: ast.program, scope: new Scope() }];
  while (stack.length) {
    const item = stack.pop();
    if (!item) break;
    if (--input.budget.nodes < 0) {
      evidence.uncertain('scan_limit', file, input.line, 'source:scan-limit');
      return;
    }
    const { node } = item;
    let { scope } = item;
    const line = input.line + (node.loc?.start.line ?? 1) - 1;
    if (scope.depth > 96) {
      evidence.uncertain('scan_limit', file, line, 'source:scan-limit');
      continue;
    }
    // A request wrapper can add cancellation, paging or a legacy fallback around
    // plugin.request. Only follow it when its body actually forwards the first argument.
    if (
      t.isFunctionDeclaration(node) &&
      node.id?.name === 'request' &&
      (node.end ?? 0) - (node.start ?? 0) < 12000
    ) {
      const first = node.params[0];
      if (t.isIdentifier(first))
        t.traverseFast(node.body, (n) => {
          if (
            (t.isCallExpression(n) || t.isOptionalCallExpression(n)) &&
            resolved(n.callee, scope) === 'orca.plugin.request' &&
            t.isIdentifier(n.arguments[0], { name: first.name })
          )
            scope.set('request', 'orca.plugin.request');
        });
    }
    if (t.isTSTypeAliasDeclaration(node) && t.isTSIndexedAccessType(node.typeAnnotation)) {
      const { objectType, indexType } = node.typeAnnotation;
      if (
        t.isTSTypeReference(objectType) &&
        t.isIdentifier(objectType.typeName) &&
        scope.get('type:' + objectType.typeName.name) === 'orca.plugin' &&
        t.isTSLiteralType(indexType) &&
        t.isStringLiteral(indexType.literal)
      )
        scope.set('type:' + node.id.name, 'orca.plugin.' + indexType.literal.value);
    }
    if (t.isFunction(node)) {
      scope = new Scope(scope);
      for (const p of node.params) {
        const ty =
          t.isIdentifier(p) && t.isTSTypeAnnotation(p.typeAnnotation)
            ? p.typeAnnotation.typeAnnotation
            : null;
        const api =
          t.isTSTypeReference(ty) &&
          t.isIdentifier(ty.typeName) &&
          /^(OrcaWorkerApi|OrcaApi)$/u.test(ty.typeName.name);
        const typed =
          t.isTSTypeReference(ty) && t.isIdentifier(ty.typeName)
            ? scope.get('type:' + ty.typeName.name)
            : undefined;
        declare(
          p,
          typed ?? (api || t.isIdentifier(p, { name: 'orca' }) ? 'orca' : undefined),
          scope,
        );
      }
    } else if (t.isBlockStatement(node)) scope = new Scope(scope);
    if (t.isVariableDeclaration(node))
      for (const d of node.declarations) {
        const value = resolved(d.init, scope),
          text = literal(d.init, scope);
        // Still report a mutable Orca alias, but retain uncertainty about later assignments.
        declare(d.id, value, scope);
        if (
          t.isArrowFunctionExpression(d.init) &&
          t.isIdentifier(d.id) &&
          t.isCallExpression(d.init.body)
        ) {
          const call = d.init.body,
            callee = resolved(call.callee, scope);
          const param = d.init.params[0];
          if (
            t.isIdentifier(param) &&
            t.isIdentifier(call.arguments[0], { name: param.name }) &&
            ['orca.plugin.request', 'orca.host.call'].includes(callee ?? '')
          )
            scope.set(d.id.name, callee ?? '');
          if (
            callee === 'orca.plugin.request' &&
            literal(call.arguments[0], scope) === 'git' &&
            t.isIdentifier(param) &&
            t.isObjectExpression(call.arguments[1]) &&
            call.arguments[1].properties.some(
              (p) =>
                t.isObjectProperty(p) &&
                property(p.key, p.computed) === 'op' &&
                t.isIdentifier(p.value, { name: param.name }),
            )
          )
            scope.set(d.id.name, 'adapter.git');
        }
        if (t.isIdentifier(d.id) && t.isCallExpression(d.init)) {
          const wrapped = d.init.arguments[0];
          if (
            t.isFunction(wrapped) &&
            t.isIdentifier(wrapped.params[0]) &&
            (wrapped.end ?? 0) - (wrapped.start ?? 0) < 12000
          ) {
            const parameter = wrapped.params[0].name,
              target = d.id.name;
            t.traverseFast(wrapped.body, (n) => {
              if (
                t.isCallExpression(n) &&
                resolved(n.callee, scope) === 'adapter.git' &&
                t.isIdentifier(n.arguments[0], { name: parameter })
              )
                scope.set(target, 'adapter.git');
            });
          }
        }
        if (t.isIdentifier(d.id) && text !== undefined && node.kind === 'const')
          scope.set('#' + d.id.name, text);
        if (value?.startsWith('orca') && node.kind !== 'const')
          evidence.uncertain('dynamic_method', file, line, 'alias:mutable');
      }
    if (t.isAssignmentExpression(node) && t.isIdentifier(node.left)) {
      if (
        scope.get(node.left.name)?.startsWith('orca') ||
        resolved(node.right, scope)?.startsWith('orca')
      )
        evidence.uncertain('dynamic_method', file, line, 'alias:reassigned');
      declare(node.left, undefined, scope);
    }
    if (t.isImportDeclaration(node)) {
      if (node.source.value === 'orca/host')
        for (const spec of node.specifiers)
          if (
            t.isImportSpecifier(spec) &&
            t.isIdentifier(spec.imported, { name: 'PluginBridgeApi' })
          )
            scope.set('type:' + spec.local.name, 'orca.plugin');
      if (node.importKind === 'type') continue;
      input.dependency(node.source.value, line);
      for (const s of node.specifiers)
        declare(s.local, node.source.value === 'orca' ? 'orca' : undefined, scope);
    }
    if (
      (t.isExportNamedDeclaration(node) || t.isExportAllDeclaration(node)) &&
      node.source &&
      node.exportKind !== 'type'
    )
      input.dependency(node.source.value, line);
    if (t.isImportExpression(node)) {
      const spec = literal(node.source, scope);
      if (spec) input.dependency(spec, line);
      else evidence.uncertain('unresolved_import', file, line, 'import:*');
    }
    if (t.isCallExpression(node) || t.isOptionalCallExpression(node) || t.isNewExpression(node))
      observeCall(node, scope, line, input);
    for (const key of [...(t.VISITOR_KEYS[node.type] ?? [])].reverse()) {
      if (['typeAnnotation', 'typeParameters', 'returnType', 'superTypeParameters'].includes(key))
        continue;
      const child: unknown = Reflect.get(node, key);
      if (Array.isArray(child)) {
        for (let i = child.length - 1; i >= 0; i--)
          if (t.isNode(child[i])) stack.push({ node: child[i], scope });
      } else if (t.isNode(child)) stack.push({ node: child, scope });
    }
  }
}
