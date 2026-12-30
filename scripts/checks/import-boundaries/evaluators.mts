/**
 * @file 提供导入边界检查器的 AST 提取与单项静态规则评估纯函数。
 * @implementation 使用 Babel 解析或复用共享 AST 提取模块引用（含模板字面量动态 import）、类型逃逸与 export * 通配重导出，并实现行数分级、SRP 复合命名、插件导入隔离、自穿透与基于 Babel tree.program.body 的 shared Schema 重复定义检查。
 * @updated 2026-12-29T04:35:00-08:00
 */
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import {
  DECLARATIVE_LINE_LIMIT_EXEMPTIONS,
  FILE_LINE_LIMITS,
  HARD_LINE_LIMIT,
  RATCHET_LINE_LIMIT,
  SCRIPTS_CHECKS_SOFT_LIMIT,
  SCRIPTS_LINE_RATCHET,
  SCRIPTS_RATCHET_LIMIT,
  SOFT_LINE_LIMIT,
  SOFT_LINE_RATCHET,
  featureOwner,
  inDirectory,
  isServerModuleIndex,
  isTest,
  serverModuleOwner,
} from './rules.mjs';

function literal(node: t.Node | null | undefined): string | undefined {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node)) {
    const prefix = node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw ?? '';
    if (node.expressions.length === 0) return prefix;
    return prefix || undefined;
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

export function evaluateLineLimit(file: string, lines: number): LineLimitEvaluation {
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
    if (lines > SCRIPTS_CHECKS_SOFT_LIMIT) {
      return {
        tier: 'info',
        softWarning: `${file}: ${lines} lines (scripts/checks soft threshold ${SCRIPTS_CHECKS_SOFT_LIMIT}; consider splitting)`,
      };
    }
    return {};
  }

  if (!isTest(file) && inDirectory(file, 'scripts')) {
    if (Object.hasOwn(SCRIPTS_LINE_RATCHET, file)) {
      const ceiling = SCRIPTS_LINE_RATCHET[file];
      if (ceiling !== undefined && lines > ceiling) {
        return {
          error: `${file}: ${lines} lines exceeds its scripts ratchet ceiling (${ceiling}); split by stage or scenario instead of growing.`,
          tier: 'ratchet',
        };
      }
      if (lines > SCRIPTS_RATCHET_LIMIT) {
        return {
          tier: 'info',
          softWarning: `${file}: ${lines} lines (scripts ratchet ceiling ${ceiling}; split into thin CLI entry + stage/scenario modules)`,
        };
      }
      return {};
    }
    if (lines > SCRIPTS_RATCHET_LIMIT) {
      return {
        error: `${file}: ${lines} lines exceeds the ${SCRIPTS_RATCHET_LIMIT}-line scripts ratchet; split into a thin CLI entry plus stage/scenario modules (see .claude/rules/repo-structure.md).`,
        tier: 'ratchet',
      };
    }
    return {};
  }

  const isDeclarative = DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((pattern) => pattern.test(file));
  if (isTest(file) || isDeclarative) {
    return {};
  }

  if (lines > HARD_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${HARD_LINE_LIMIT}-line hard limit.`,
      tier: 'hard',
    };
  }
  if (Object.hasOwn(SOFT_LINE_RATCHET, file)) {
    const ceiling = SOFT_LINE_RATCHET[file];
    if (ceiling !== undefined && lines > ceiling) {
      return {
        error: `${file}: ${lines} lines exceeds its soft ratchet ceiling (${ceiling}); shrink or split by responsibility instead of growing.`,
        tier: 'ratchet',
      };
    }
    if (lines > SOFT_LINE_LIMIT) {
      return {
        tier: 'info',
        softWarning: `${file}: ${lines} lines (soft ratchet ceiling ${ceiling}; consider splitting by responsibility)`,
      };
    }
    return {};
  }
  if (lines > RATCHET_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${RATCHET_LINE_LIMIT}-line baseline ratchet; split by responsibility instead of adding new >${RATCHET_LINE_LIMIT}-line files.`,
      tier: 'ratchet',
    };
  }
  if (lines > SOFT_LINE_LIMIT) {
    return {
      error: `${file}: ${lines} lines exceeds the ${SOFT_LINE_LIMIT}-line soft ratchet; split by responsibility instead of adding new >${SOFT_LINE_LIMIT}-line files.`,
      tier: 'ratchet',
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

const SCHEMA_CONST_NAME_RE = /^([A-Za-z0-9_]+)Schema$/;

/**
 * Forbid shared/** files (non-test) from declaring both FooSchema and handwritten `export interface Foo`.
 */
export function evaluateSharedSchemaInterfaceDuplicate(relFile: string, tree: t.File): string[] {
  if (isTest(relFile) || !inDirectory(relFile, 'shared')) return [];
  const schemas = new Map<string, string>();
  for (const stmt of tree.program.body) {
    const varDecl = t.isVariableDeclaration(stmt)
      ? stmt
      : t.isExportNamedDeclaration(stmt) && t.isVariableDeclaration(stmt.declaration)
        ? stmt.declaration
        : undefined;
    if (!varDecl || varDecl.kind !== 'const') continue;
    for (const decl of varDecl.declarations) {
      if (!t.isIdentifier(decl.id) || decl.id.typeAnnotation != null || decl.init === null)
        continue;
      const match = SCHEMA_CONST_NAME_RE.exec(decl.id.name);
      if (match?.[1]) {
        schemas.set(match[1].toLowerCase(), decl.id.name);
      }
    }
  }
  if (schemas.size === 0) return [];
  const issues: string[] = [];
  for (const stmt of tree.program.body) {
    if (!t.isExportNamedDeclaration(stmt) || !t.isTSInterfaceDeclaration(stmt.declaration)) {
      continue;
    }
    const name = stmt.declaration.id.name;
    const schemaName = schemas.get(name.toLowerCase());
    if (schemaName) {
      const line = stmt.declaration.loc?.start.line ?? stmt.loc?.start.line ?? 1;
      issues.push(
        `${relFile}:${line}: "${name}" duplicates "${schemaName}"; derive with z.infer<typeof ${schemaName}> instead of handwritten export interface ${name}.`,
      );
    }
  }
  return issues;
}

/**
 * Enforce server/runtime -> server/modules/<name>/index.ts barrel boundary (exempting tests)
 * and server/infra -> server/modules prohibition (including tests).
 */
export function evaluateServerLayerImport(
  file: string,
  target: string,
  location: string,
): string | undefined {
  const targetModule = serverModuleOwner(target);
  if (
    !isTest(file) &&
    inDirectory(file, 'server/runtime') &&
    targetModule &&
    !isServerModuleIndex(target)
  ) {
    return `${location}: runtime composition modules must import server/modules/${targetModule}/ through its root index.ts.`;
  }
  if (inDirectory(file, 'server/infra') && inDirectory(target, 'server/modules')) {
    return `${location}: server/infra modules cannot import server/modules.`;
  }
  return undefined;
}
