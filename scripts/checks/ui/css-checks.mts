/**
 * @file 提供宿主 CSS 的主题色、滚动条、焦点环、旧令牌与字号静态检查。
 * @implementation 使用 PostCSS 解析规则与声明，校验替代焦点环（含同作用域 :focus-visible/:focus-within）、滚动条集中定义及语义 CSS 变量规范。
 * @updated 2027-01-01T17:59:00+08:00
 */
import postcss from 'postcss';
import { colorFunction, hexColor, TOKEN_AND_SCROLLBAR_FILES, type Violation } from './types.mjs';

const legacyTokenPattern =
  /var\((--(?:bg|surface|surface-warm|fg|fg-2|muted|meta|border|border-soft|accent|accent-on|accent-hover|accent-active|success|warn|danger|elev-raised|sidebar-bg|aside-bg|selected|soft-accent|approval-bg|approval-border|user-bg|code-add|code-delete|shadow-color|scrim))(?=[,)])/g;
const CONDITIONAL_AT_RULES = new Set(['media', 'supports', 'container', 'scope']);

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
    const parentInputMatch = /^(.*)\s+(?:input|textarea|\.composer-editor)$/.exec(base);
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
    if (!isTokenAndScrollbarFile && declaration.prop === 'z-index') {
      const numericMatch = /^(\d+)$/.exec(declaration.value.trim());
      if (numericMatch && Number(numericMatch[1]) >= 40) {
        violations.push({
          rule: 'hardcoded-z-index',
          detail: `${declaration.prop}:${declaration.value.trim()} (overlay z-index >= 40 must use var(--z-*) from tokens.css)`,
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
    if (declaration.prop === 'content') {
      if (/\battr\(\s*(?:aria-label|title|data-tooltip)\s*\)/i.test(declaration.value)) {
        violations.push({
          rule: 'custom-tooltip',
          detail: `${declaration.prop}:${declaration.value.trim()} (pseudo-element tooltip banned; use @components/ui/tooltip)`,
          line: declaration.source?.start?.line ?? 1,
        });
      }
      return;
    }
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
