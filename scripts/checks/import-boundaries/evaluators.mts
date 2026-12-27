/**
 * @file 提供导入边界检查器的 AST 提取与单项静态规则评估纯函数。
 * @implementation 使用 Babel 解析或复用共享 AST 提取模块引用、类型逃逸与 export * 通配重导出，并实现行数分级、SRP 复合命名、插件导入隔离、自穿透、宿主 localStorage 与 shared Schema 重复定义检查。
 * @updated 2026-12-28T03:25:00+08:00
 */
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import {
  DECLARATIVE_LINE_LIMIT_EXEMPTIONS,
  FILE_LINE_LIMITS,
  HARD_LINE_LIMIT,
  HOST_ATELIER_LITERAL_LIMITS,
  HOST_ATELIER_LITERAL_RE,
  LEGACY_LARGE_FILE_LIMITS,
  RATCHET_LINE_LIMIT,
  SOFT_LINE_LIMIT,
  featureOwner,
  inDirectory,
  isTest,
} from './rules.mjs';

function literal(node: t.Node | null | undefined): string | undefined {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0)
    return node.quasis[0]?.value.cooked ?? undefined;
  return undefined;
}

export function evaluateHostAtelierLiterals(relFile: string, source: string): string | undefined {
  if (
    relFile === 'frontend/src/app/panels/registry.ts' ||
    isTest(relFile) ||
    (!relFile.startsWith('frontend/src/app/workspace/') &&
      !relFile.startsWith('frontend/src/app/panels/'))
  ) {
    return undefined;
  }
  const matches = source.match(HOST_ATELIER_LITERAL_RE);
  const count = matches ? matches.length : 0;
  if (count === 0) return undefined;
  const baseline = Object.hasOwn(HOST_ATELIER_LITERAL_LIMITS, relFile)
    ? (HOST_ATELIER_LITERAL_LIMITS[relFile] ?? 0)
    : 0;
  if (count > baseline) {
    return `${relFile}: has ${count} hardcoded 'atelier.*' literal(s), exceeding ratchet baseline ${baseline} (use PanelManifest helpers in frontend/src/app/panels/registry.ts instead)`;
  }
  return undefined;
}

export interface SourceAnalysis {
  readonly references: { specifier: string; line: number }[];
  readonly typeEscapes: { kind: string; line: number }[];
  readonly exportAllLines: number[];
}

export function analyzeTree(tree: t.File): SourceAnalysis {
  const references: { specifier: string; line: number }[] = [];
  const typeEscapes: { kind: string; line: number }[] = [];
  const exportAllLines: number[] = [];
  const reportedAsAny = new Set<t.Node>();
  t.traverseFast(tree, (node) => {
    if (t.isTSAsExpression(node) && t.isTSAnyKeyword(node.typeAnnotation)) {
      reportedAsAny.add(node.typeAnnotation);
      typeEscapes.push({ kind: 'as any', line: node.loc?.start.line ?? 1 });
    } else if (t.isTSAnyKeyword(node) && !reportedAsAny.has(node)) {
      typeEscapes.push({ kind: 'any', line: node.loc?.start.line ?? 1 });
    }
    let argument: t.Node | null | undefined;
    if (t.isExportAllDeclaration(node)) {
      exportAllLines.push(node.loc?.start.line ?? 1);
      argument = node.source;
    } else if (t.isImportDeclaration(node) || t.isExportNamedDeclaration(node)) {
      if (
        t.isExportNamedDeclaration(node) &&
        node.specifiers.some((spec) => t.isExportNamespaceSpecifier(spec))
      ) {
        exportAllLines.push(node.loc?.start.line ?? 1);
      }
      argument = node.source;
    } else if (t.isImportExpression(node)) argument = node.source;
    else if (t.isTSImportType(node)) argument = node.argument;
    else if (t.isTSExternalModuleReference(node)) argument = node.expression;
    else if (
      t.isCallExpression(node) &&
      (t.isIdentifier(node.callee, { name: 'require' }) ||
        (t.isMemberExpression(node.callee) &&
          t.isIdentifier(node.callee.object, { name: 'require' }) &&
          t.isIdentifier(node.callee.property, { name: 'resolve' })))
    )
      argument = node.arguments[0];
    const specifier = literal(argument);
    if (specifier !== undefined) references.push({ specifier, line: node.loc?.start.line ?? 1 });
  });
  for (const comment of tree.comments ?? []) {
    const match = /@ts-(?:ignore|expect-error|nocheck)\b/.exec(comment.value);
    if (match) {
      typeEscapes.push({ kind: match[0], line: comment.loc?.start.line ?? 1 });
    }
  }
  return { references, typeEscapes, exportAllLines };
}

export function analyzeSource(source: string, filename: string): SourceAnalysis {
  const tree = parse(source, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
  return analyzeTree(tree);
}

export interface LineLimitEvaluation {
  error?: string;
  softWarning?: string;
  tier?: 'governed' | 'hard' | 'ratchet' | 'info';
}

export function evaluateLineLimit(
  file: string,
  lines: number,
  legacyLimits: Readonly<Record<string, number>> = LEGACY_LARGE_FILE_LIMITS,
): LineLimitEvaluation {
  if (Object.hasOwn(FILE_LINE_LIMITS, file)) {
    const governedLimit = FILE_LINE_LIMITS[file];
    if (governedLimit !== undefined && lines > governedLimit) {
      return {
        error: `${file}: ${lines} lines exceeds the ${governedLimit}-line boundary.`,
        tier: 'governed',
      };
    }
    return { tier: 'governed' };
  }

  const actionLimit =
    !isTest(file) && inDirectory(file, 'shared/actions') && file !== 'shared/actions/types.ts'
      ? 120
      : undefined;
  const scopedLimit = actionLimit ?? (inDirectory(file, 'server/http') ? 350 : undefined);
  if (scopedLimit !== undefined) {
    if (lines > scopedLimit) {
      return {
        error: `${file}: ${lines} lines exceeds the ${scopedLimit}-line boundary.`,
        tier: 'governed',
      };
    }
    return { tier: 'governed' };
  }

  if (!isTest(file) && /^scripts\/checks\/[^/]+\.mts$/.test(file)) {
    if (lines > RATCHET_LINE_LIMIT) {
      return {
        tier: 'info',
        softWarning: `${file}: ${lines} lines (scripts/checks soft threshold ${RATCHET_LINE_LIMIT}; consider splitting)`,
      };
    }
    return {};
  }

  const isDeclarative = DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((pattern) => pattern.test(file));
  if (isTest(file) || isDeclarative || inDirectory(file, 'scripts')) {
    return {};
  }

  if (Object.hasOwn(legacyLimits, file)) {
    const baseline = legacyLimits[file];
    if (baseline !== undefined && lines > baseline) {
      return {
        error: `${file}: ${lines} lines exceeds the ${baseline}-line legacy ratchet baseline.`,
        tier: lines > HARD_LINE_LIMIT ? 'hard' : 'ratchet',
      };
    }
    if (lines > HARD_LINE_LIMIT) return { tier: 'hard' };
    if (lines > RATCHET_LINE_LIMIT) return { tier: 'ratchet' };
    if (lines > SOFT_LINE_LIMIT) {
      return {
        tier: 'info',
        softWarning: `${file}: ${lines} lines (soft threshold ${SOFT_LINE_LIMIT}; consider splitting by responsibility)`,
      };
    }
    return {};
  }

  if (lines > HARD_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${HARD_LINE_LIMIT}-line hard limit.`,
      tier: 'hard',
    };
  }
  if (lines > RATCHET_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${RATCHET_LINE_LIMIT}-line baseline ratchet; split by responsibility instead of adding new >${RATCHET_LINE_LIMIT}-line files.`,
      tier: 'ratchet',
    };
  }
  if (lines > SOFT_LINE_LIMIT) {
    return {
      tier: 'info',
      softWarning: `${file}: ${lines} lines (soft threshold ${SOFT_LINE_LIMIT}; consider splitting by responsibility)`,
    };
  }
  return {};
}

/**
 * Enforce Single Responsibility Principle on source filenames:
 * reject compound "-and-" filenames (excluding test/spec files), including declarative catalogs and plugin sources.
 */
export function evaluateSrpFileName(file: string): string | undefined {
  if (isTest(file)) return undefined;
  const basename = file.slice(file.lastIndexOf('/') + 1);
  if (/-and-/.test(basename)) {
    return `${file}: compound "-and-" filename violates Single Responsibility Principle; split into dedicated single-purpose modules.`;
  }
  return undefined;
}

const HOST_INTERNAL_ALIAS_RE = /^(?:@(?:shared|features|components)?\/|#(server|shared|desktop)\/)/;

/**
 * Enforce plugin isolation boundaries inside examples/plugins/<name>/src/:
 * disallow relative imports that escape the plugin root directory and disallow host internal aliases.
 */
export function evaluatePluginImportSpecifier(
  pluginDirAbs: string,
  fileAbs: string,
  relFile: string,
  specifier: string,
  line: number,
): string | undefined {
  if (isTest(relFile)) return undefined;
  const clean = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
  if (HOST_INTERNAL_ALIAS_RE.test(clean)) {
    return `${relFile}:${line}: ${JSON.stringify(specifier)}: plugin source cannot import host internal alias; use @atelier/plugin-sdk*.`;
  }
  if (clean.startsWith('.')) {
    const resolvedTarget = resolve(dirname(fileAbs), clean);
    const relToPlugin = relative(pluginDirAbs, resolvedTarget).split('\\').join('/');
    if (relToPlugin === '..' || relToPlugin.startsWith('../') || isAbsolute(relToPlugin)) {
      return `${relFile}:${line}: ${JSON.stringify(specifier)}: plugin relative import escapes plugin root; import from @atelier/plugin-sdk* instead.`;
    }
  }
  return undefined;
}

/**
 * Forbid frontend/src/features/<name>/** (non-test) from importing its own feature via `@features/<name>/*`.
 */
export function evaluateFeatureSelfImport(
  relFile: string,
  specifier: string,
  line: number,
): string | undefined {
  if (isTest(relFile)) return undefined;
  const owner = featureOwner(relFile);
  if (!owner) return undefined;
  const clean = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
  if (clean.startsWith(`@features/${owner}/`)) {
    return `${relFile}:${line}: ${JSON.stringify(specifier)}: self-penetration "@features/${owner}/*" import is forbidden inside features/${owner}/; use a relative path instead.`;
  }
  return undefined;
}

const DIRECT_LOCAL_STORAGE_RE = /\b(?:window|globalThis)\.localStorage\b/g;

/**
 * Forbid frontend/src/app/** (except storage-keys.ts and tests) from calling window/globalThis.localStorage directly.
 */
export function evaluateAppDirectLocalStorage(relFile: string, source: string): string[] {
  if (
    isTest(relFile) ||
    !inDirectory(relFile, 'frontend/src/app') ||
    relFile === 'frontend/src/app/storage-keys.ts'
  ) {
    return [];
  }
  const issues: string[] = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? '';
    if (DIRECT_LOCAL_STORAGE_RE.test(text)) {
      DIRECT_LOCAL_STORAGE_RE.lastIndex = 0;
      issues.push(
        `${relFile}:${i + 1}: direct window/globalThis.localStorage access is forbidden in frontend/src/app/**; use helpers in frontend/src/app/storage-keys.ts.`,
      );
    }
  }
  return issues;
}

/**
 * Forbid shared/** files (non-test) from declaring both FooSchema and handwritten `export interface Foo`.
 */
export function evaluateSharedSchemaInterfaceDuplicate(relFile: string, source: string): string[] {
  if (isTest(relFile) || !inDirectory(relFile, 'shared')) return [];
  const schemas = new Map<string, string>();
  for (const match of source.matchAll(/\b(?:export\s+)?const\s+([A-Za-z0-9_]+)Schema\s*=/g)) {
    if (match[1]) schemas.set(match[1].toLowerCase(), `${match[1]}Schema`);
  }
  if (schemas.size === 0) return [];
  const issues: string[] = [];
  for (const match of source.matchAll(/\bexport\s+interface\s+([A-Za-z0-9_]+)\b/g)) {
    const name = match[1];
    const schemaName = name ? schemas.get(name.toLowerCase()) : undefined;
    if (name && schemaName) {
      const line = source.slice(0, match.index ?? 0).split(/\r?\n/).length;
      issues.push(
        `${relFile}:${line}: "${name}" duplicates "${schemaName}"; derive with z.infer<typeof ${schemaName}> instead of handwritten export interface ${name}.`,
      );
    }
  }
  return issues;
}
