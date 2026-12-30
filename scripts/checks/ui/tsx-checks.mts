/**
 * @file 提供宿主与示例插件 TSX 的静态 UI 语义检查。
 * @implementation 使用 Babel 解析或复用共享只读 AST 节点，检测硬编码色板、旧控件类、Tailwind 任意像素字号、缺少显式 type 的原生 button、无标签图标按钮及裸原生表单控件；插件中 <select>/<input type="radio">/可见 <input type="file"> 直接报错，<input type="checkbox"> 与 <textarea> 归入独立插件棘轮桶。
 * @updated 2026-12-29T21:45:00-08:00
 */
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { colorFunction, hexColor, type Violation } from './types.mjs';

const paletteClass =
  /(?:^|:)(?:bg|text|border(?:-[trblxyse])?|ring|outline|fill|stroke|from|via|to|accent|divide|decoration|caret)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:[/!]|$)/;
const allowedNativeInputTypes = new Set(['hidden', 'range', 'color']);
const oldControlClass = /^(?:btn(?:-(?:primary|secondary|ghost|danger))?|icon-button)$/;
const hiddenFileClassToken = /^(?:hidden|sr-only|[a-z0-9-]+-sr-only)$/;
const classJoinHelpers = new Set(['cn', 'clsx', 'classNames']);
const arbitraryFontSizeClass = /\btext-\[\d+(?:\.\d+)?px\]/;
const hardcodedOverlayZIndexClass = /(?:^|:)z-(?:(40|50)|\[\s*(\d+)\s*\])$/;
const ALLOWED_TOOLTIP_ROLE_FILES = new Set([
  'components/ui/tooltip.tsx',
  'features/git/history/branch-hover-card.tsx',
  'features/git/history/commit-hover-card.tsx',
]);
const isNativeHtmlTag = (name: string): boolean => /^[a-z]/.test(name);

const literal = (value: t.Node | null | undefined) =>
  t.isStringLiteral(value) ? value.value : undefined;

function hasHiddenFileToken(str: string): boolean {
  return str.split(/\s+/).some((token) => hiddenFileClassToken.test(token));
}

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
      });
    }
    const zMatch = hardcodedOverlayZIndexClass.exec(token);
    if (zMatch) {
      const zVal = Number(zMatch[1] ?? zMatch[2]);
      if (zVal >= 40) {
        violations.push({
          rule: 'hardcoded-z-index',
          detail: `${token} (overlay z-index >= 40 must use z-(--z-*) from tokens.css)`,
          line,
        });
      }
    }
  }
}

export function checkTsxTree(tree: t.File, file = ''): Violation[] {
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
          });
        } else if (inputType === 'radio') {
          violations.push({
            rule: 'raw-control',
            detail: '<input type="radio">',
            line,
          });
        } else if (inputType === 'file') {
          if (!isHiddenFileInput(attributes)) {
            violations.push({
              rule: 'raw-control',
              detail: '<input type="file"> (visible; use hidden/sr-only)',
              line,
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
    const normalizedFile = file.replaceAll('\\', '/');
    if (
      literal(attributes.get('role')) === 'tooltip' &&
      !ALLOWED_TOOLTIP_ROLE_FILES.has(normalizedFile)
    ) {
      violations.push({
        rule: 'custom-tooltip',
        detail:
          'hand-rolled role="tooltip" is banned; use @components/ui/tooltip (AppTooltip / Tooltip)',
        line,
      });
    }
    if (
      !normalizedFile.startsWith('components/ui/') &&
      t.isJSXIdentifier(node.name) &&
      attributes.has('title') &&
      ((isNativeHtmlTag(node.name.name) && node.name.name !== 'iframe') ||
        buttons.has(node.name.name))
    ) {
      violations.push({
        rule: 'native-title',
        detail: `<${node.name.name} title=...>`,
        line,
        tooltipRatchetBucket: 'hostNativeTitle',
      });
    }
  });
  return violations;
}

export function checkTsx(source: string, file = ''): Violation[] {
  const tree = parse(source, {
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: ['typescript', 'jsx'],
  });
  return checkTsxTree(tree, file);
}

/** Native control guard for examples/plugins/src TSX files. */
export function checkPluginControlsTree(tree: t.File): Violation[] {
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
      });
    } else if (tag === 'textarea') {
      violations.push({
        rule: 'raw-control',
        detail: '<textarea>',
        line,
        pluginRatchetBucket: 'rawTextarea',
      });
    } else if (tag === 'input') {
      const inputType = literal(attributes.get('type'))?.toLowerCase();
      if (inputType === 'checkbox') {
        violations.push({
          rule: 'raw-control',
          detail: '<input type="checkbox">',
          line,
          pluginRatchetBucket: 'rawCheckbox',
        });
      } else if (inputType === 'radio') {
        violations.push({ rule: 'raw-control', detail: '<input type="radio">', line });
      } else if (inputType === 'file' && !isHiddenFileInput(attributes)) {
        violations.push({
          rule: 'raw-control',
          detail: '<input type="file"> (visible; use hidden/sr-only)',
          line,
        });
      }
    }
    if (literal(attributes.get('role')) === 'tooltip') {
      violations.push({
        rule: 'custom-tooltip',
        detail: 'hand-rolled role="tooltip" is banned; use shared Tooltip instead',
        line,
      });
    }
    if (attributes.has('title') && isNativeHtmlTag(tag) && tag !== 'iframe') {
      violations.push({
        rule: 'native-title',
        detail: `<${tag} title=...>`,
        line,
        tooltipRatchetBucket: 'pluginNativeTitle',
      });
    }
  });
  return violations;
}

export function checkPluginControls(source: string): Violation[] {
  const tree = parse(source, {
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: ['typescript', 'jsx'],
  });
  return checkPluginControlsTree(tree);
}
