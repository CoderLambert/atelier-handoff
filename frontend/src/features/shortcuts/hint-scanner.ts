/**
 * @file 提供智能实时 Hint 模式（f / Space f）的 DOM 语义扫描、权重排序与无前缀冲突分配器。
 * @implementation 按设计文档第 9 节实现严格互斥的单/双键池、主工作区/顶栏高权与侧栏/树低权分级、黑盒隔离与前缀过滤，绝不触发全局 getComputedStyle(cursor)。
 * @updated 2026-12-29T09:40:00-08:00
 */

export const SINGLE_KEY_PRIORITY = [
  'a',
  's',
  'd',
  'j',
  'k',
  'l',
  'e',
  'w',
  'r',
  'u',
  'i',
  'o',
  'c',
  'v',
  'n',
  'm',
  'q',
  'g',
  'h',
  'p',
] as const;

export const TREE_PREFIX_KEYS = ['t', 'z', 'x', 'b', 'y'] as const;

export const HOME_KEYS = SINGLE_KEY_PRIORITY;

export const HINT_TARGET_SELECTOR =
  'button, a[href], input, textarea, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="treeitem"], [role="combobox"], [tabindex]:not([tabindex="-1"]), [data-hint-target]';

export const HINT_EXCLUDE_CONTAINER_SELECTOR =
  '.activity-rail, .hint-layer, .hint-hud, .which-key-bar-anchor, .which-key-backdrop, .rail-keytip-layer';

export const HINT_BLACKBOX_SELECTOR = 'iframe, webview, .xterm, .monaco-editor';

const MIN_HINT_SIZE_PX = 14;
const HIGH_WEIGHT_THRESHOLD = 50;
const FLASH_DURATION_MS = 450;

export type HintZone = 'main' | 'topbar' | 'sidebar' | 'tree';

export interface HintRect {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export interface HintElementLike {
  readonly tagName: string;
  readonly isContentEditable?: boolean;
  focus(options?: FocusOptions): void;
  select?(): void;
  click(): void;
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
}

export interface HintCandidate {
  readonly id: string;
  readonly element: HintElementLike;
  readonly rect: HintRect;
  readonly zone: HintZone;
  readonly weight: number;
}

export interface HintResolvedTarget extends HintCandidate {
  readonly label: string;
}

export interface HintScoreInput {
  readonly tagName: string;
  readonly role: string | null;
  readonly zone: HintZone;
  readonly isPrimary: boolean;
  readonly explicitWeight: number | null;
}

export function scoreHintCandidate({
  tagName,
  role,
  zone,
  isPrimary,
  explicitWeight,
}: HintScoreInput): number {
  if (explicitWeight !== null && Number.isFinite(explicitWeight)) {
    return explicitWeight;
  }
  const upperTag = tagName.toUpperCase();
  const normalizedRole = role?.toLowerCase() ?? null;

  if (zone === 'tree' || normalizedRole === 'treeitem') return 10;
  if (zone === 'sidebar') return 25;

  if (zone === 'main') {
    if (upperTag === 'INPUT' || upperTag === 'TEXTAREA') return 140;
    if (isPrimary) return 130;
    if (normalizedRole === 'tab') return 120;
    if (normalizedRole === 'switch') return 110;
    return 80;
  }

  // topbar
  if (isPrimary) return 125;
  if (upperTag === 'INPUT' || upperTag === 'TEXTAREA') return 115;
  if (normalizedRole === 'tab' || normalizedRole === 'switch') return 105;
  return 75;
}

function buildTwoKeyPool(): string[] {
  const pool: string[] = [];
  for (const prefix of TREE_PREFIX_KEYS) {
    for (const second of HOME_KEYS) {
      pool.push(`${prefix}${second}`);
    }
  }
  return pool;
}

const TWO_KEY_POOL = buildTwoKeyPool();

export function assignHintLabels(candidates: readonly HintCandidate[]): HintResolvedTarget[] {
  const sorted = [...candidates].sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    if (Math.abs(a.rect.top - b.rect.top) > 6) return a.rect.top - b.rect.top;
    return a.rect.left - b.rect.left;
  });

  const resolved: HintResolvedTarget[] = [];
  let singleIndex = 0;
  let twoKeyIndex = 0;

  for (const candidate of sorted) {
    if (candidate.weight >= HIGH_WEIGHT_THRESHOLD && singleIndex < SINGLE_KEY_PRIORITY.length) {
      const label = SINGLE_KEY_PRIORITY[singleIndex];
      if (label) {
        singleIndex += 1;
        resolved.push({ ...candidate, label });
        continue;
      }
    }
    const twoKeyLabel = TWO_KEY_POOL[twoKeyIndex];
    if (!twoKeyLabel) break;
    twoKeyIndex += 1;
    resolved.push({ ...candidate, label: twoKeyLabel });
  }

  return resolved;
}

export interface HintPrefixFilterResult {
  readonly exact: HintResolvedTarget | null;
  readonly matches: HintResolvedTarget[];
}

export function filterHintsByPrefix(
  hints: readonly HintResolvedTarget[],
  prefix: string,
): HintPrefixFilterResult {
  const normalized = prefix.toLowerCase();
  if (normalized.length === 0) {
    return { exact: null, matches: [...hints] };
  }
  const matches = hints.filter((hint) => hint.label.startsWith(normalized));
  const exact = matches.length === 1 && matches[0]?.label === normalized ? matches[0] : null;
  return { exact, matches };
}

interface ClosestCapable {
  readonly tagName?: string;
  readonly closest?: (selector: string) => unknown;
}

export function isBlackboxFocusTarget(
  target: EventTarget | ClosestCapable | null | undefined,
): boolean {
  if (!target || typeof target !== 'object') return false;
  const node = target as ClosestCapable;
  if (typeof node.closest === 'function') {
    return Boolean(node.closest(HINT_BLACKBOX_SELECTOR));
  }
  const upperTag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
  return upperTag === 'IFRAME' || upperTag === 'WEBVIEW';
}

function detectElementZone(element: Element): HintZone {
  const explicitZone = element.closest('[data-hint-zone]')?.getAttribute('data-hint-zone');
  if (
    explicitZone === 'main' ||
    explicitZone === 'topbar' ||
    explicitZone === 'sidebar' ||
    explicitZone === 'tree'
  ) {
    return explicitZone;
  }
  if (element.getAttribute('role') === 'treeitem' || element.closest('[role="tree"]')) {
    return 'tree';
  }
  if (element.closest('aside, [data-sidebar]')) {
    return 'sidebar';
  }
  if (element.closest('header, nav:not(.activity-rail)')) {
    return 'topbar';
  }
  return 'main';
}

function parseExplicitWeight(element: Element): number | null {
  const raw = element.getAttribute('data-hint-weight');
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function isPrimaryButton(element: Element): boolean {
  if (element.getAttribute('data-variant') === 'primary') return true;
  if (element.getAttribute('type') === 'submit') return true;
  for (const name of Array.from(element.classList)) {
    if (name === 'primary' || name.endsWith('-primary') || name.includes('primary-')) {
      return true;
    }
  }
  return false;
}

export function intersectHintRects(a: HintRect, b: HintRect): HintRect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return null;
  return { top, left, width, height };
}

export function clipRectToBounds(
  rect: HintRect,
  boundsList: readonly HintRect[],
  minSizePx = MIN_HINT_SIZE_PX,
): HintRect | null {
  let current: HintRect = rect;
  for (const bounds of boundsList) {
    const clipped = intersectHintRects(current, bounds);
    if (!clipped) return null;
    current = clipped;
  }
  if (current.width < minSizePx || current.height < minSizePx) return null;
  return current;
}

const CLIPPING_OVERFLOW_VALUES = new Set(['auto', 'scroll', 'hidden', 'clip']);

const FIXED_CONTAIN_RE = /\b(paint|layout|strict|content)\b/;
const FIXED_WILL_CHANGE_RE = /\b(transform|filter|perspective|backdrop-filter)\b/;

export function isContainingBlockForFixed(style: {
  readonly transform?: string;
  readonly filter?: string;
  readonly backdropFilter?: string;
  readonly perspective?: string;
  readonly contain?: string;
  readonly willChange?: string;
}): boolean {
  if (style.transform && style.transform !== 'none') return true;
  if (style.filter && style.filter !== 'none') return true;
  if (style.backdropFilter && style.backdropFilter !== 'none') return true;
  if (style.perspective && style.perspective !== 'none') return true;
  if (style.contain && FIXED_CONTAIN_RE.test(style.contain)) return true;
  if (style.willChange && FIXED_WILL_CHANGE_RE.test(style.willChange)) return true;
  return false;
}

function isInDisabledFieldset(element: HTMLElement): boolean {
  const fieldset = element.closest('fieldset[disabled]');
  if (!fieldset) return false;
  const firstLegend = fieldset.querySelector(':scope > legend');
  if (firstLegend && firstLegend.contains(element)) return false;
  return true;
}

export interface AncestorClipNode {
  readonly rect: HintRect;
  readonly style: {
    readonly position?: string;
    readonly overflow?: string;
    readonly overflowX?: string;
    readonly overflowY?: string;
    readonly transform?: string;
    readonly filter?: string;
    readonly backdropFilter?: string;
    readonly perspective?: string;
    readonly contain?: string;
    readonly willChange?: string;
  };
}

export function clipRectWithAncestors(
  rawRect: HintRect,
  elementPosition: string,
  ancestors: readonly AncestorClipNode[],
  viewportBounds: HintRect,
  minSizePx = MIN_HINT_SIZE_PX,
): HintRect | null {
  const boundsList: HintRect[] = [viewportBounds];
  let skipUntilContainingBlock = elementPosition === 'fixed';
  for (const ancestor of ancestors) {
    const { style } = ancestor;
    if (skipUntilContainingBlock) {
      if (isContainingBlockForFixed(style)) {
        skipUntilContainingBlock = false;
      } else {
        continue;
      }
    }
    if (
      (style.overflow && CLIPPING_OVERFLOW_VALUES.has(style.overflow)) ||
      (style.overflowX && CLIPPING_OVERFLOW_VALUES.has(style.overflowX)) ||
      (style.overflowY && CLIPPING_OVERFLOW_VALUES.has(style.overflowY))
    ) {
      boundsList.push(ancestor.rect);
    }
    // A position: fixed ancestor escapes intermediate overflow ancestors up to its
    // containing block (usually viewport), so any collapsed parent (e.g. a 0px resizable
    // panel wrapping an expanded fullscreen tool) must not clip its descendants.
    if (style.position === 'fixed') {
      skipUntilContainingBlock = true;
    }
  }
  return clipRectToBounds(rawRect, boundsList, minSizePx);
}

function clipElementRectToAncestors(
  element: HTMLElement,
  rawRect: DOMRect,
  viewportBounds: HintRect,
): HintRect | null {
  const elStyle = window.getComputedStyle(element);
  const ancestors: AncestorClipNode[] = [];
  let parent = element.parentElement;
  while (parent && parent !== document.documentElement && parent !== document.body) {
    const style = window.getComputedStyle(parent);
    const clips =
      CLIPPING_OVERFLOW_VALUES.has(style.overflow) ||
      CLIPPING_OVERFLOW_VALUES.has(style.overflowX) ||
      CLIPPING_OVERFLOW_VALUES.has(style.overflowY);
    const pRect = clips ? parent.getBoundingClientRect() : null;
    ancestors.push({
      rect: pRect
        ? { top: pRect.top, left: pRect.left, width: pRect.width, height: pRect.height }
        : { top: 0, left: 0, width: 0, height: 0 },
      style,
    });
    parent = parent.parentElement;
  }
  return clipRectWithAncestors(
    {
      top: rawRect.top,
      left: rawRect.left,
      width: rawRect.width,
      height: rawRect.height,
    },
    elStyle.position,
    ancestors,
    viewportBounds,
  );
}

export function isHintTargetOccluded(
  element: Element,
  clippedRect: HintRect,
  elementFromPoint?: ((x: number, y: number) => Element | null) | undefined,
): boolean {
  const lookup =
    elementFromPoint ??
    (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
      ? (x: number, y: number) => document.elementFromPoint(x, y)
      : undefined);
  if (!lookup) return false;
  const centerX = clippedRect.left + clippedRect.width / 2;
  const centerY = clippedRect.top + clippedRect.height / 2;
  const hit = lookup(centerX, centerY);
  if (!hit) return true;
  if (hit === element) return false;
  if (typeof element.contains === 'function' && element.contains(hit)) return false;
  if (typeof hit.contains === 'function' && hit.contains(element)) return false;
  return true;
}

function isElementVisuallyHidden(element: HTMLElement): boolean {
  if (element.hidden || element.hasAttribute('disabled')) return true;
  if (element.getAttribute('aria-disabled') === 'true') return true;
  if (element.closest('[aria-hidden="true"], [inert]')) return true;
  if (isInDisabledFieldset(element)) return true;
  if (typeof window === 'undefined') return false;
  const style = window.getComputedStyle(element);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.opacity === '0' ||
    style.pointerEvents === 'none'
  ) {
    return true;
  }
  let ancestor = element.parentElement;
  while (ancestor && ancestor !== document.documentElement) {
    if (window.getComputedStyle(ancestor).opacity === '0') return true;
    ancestor = ancestor.parentElement;
  }
  return false;
}

export function scanHintTargets(root?: ParentNode): HintResolvedTarget[] {
  if (typeof document === 'undefined' || typeof window === 'undefined') return [];
  const scope = root ?? document;
  const viewportBounds: HintRect = {
    top: 0,
    left: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };
  const seenRects = new Set<string>();
  const candidates: HintCandidate[] = [];

  const nodes = scope.querySelectorAll<HTMLElement>(HINT_TARGET_SELECTOR);
  let index = 0;

  for (const el of Array.from(nodes)) {
    if (el.closest(HINT_EXCLUDE_CONTAINER_SELECTOR)) continue;
    if (el.closest(HINT_BLACKBOX_SELECTOR)) continue;
    if (isElementVisuallyHidden(el)) continue;

    const rawRect = el.getBoundingClientRect();
    const clippedRect = clipElementRectToAncestors(el, rawRect, viewportBounds);
    if (!clippedRect) continue;
    if (isHintTargetOccluded(el, clippedRect)) continue;

    const rectKey = `${Math.round(clippedRect.top / 4)}:${Math.round(clippedRect.left / 4)}:${Math.round(clippedRect.width / 8)}:${Math.round(clippedRect.height / 8)}`;
    if (seenRects.has(rectKey)) continue;
    seenRects.add(rectKey);

    const zone = detectElementZone(el);
    const weight = scoreHintCandidate({
      tagName: el.tagName,
      role: el.getAttribute('role'),
      zone,
      isPrimary: isPrimaryButton(el),
      explicitWeight: parseExplicitWeight(el),
    });

    candidates.push({
      id: `hint-${index}`,
      element: el,
      rect: clippedRect,
      zone,
      weight,
    });
    index += 1;
  }

  return assignHintLabels(candidates);
}

const flashTimers = new WeakMap<object, number>();

export function executeHintTarget(element: HintElementLike): void {
  const upperTag = element.tagName.toUpperCase();
  const isTextInput = upperTag === 'INPUT' || upperTag === 'TEXTAREA' || element.isContentEditable;

  if (isTextInput) {
    element.focus({ preventScroll: true });
    if ((upperTag === 'INPUT' || upperTag === 'TEXTAREA') && typeof element.select === 'function') {
      try {
        element.select();
      } catch {
        // Non-selectable input types (e.g. checkbox, color, range) throw in some browsers.
      }
    }
  } else {
    element.click();
  }

  if (typeof element.setAttribute === 'function' && typeof element.removeAttribute === 'function') {
    const existingTimer = flashTimers.get(element);
    if (existingTimer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(existingTimer);
    }
    element.setAttribute('data-hint-flash', 'true');
    if (typeof window !== 'undefined') {
      const timerId = window.setTimeout(() => {
        flashTimers.delete(element);
        element.removeAttribute?.('data-hint-flash');
      }, FLASH_DURATION_MS);
      flashTimers.set(element, timerId);
    }
  }
}
