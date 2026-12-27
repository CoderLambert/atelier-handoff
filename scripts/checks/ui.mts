/**
 * @file 检查前端与插件基础控件的主题、控件、焦点环、动效约定及插件行数与硬编码颜色棘轮。
 * @implementation 用 Babel 和 PostCSS 识别宿主静态展示层写法及示例插件基础原生控件，禁止裸 radio、可见 file、无替代焦点环的 outline: none/0、Tailwind 任意像素字号与缺少显式 type 的原生 button，并通过 ui-legacy.json 与 plugin-ratchet.json 只减不增棘轮管控存量遗留项。
 * @updated 2026-12-27T02:40:00-06:00
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import postcss from 'postcss';
import { z } from 'zod';

export type LegacyUiBucket =
  | 'rawCheckbox'
  | 'rawRadio'
  | 'rawFile'
  | 'focusOutlineNone'
  | 'pluginRawSelect'
  | 'arbitraryFontSize'
  | 'buttonMissingType';

export interface Violation {
  rule:
    | 'color'
    | 'legacy-control'
    | 'icon-label'
    | 'motion-import'
    | 'scrollbar'
    | 'focus-outline'
    | 'raw-control'
    | 'raw-font-size'
    | 'legacy-token'
    | 'button-type';
  detail: string;
  line: number;
  legacyBucket?: LegacyUiBucket;
}

const uiLegacySchema = z.object({
  rawCheckbox: z.record(z.string(), z.number().int().positive()),
  rawRadio: z.record(z.string(), z.number().int().positive()),
  rawFile: z.record(z.string(), z.number().int().positive()),
  focusOutlineNone: z.record(z.string(), z.number().int().positive()),
  pluginRawSelect: z.record(z.string(), z.number().int().positive()),
  arbitraryFontSize: z.record(z.string(), z.number().int().positive()),
  buttonMissingType: z.record(z.string(), z.number().int().positive()),
});

export type UiLegacyBudget = z.infer<typeof uiLegacySchema>;

const pluginRatchetSchema = z.object({
  largeFiles: z.record(z.string(), z.number().int().positive()),
  hardcodedHexColors: z.record(z.string(), z.number().int().positive()),
});

export type PluginRatchetBudget = z.infer<typeof pluginRatchetSchema>;

export const PLUGIN_LARGE_FILE_LIMIT = 600;
export const PLUGIN_RATCHET_TIGHTEN_DELTA = 10;

const LEGACY_BUCKETS: readonly LegacyUiBucket[] = [
  'rawCheckbox',
  'rawRadio',
  'rawFile',
  'focusOutlineNone',
  'pluginRawSelect',
  'arbitraryFontSize',
  'buttonMissingType',
];

const paletteClass =
  /(?:^|:)(?:bg|text|border(?:-[trblxyse])?|ring|outline|fill|stroke|from|via|to|accent|divide|decoration|caret)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:[/!]|$)/;
const hexColor = /#[\da-f]{3,8}\b/i;
const colorFunction = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.+-]/i;
const allowedNativeInputTypes = new Set(['hidden', 'range', 'color']);
const legacyTokenPattern =
  /var\((--(?:bg|surface|surface-warm|fg|fg-2|muted|meta|border|border-soft|accent|accent-on|accent-hover|accent-active|success|warn|danger|elev-raised|sidebar-bg|aside-bg|selected|soft-accent|approval-bg|approval-border|user-bg|code-add|code-delete|shadow-color|scrim))(?=[,)])/g;
const oldControlClass = /^(?:btn(?:-(?:primary|secondary|ghost|danger))?|icon-button)$/;
const hiddenFileClassToken = /^(?:hidden|sr-only|[a-z0-9-]+-sr-only)$/;

const literal = (value: t.Node | null | undefined) =>
  t.isStringLiteral(value) ? value.value : undefined;

function hasHiddenFileToken(str: string): boolean {
  return str.split(/\s+/).some((token) => hiddenFileClassToken.test(token));
}

const classJoinHelpers = new Set(['cn', 'clsx', 'classNames']);

function templateQuasiHasStandaloneHiddenToken(
  raw: string,
  hasPrecedingExpr: boolean,
  hasFollowingExpr: boolean,
): boolean {
  const tokens = raw.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  const start = hasPrecedingExpr && !/^\s/.test(raw) ? 1 : 0;
  const end = hasFollowingExpr && !/\s$/.test(raw) ? tokens.length - 1 : tokens.length;
  for (let i = start; i < end; i += 1) {
    if (hiddenFileClassToken.test(tokens[i] ?? '')) return true;
  }
  return false;
}

function expressionUnconditionallyHidesFile(expr: t.Node): boolean {
  if (t.isStringLiteral(expr)) return hasHiddenFileToken(expr.value);
  if (t.isTemplateLiteral(expr)) {
    return expr.quasis.some((quasi, index) =>
      templateQuasiHasStandaloneHiddenToken(
        quasi.value.raw,
        index > 0,
        index < expr.quasis.length - 1,
      ),
    );
  }
  if (t.isConditionalExpression(expr)) {
    return (
      expressionUnconditionallyHidesFile(expr.consequent) &&
      expressionUnconditionallyHidesFile(expr.alternate)
    );
  }
  if (t.isParenthesizedExpression(expr)) {
    return expressionUnconditionallyHidesFile(expr.expression);
  }
  if (
    t.isCallExpression(expr) &&
    t.isIdentifier(expr.callee) &&
    classJoinHelpers.has(expr.callee.name)
  ) {
    // e.g. cn('sr-only', extraClass) -> unconditionally hidden if any direct argument unconditionally hides
    return expr.arguments.some((arg) => expressionUnconditionallyHidesFile(arg));
  }
  return false;
}

function isHiddenFileInput(attributes: ReadonlyMap<string, t.JSXAttribute['value']>): boolean {
  if (attributes.has('hidden')) {
    const hiddenVal = attributes.get('hidden');
    if (hiddenVal === null || hiddenVal === undefined) return true;
    if (
      t.isJSXExpressionContainer(hiddenVal) &&
      t.isBooleanLiteral(hiddenVal.expression, { value: false })
    ) {
      return false;
    }
    return true;
  }

  const classAttr = attributes.get('className');
  if (classAttr) {
    if (t.isStringLiteral(classAttr) && hasHiddenFileToken(classAttr.value)) return true;
    if (
      t.isJSXExpressionContainer(classAttr) &&
      expressionUnconditionallyHidesFile(classAttr.expression)
    ) {
      return true;
    }
  }

  const styleAttr = attributes.get('style');
  if (
    styleAttr &&
    t.isJSXExpressionContainer(styleAttr) &&
    t.isObjectExpression(styleAttr.expression)
  ) {
    for (const prop of styleAttr.expression.properties) {
      if (!t.isObjectProperty(prop)) continue;
      const isDisplay =
        (!prop.computed && t.isIdentifier(prop.key, { name: 'display' })) ||
        t.isStringLiteral(prop.key, { value: 'display' });
      if (isDisplay && t.isStringLiteral(prop.value) && prop.value.value.trim() === 'none') {
        return true;
      }
    }
  }

  return false;
}

const arbitraryFontSizeClass = /\btext-\[\d+(?:\.\d+)?px\]/;

function checkClasses(value: string, line: number, violations: Violation[]) {
  for (const token of value.split(/\s+/)) {
    if (oldControlClass.test(token))
      violations.push({ rule: 'legacy-control', detail: token, line });
    if (
      paletteClass.test(token) ||
      (/(?:bg|text|border|fill|stroke|ring)-\[/.test(token) &&
        (hexColor.test(token) || colorFunction.test(token)))
    ) {
      violations.push({ rule: 'color', detail: token, line });
    }
    if (arbitraryFontSizeClass.test(token)) {
      violations.push({
        rule: 'raw-font-size',
        detail: token,
        line,
        legacyBucket: 'arbitraryFontSize',
      });
    }
  }
}

export function checkTsx(source: string, file = ''): Violation[] {
  const tree = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const buttons = new Set<string>();
  const violations: Violation[] = [];
  for (const node of tree.program.body) {
    if (!t.isImportDeclaration(node) || node.importKind === 'type') continue;
    const path = node.source.value;
    for (const spec of node.specifiers) {
      if (!t.isImportSpecifier(spec) || spec.importKind === 'type') continue;
      const imported = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
      if (path.endsWith('/ui/button') || path === './button') {
        if (imported === 'Button') buttons.add(spec.local.name);
      }
      if ((path === 'motion/react' || path === 'framer-motion') && imported === 'motion') {
        violations.push({
          rule: 'motion-import',
          detail: `${path}:motion`,
          line: node.loc?.start.line ?? 1,
        });
      }
    }
  }
  t.traverseFast(tree, (node) => {
    if (!t.isJSXOpeningElement(node)) return;
    const line = node.loc?.start.line ?? 1;
    const attributes = new Map(
      node.attributes
        .filter((attribute) => t.isJSXAttribute(attribute))
        .flatMap((attribute) =>
          t.isJSXIdentifier(attribute.name)
            ? [[attribute.name.name, attribute.value] as const]
            : [],
        ),
    );
    const className = attributes.get('className');
    if (t.isStringLiteral(className)) checkClasses(className.value, line, violations);
    if (t.isJSXExpressionContainer(className)) {
      t.traverseFast(className.expression, (part) => {
        if (t.isStringLiteral(part)) checkClasses(part.value, line, violations);
        if (t.isTemplateElement(part)) checkClasses(part.value.raw, line, violations);
      });
    }
    if (!file.startsWith('components/ui/') && t.isJSXIdentifier(node.name)) {
      const tag = node.name.name;
      if (tag === 'textarea' || tag === 'select') {
        violations.push({ rule: 'raw-control', detail: `<${tag}>`, line });
      } else if (tag === 'input') {
        const inputType = literal(attributes.get('type'))?.toLowerCase();
        if (inputType === 'checkbox') {
          violations.push({
            rule: 'raw-control',
            detail: '<input type="checkbox">',
            line,
            legacyBucket: 'rawCheckbox',
          });
        } else if (inputType === 'radio') {
          violations.push({
            rule: 'raw-control',
            detail: '<input type="radio">',
            line,
            legacyBucket: 'rawRadio',
          });
        } else if (inputType === 'file') {
          if (!isHiddenFileInput(attributes)) {
            violations.push({
              rule: 'raw-control',
              detail: '<input type="file"> (visible; use hidden/sr-only)',
              line,
              legacyBucket: 'rawFile',
            });
          }
        } else if (!inputType || !allowedNativeInputTypes.has(inputType)) {
          violations.push({
            rule: 'raw-control',
            detail: `<input type="${inputType ?? 'text'}">`,
            line,
          });
        }
      }
    }
    if (t.isJSXIdentifier(node.name) && node.name.name === 'button') {
      const hasType = attributes.has('type');
      const hasSpread = node.attributes.some((attribute) => t.isJSXSpreadAttribute(attribute));
      if (!hasType && !hasSpread) {
        violations.push({
          rule: 'button-type',
          detail: '<button> missing explicit type attribute ("button", "submit", or "reset")',
          line,
          legacyBucket: 'buttonMissingType',
        });
      }
    }
    const size = literal(attributes.get('size'));
    if (
      t.isJSXIdentifier(node.name) &&
      buttons.has(node.name.name) &&
      size?.startsWith('icon') &&
      !attributes.has('aria-label') &&
      !attributes.has('aria-labelledby') &&
      !node.attributes.some((attribute) => t.isJSXSpreadAttribute(attribute))
    ) {
      violations.push({ rule: 'icon-label', detail: `${node.name.name}:${size}`, line });
    }
  });
  return violations;
}

/** Basic native control guard for examples/plugins/src TSX files. */
export function checkPluginControls(source: string): Violation[] {
  const tree = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  const violations: Violation[] = [];
  t.traverseFast(tree, (node) => {
    if (!t.isJSXOpeningElement(node) || !t.isJSXIdentifier(node.name)) return;
    const line = node.loc?.start.line ?? 1;
    const tag = node.name.name;
    const attributes = new Map(
      node.attributes
        .filter((attribute) => t.isJSXAttribute(attribute))
        .flatMap((attribute) =>
          t.isJSXIdentifier(attribute.name)
            ? [[attribute.name.name, attribute.value] as const]
            : [],
        ),
    );
    if (tag === 'select') {
      violations.push({
        rule: 'raw-control',
        detail: '<select>',
        line,
        legacyBucket: 'pluginRawSelect',
      });
    } else if (tag === 'input') {
      const inputType = literal(attributes.get('type'))?.toLowerCase();
      if (inputType === 'radio') {
        violations.push({ rule: 'raw-control', detail: '<input type="radio">', line });
      } else if (inputType === 'file' && !isHiddenFileInput(attributes)) {
        violations.push({
          rule: 'raw-control',
          detail: '<input type="file"> (visible; use hidden/sr-only)',
          line,
        });
      }
    }
  });
  return violations;
}

function isOutlineNoneValue(value: string): boolean {
  return /^(?:none|0(?:px)?)$/i.test(value.trim());
}

function ruleHasReplacementFocusDecl(rule: postcss.Rule, allowOutline: boolean): boolean {
  let found = false;
  rule.walkDecls((decl) => {
    if (decl.parent !== rule) return;
    const val = decl.value.trim().toLowerCase();
    if (decl.prop === 'box-shadow' && val !== 'none' && val !== '0') {
      found = true;
    } else if (decl.prop === 'border-color' && val !== 'transparent') {
      found = true;
    } else if (
      decl.prop === 'border' &&
      val !== 'none' &&
      val !== '0' &&
      !val.startsWith('0 ') &&
      !val.startsWith('none ')
    ) {
      found = true;
    } else if (allowOutline && decl.prop === 'outline' && !isOutlineNoneValue(val)) {
      found = true;
    }
  });
  return found;
}

function normalizeSelectorBase(selector: string): string {
  return selector
    .trim()
    .replace(/:(?:focus-visible|focus-within|focus|hover|active)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CONDITIONAL_AT_RULES = new Set(['media', 'supports', 'container', 'scope']);

function isPostCssAtRule(node: postcss.Node): node is postcss.AtRule {
  return node.type === 'atrule';
}

function getConditionalAtRuleChain(node: postcss.Node): string {
  const chain: string[] = [];
  let current = node.parent;
  while (current) {
    if (isPostCssAtRule(current) && CONDITIONAL_AT_RULES.has(current.name.toLowerCase())) {
      chain.push(`@${current.name.toLowerCase()} ${current.params.replace(/\s+/g, ' ').trim()}`);
    }
    current = current.parent;
  }
  return chain.reverse().join(' > ');
}

function hasReplacementFocusRing(rule: postcss.Rule, root: postcss.Root): boolean {
  if (
    /:focus(?:-visible|-within)?\b/.test(rule.selector) &&
    ruleHasReplacementFocusDecl(rule, false)
  ) {
    return true;
  }

  const baseSelectors = rule.selector
    .split(',')
    .map((part) => normalizeSelectorBase(part))
    .filter((part) => part.length > 0);
  if (baseSelectors.length === 0) return false;

  const candidateBases = new Set<string>(baseSelectors);
  for (const base of baseSelectors) {
    const parentInputMatch = /^(.*)\s+input$/.exec(base);
    if (parentInputMatch?.[1]) {
      candidateBases.add(parentInputMatch[1].trim());
    }
  }

  const ruleScope = getConditionalAtRuleChain(rule);
  let matchedSibling = false;
  root.walkRules((other) => {
    if (matchedSibling || other === rule) return;
    const otherScope = getConditionalAtRuleChain(other);
    if (otherScope !== '' && otherScope !== ruleScope) return;
    const parts = other.selector.split(',').map((part) => part.trim());
    const targetsFocus = parts.some((part) => {
      if (!/:focus-(?:visible|within)\b/.test(part)) return false;
      const otherBase = normalizeSelectorBase(part);
      return candidateBases.has(otherBase);
    });
    if (targetsFocus && ruleHasReplacementFocusDecl(other, true)) {
      matchedSibling = true;
    }
  });
  return matchedSibling;
}

export const TOKEN_AND_SCROLLBAR_FILES = new Set([
  'styles.css',
  'styles/tokens.css',
  'styles/theme.css',
  'styles/themes.css',
  'styles/base.css',
  'styles/scrollbars.css',
  'styles/reset.css',
]);

export function checkCss(source: string, file: string): Violation[] {
  const violations: Violation[] = [];
  const normalizedFile = file.replaceAll('\\', '/');
  const isTokenAndScrollbarFile = TOKEN_AND_SCROLLBAR_FILES.has(normalizedFile);
  const root = postcss.parse(source, { from: file });
  if (!isTokenAndScrollbarFile) {
    root.walkRules((rule) => {
      if (/::-webkit-scrollbar/.test(rule.selector)) {
        violations.push({
          rule: 'scrollbar',
          detail: rule.selector.trim(),
          line: rule.source?.start?.line ?? 1,
        });
      }
    });
  }
  root.walkDecls((declaration) => {
    if (
      !isTokenAndScrollbarFile &&
      (declaration.prop === 'scrollbar-color' ||
        (declaration.prop === 'scrollbar-width' && declaration.value.trim() !== 'none'))
    ) {
      violations.push({
        rule: 'scrollbar',
        detail: `${declaration.prop}:${declaration.value.trim()}`,
        line: declaration.source?.start?.line ?? 1,
      });
    }
    if (
      isTokenAndScrollbarFile &&
      declaration.prop.startsWith('--ui-') &&
      declaration.parent?.type === 'rule' &&
      declaration.parent.selector === ':root'
    )
      return;
    if (!isTokenAndScrollbarFile && declaration.prop === 'outline') {
      if (/\b2px\s+solid\b/i.test(declaration.value)) {
        violations.push({
          rule: 'focus-outline',
          detail: `${declaration.prop}:${declaration.value.trim()}`,
          line: declaration.source?.start?.line ?? 1,
        });
      } else if (
        isOutlineNoneValue(declaration.value) &&
        declaration.parent?.type === 'rule' &&
        !hasReplacementFocusRing(declaration.parent, root)
      ) {
        violations.push({
          rule: 'focus-outline',
          detail: `${declaration.prop}:${declaration.value.trim()} (missing replacement focus ring)`,
          line: declaration.source?.start?.line ?? 1,
          legacyBucket: 'focusOutlineNone',
        });
      }
    }
    if (!isTokenAndScrollbarFile && declaration.prop === 'font-size') {
      const pxMatch = /^([\d.]+)px$/i.exec(declaration.value.trim());
      if (pxMatch && Number(pxMatch[1]) < 20) {
        violations.push({
          rule: 'raw-font-size',
          detail: `${declaration.prop}:${declaration.value.trim()}`,
          line: declaration.source?.start?.line ?? 1,
        });
      }
    }
    if (!isTokenAndScrollbarFile) {
      for (const match of declaration.value.matchAll(legacyTokenPattern)) {
        violations.push({
          rule: 'legacy-token',
          detail: `${declaration.prop}:var(${match[1]})`,
          line: declaration.source?.start?.line ?? 1,
        });
      }
    }
    if (declaration.prop === 'content') return;
    const value = declaration.value.replace(/url\([^)]*\)/gi, '');
    if (hexColor.test(value) || colorFunction.test(value)) {
      violations.push({
        rule: 'color',
        detail: `${declaration.prop}:${value.trim()}`,
        line: declaration.source?.start?.line ?? 1,
      });
    }
  });
  return violations;
}

export function createEmptyLegacyBudget(): UiLegacyBudget {
  return {
    rawCheckbox: {},
    rawRadio: {},
    rawFile: {},
    focusOutlineNone: {},
    pluginRawSelect: {},
    arbitraryFontSize: {},
    buttonMissingType: {},
  };
}

export function checkUiLegacyBudget(actual: UiLegacyBudget, budget: UiLegacyBudget): string[] {
  const errors: string[] = [];
  for (const bucket of LEGACY_BUCKETS) {
    const actualMap = actual[bucket];
    const budgetMap = budget[bucket];
    for (const [file, count] of Object.entries(actualMap)) {
      const allowed = budgetMap[file] ?? 0;
      if (count > allowed) {
        errors.push(
          `${file}: ${bucket} grew from ${allowed} to ${count}; use shared UI primitives or a replacement focus ring instead of adding legacy debt.`,
        );
      }
    }
    for (const [file, allowed] of Object.entries(budgetMap)) {
      const count = actualMap[file] ?? 0;
      if (count < allowed) {
        errors.push(
          `${file}: ${bucket} shrank from ${allowed} to ${count}; tighten scripts/checks/ui-legacy.json (run with --inventory).`,
        );
      }
    }
  }
  return errors;
}

function sortBudget(budget: UiLegacyBudget): UiLegacyBudget {
  const sorted = createEmptyLegacyBudget();
  for (const bucket of LEGACY_BUCKETS) {
    for (const key of Object.keys(budget[bucket]).sort()) {
      const val = budget[bucket][key];
      if (val !== undefined && val > 0) sorted[bucket][key] = val;
    }
  }
  return sorted;
}

export function countLines(source: string): number {
  if (source.length === 0) return 0;
  return source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
}

const hexColorLiteral = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/gi;

export function countHexColors(source: string): number {
  const withoutUrls = source.replace(/url\([^)]*\)/gi, '');
  return withoutUrls.match(hexColorLiteral)?.length ?? 0;
}

export function checkPluginRatchet(
  actual: PluginRatchetBudget,
  budget: PluginRatchetBudget,
): string[] {
  const errors: string[] = [];
  for (const [file, lines] of Object.entries(actual.largeFiles)) {
    const cap = budget.largeFiles[file];
    if (cap === undefined) {
      errors.push(
        `${file}: has ${lines} lines (limit ${PLUGIN_LARGE_FILE_LIMIT}); split new oversized plugin file instead of adding to scripts/checks/plugin-ratchet.json.`,
      );
    } else if (lines > cap) {
      errors.push(
        `${file}: grew from ${cap} to ${lines} lines; keep plugin files within their ratchet cap in scripts/checks/plugin-ratchet.json.`,
      );
    } else if (cap - lines >= PLUGIN_RATCHET_TIGHTEN_DELTA) {
      errors.push(
        `${file}: shrank from ${cap} to ${lines} lines; tighten scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
      );
    }
  }
  for (const [file, cap] of Object.entries(budget.largeFiles)) {
    if (!(file in actual.largeFiles)) {
      errors.push(
        `${file}: dropped to <= ${PLUGIN_LARGE_FILE_LIMIT} lines (was capped at ${cap}); remove it from scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
      );
    }
  }
  for (const [plugin, count] of Object.entries(actual.hardcodedHexColors)) {
    const allowed = budget.hardcodedHexColors[plugin] ?? 0;
    if (count > allowed) {
      errors.push(
        `examples/plugins/${plugin}: hardcodedHexColors grew from ${allowed} to ${count}; use semantic CSS variables instead of adding raw hex colors.`,
      );
    }
  }
  for (const [plugin, allowed] of Object.entries(budget.hardcodedHexColors)) {
    const count = actual.hardcodedHexColors[plugin] ?? 0;
    if (count < allowed) {
      errors.push(
        `examples/plugins/${plugin}: hardcodedHexColors shrank from ${allowed} to ${count}; tighten scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
      );
    }
  }
  return errors;
}

function sortPluginRatchet(ratchet: PluginRatchetBudget): PluginRatchetBudget {
  const largeFiles: Record<string, number> = {};
  for (const key of Object.keys(ratchet.largeFiles).sort()) {
    const val = ratchet.largeFiles[key];
    if (val !== undefined && val > PLUGIN_LARGE_FILE_LIMIT) largeFiles[key] = val;
  }
  const hardcodedHexColors: Record<string, number> = {};
  for (const key of Object.keys(ratchet.hardcodedHexColors).sort()) {
    const val = ratchet.hardcodedHexColors[key];
    if (val !== undefined && val > 0) hardcodedHexColors[key] = val;
  }
  return { largeFiles, hardcodedHexColors };
}

async function scanRepository(): Promise<{
  hardErrors: string[];
  legacyCounts: UiLegacyBudget;
  pluginRatchet: PluginRatchetBudget;
}> {
  const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
  const frontendRoot = join(repoRoot, 'frontend/src');
  const hardErrors: string[] = [];
  const legacyCounts = createEmptyLegacyBudget();
  const pluginRatchet: PluginRatchetBudget = { largeFiles: {}, hardcodedHexColors: {} };

  for (const entry of await readdir(frontendRoot, { recursive: true, withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !/\.(tsx?|css)$/.test(entry.name) ||
      /\.(?:test|stories)\.tsx?$/.test(entry.name)
    )
      continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(frontendRoot, path).replaceAll('\\', '/');
    const source = await readFile(path, 'utf8');
    const violations = file.endsWith('.css') ? checkCss(source, file) : checkTsx(source, file);
    for (const violation of violations) {
      if (violation.legacyBucket) {
        const bucketMap = legacyCounts[violation.legacyBucket];
        bucketMap[file] = (bucketMap[file] ?? 0) + 1;
      } else {
        hardErrors.push(`${file}:${violation.line} ${violation.rule}: ${violation.detail}`);
      }
    }
  }

  const pluginsRoot = join(repoRoot, 'examples/plugins');
  for (const pluginEntry of await readdir(pluginsRoot, { withFileTypes: true })) {
    if (!pluginEntry.isDirectory()) continue;
    const pluginName = pluginEntry.name;
    const srcDir = join(pluginsRoot, pluginName, 'src');
    let entries;
    try {
      entries = await readdir(srcDir, { recursive: true, withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (
        !entry.isFile() ||
        !/\.(?:tsx?|css)$/.test(entry.name) ||
        /\.test\.(?:tsx?|css)$/.test(entry.name)
      )
        continue;
      const path = join(entry.parentPath, entry.name);
      const file = relative(repoRoot, path).replaceAll('\\', '/');
      const source = await readFile(path, 'utf8');
      const lines = countLines(source);
      if (lines > PLUGIN_LARGE_FILE_LIMIT) {
        pluginRatchet.largeFiles[file] = lines;
      }
      if (file.includes(`/src/client/`)) {
        const hexCount = countHexColors(source);
        if (hexCount > 0) {
          pluginRatchet.hardcodedHexColors[pluginName] =
            (pluginRatchet.hardcodedHexColors[pluginName] ?? 0) + hexCount;
        }
      }
      if (entry.name.endsWith('.tsx') && !/\.(?:spec|stories)\.tsx$/.test(entry.name)) {
        for (const violation of checkPluginControls(source)) {
          if (violation.legacyBucket) {
            const bucketMap = legacyCounts[violation.legacyBucket];
            bucketMap[file] = (bucketMap[file] ?? 0) + 1;
          } else {
            hardErrors.push(`${file}:${violation.line} ${violation.rule}: ${violation.detail}`);
          }
        }
      }
    }
  }

  return {
    hardErrors,
    legacyCounts: sortBudget(legacyCounts),
    pluginRatchet: sortPluginRatchet(pluginRatchet),
  };
}

function runSelfTest(): void {
  const sample = `import { Button as IconButton } from 'components/ui/button'; import { motion } from 'motion/react';
    const good = <IconButton size="icon" aria-label={t('close')} className="bg-primary" />;
    const bad = <IconButton size="icon" className={cn('btn text-amber-700', flag && 'bg-[#f22]')} />;`;
  assert.deepEqual(
    checkTsx(sample)
      .map(({ rule }) => rule)
      .sort(),
    ['color', 'color', 'icon-label', 'legacy-control', 'motion-import'],
  );
  assert.equal(
    checkCss(':root { --ui-card: #fff; } a { fill: url(#local); }', 'styles.css').length,
    0,
  );
  assert.equal(checkCss('.alert { background: rgb(12 20 30 / .4); }', 'feature.css').length, 1);
  assert.equal(
    checkCss('.item:focus-visible { outline: 2px solid var(--ui-ring); }', 'feature.css')[0]?.rule,
    'focus-outline',
  );
  // Raw controls: text, textarea, checkbox (ratcheted), radio (ratcheted), visible file (ratcheted)
  const rawControlRes = checkTsx(
    `const a = <input type="text" />; const b = <textarea />; const c = <input type="checkbox" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    rawControlRes.map(({ rule, legacyBucket }) => [rule, legacyBucket]),
    [
      ['raw-control', undefined],
      ['raw-control', undefined],
      ['raw-control', 'rawCheckbox'],
    ],
  );
  assert.equal(checkTsx(`const a = <input />;`, 'components/ui/input.tsx').length, 0);
  assert.equal(checkCss('.meta { font-size: 11.5px; }', 'feature.css')[0]?.rule, 'raw-font-size');
  assert.equal(checkCss('.meta { color: var(--muted); }', 'feature.css')[0]?.rule, 'legacy-token');

  // Radio input banned
  const radioRes = checkTsx(`const r = <input type="radio" name="a" />;`, 'features/demo.tsx');
  assert.equal(radioRes[0]?.rule, 'raw-control');
  assert.equal(radioRes[0]?.legacyBucket, 'rawRadio');

  // File input: visible banned, hidden / sr-only / *-sr-only / display:none allowed
  const visibleFileRes = checkTsx(`const f = <input type="file" />;`, 'features/demo.tsx');
  assert.equal(visibleFileRes[0]?.rule, 'raw-control');
  assert.equal(visibleFileRes[0]?.legacyBucket, 'rawFile');
  assert.equal(
    checkTsx(
      `const a = <input type="file" hidden />;
       const b = <input type="file" className="sr-only" />;
       const c = <input type="file" className="as-sr-only" />;
       const d = <input type="file" style={{ display: 'none' }} />;`,
      'features/demo.tsx',
    ).length,
    0,
  );

  // outline: none / 0 without vs with replacement focus ring
  const bareOutlineNone = checkCss('.btn:focus { outline: none; }', 'feature.css');
  assert.equal(bareOutlineNone[0]?.rule, 'focus-outline');
  assert.equal(bareOutlineNone[0]?.legacyBucket, 'focusOutlineNone');
  const bareOutlineZero = checkCss('.btn:focus { outline: 0; }', 'feature.css');
  assert.equal(bareOutlineZero[0]?.rule, 'focus-outline');
  assert.equal(
    checkCss(
      '.btn:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );
  assert.equal(
    checkCss(
      '.btn { outline: none; } .btn:focus-visible { border-color: var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );
  assert.equal(
    checkCss(
      '.search input { outline: none; } .search:focus-within { border-color: var(--ui-ring); }',
      'feature.css',
    ).length,
    0,
  );

  // Plugin basic control checks
  const pluginViolations = checkPluginControls(
    `const a = <select><option>1</option></select>;
     const b = <input type="radio" name="x" />;
     const c = <input type="file" />;
     const d = <input type="file" style={{ display: 'none' }} />;`,
  );
  assert.deepEqual(
    pluginViolations.map(({ detail, legacyBucket }) => [detail, legacyBucket]),
    [
      ['<select>', 'pluginRawSelect'],
      ['<input type="radio">', undefined],
      ['<input type="file"> (visible; use hidden/sr-only)', undefined],
    ],
  );

  // Only-shrink ratchet checks
  const base = createEmptyLegacyBudget();
  base.rawCheckbox['a.tsx'] = 2;
  const grown = createEmptyLegacyBudget();
  grown.rawCheckbox['a.tsx'] = 3;
  assert.ok(
    checkUiLegacyBudget(grown, base).some((e) => e.includes('rawCheckbox grew from 2 to 3')),
  );
  const shrunk = createEmptyLegacyBudget();
  shrunk.rawCheckbox['a.tsx'] = 1;
  assert.ok(
    checkUiLegacyBudget(shrunk, base).some((e) => e.includes('rawCheckbox shrank from 2 to 1')),
  );
  const exact = createEmptyLegacyBudget();
  exact.rawCheckbox['a.tsx'] = 2;
  assert.deepEqual(checkUiLegacyBudget(exact, base), []);

  // Resting border/box-shadow must NOT suppress outline: none
  assert.equal(
    checkCss('.btn { outline: none; border: 1px solid var(--ui-border); }', 'feature.css')[0]?.rule,
    'focus-outline',
    'resting border must not suppress outline: none',
  );
  // Media-scoped :focus-visible must NOT clear top-level outline: none
  assert.equal(
    checkCss(
      '.btn { outline: none; } @media (max-width: 600px) { .btn:focus-visible { border-color: var(--ui-ring); } }',
      'feature.css',
    )[0]?.rule,
    'focus-outline',
    'media-scoped focus-visible must not clear top-level outline: none',
  );
  // Conditional sr-only on file input must be rejected
  assert.equal(
    checkTsx(
      `const f = <input type="file" className={open ? 'sr-only' : 'block'} />;`,
      'features/demo.tsx',
    )[0]?.rule,
    'raw-control',
    'conditional sr-only must not exempt file input',
  );
  // Arbitrary function calls and concatenated template tokens must NOT exempt file inputs
  assert.equal(
    checkTsx(
      `const f = <input type="file" className={maybeHide('sr-only')} />;`,
      'features/demo.tsx',
    )[0]?.rule,
    'raw-control',
    'arbitrary CallExpression must not exempt file input',
  );
  assert.equal(
    checkTsx(
      'const f = <input type="file" className={`sr-only${cond ? "" : "-not"}`} />;',
      'features/demo.tsx',
    )[0]?.rule,
    'raw-control',
    'concatenated template literal token must not exempt file input',
  );
  assert.deepEqual(
    checkTsx(
      `const f = <input type="file" className={cn('sr-only', extra)} />;`,
      'features/demo.tsx',
    ),
    [],
    'cn("sr-only", extra) should exempt hidden file input',
  );
  assert.deepEqual(
    checkTsx(
      'const f = <input type="file" className={`sr-only ${extra}`} />;',
      'features/demo.tsx',
    ),
    [],
    'whitespace-delimited sr-only in template literal should exempt hidden file input',
  );

  // Arbitrary pixel font sizes (ratcheted)
  const arbFontRes = checkTsx(
    `const a = <span className="text-[11px] sm:text-[12.5px] text-xs" />;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    arbFontRes.map(({ rule, detail, legacyBucket }) => [rule, detail, legacyBucket]),
    [
      ['raw-font-size', 'text-[11px]', 'arbitraryFontSize'],
      ['raw-font-size', 'sm:text-[12.5px]', 'arbitraryFontSize'],
    ],
  );

  // Native <button> missing explicit type (ratcheted)
  const buttonTypeRes = checkTsx(
    `const a = <button onClick={fn}>Click</button>;
     const b = <button type="button" onClick={fn}>Ok</button>;
     const c = <button type="submit">Send</button>;
     const d = <button {...props}>Spread</button>;`,
    'features/demo.tsx',
  );
  assert.deepEqual(
    buttonTypeRes.map(({ rule, legacyBucket }) => [rule, legacyBucket]),
    [['button-type', 'buttonMissingType']],
  );
  // Plugin line-limit & hex-color ratchet checks
  assert.equal(countLines('a\nb\nc\n'), 3);
  assert.equal(countLines('a\nb\nc'), 3);
  assert.equal(countLines(''), 0);
  assert.equal(countHexColors('color: #fff; background: #1a2b3c; fill: url(#abc);'), 2);
  const pluginBase: PluginRatchetBudget = {
    largeFiles: { 'examples/plugins/demo/src/client/Big.tsx': 700 },
    hardcodedHexColors: { demo: 4 },
  };
  assert.deepEqual(checkPluginRatchet(pluginBase, pluginBase), []);
  assert.ok(
    checkPluginRatchet(
      {
        largeFiles: {
          'examples/plugins/demo/src/client/Big.tsx': 701,
          'examples/plugins/demo/src/client/New.tsx': 605,
        },
        hardcodedHexColors: { demo: 5 },
      },
      pluginBase,
    ).length === 3,
    'plugin ratchet must catch grown cap, new oversized file, and added hex color',
  );
  assert.ok(
    checkPluginRatchet(
      {
        largeFiles: { 'examples/plugins/demo/src/client/Big.tsx': 680 },
        hardcodedHexColors: { demo: 2 },
      },
      pluginBase,
    ).length === 2,
    'plugin ratchet must prompt tightening when file shrinks >= 10 lines or hex count drops',
  );
  assert.ok(
    checkPluginRatchet({ largeFiles: {}, hardcodedHexColors: { demo: 4 } }, pluginBase).some((e) =>
      e.includes('remove it from scripts/checks/plugin-ratchet.json'),
    ),
    'plugin ratchet must prompt removal when file drops <= 600 lines',
  );
  console.log('UI semantics self-test passed.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runSelfTest();
  } else {
    const { hardErrors, legacyCounts, pluginRatchet } = await scanRepository();
    if (process.argv.includes('--inventory')) {
      console.log(JSON.stringify(legacyCounts, null, 2));
    } else if (process.argv.includes('--plugin-inventory')) {
      console.log(JSON.stringify(pluginRatchet, null, 2));
    } else {
      const legacyUrl = new URL('./ui-legacy.json', import.meta.url);
      const budget = uiLegacySchema.parse(JSON.parse(await readFile(legacyUrl, 'utf8')));
      const pluginRatchetUrl = new URL('./plugin-ratchet.json', import.meta.url);
      const pluginBudget = pluginRatchetSchema.parse(
        JSON.parse(await readFile(pluginRatchetUrl, 'utf8')),
      );
      const errors = [
        ...hardErrors,
        ...checkUiLegacyBudget(legacyCounts, budget),
        ...checkPluginRatchet(pluginRatchet, pluginBudget),
      ];
      assert.equal(errors.length, 0, errors.join('\n'));
      console.log('UI semantics checked.');
    }
  }
}
