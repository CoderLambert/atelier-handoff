/**
 * @file 提供工作台统一的键盘作用域栈与键位匹配引擎。
 * @implementation 支持按 priority 降序与注册顺序 LIFO 调度局部作用域，复用 IME 守卫并支持返回 false 穿透到下一作用域，零全局监听器泄漏。
 * @updated 2026-12-29T07:50:00-08:00
 */
import { isImeComposingKeyEvent, type LocalShortcutGuardTarget } from './shortcut-interaction';

export interface KeyScopeEventLike {
  readonly key: string;
  readonly code?: string;
  readonly keyCode?: number;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly isComposing?: boolean;
  readonly repeat?: boolean;
  readonly defaultPrevented?: boolean;
  readonly target: EventTarget | LocalShortcutGuardTarget | null;
  preventDefault(): void;
  stopPropagation(): void;
}

export type KeyScopeHandler = (event: KeyScopeEventLike) => boolean | void;

export interface KeyScopeDefinition {
  readonly id: string;
  readonly priority: number;
  readonly when?: (event: KeyScopeEventLike) => boolean;
  readonly bindings: Readonly<Record<string, KeyScopeHandler>>;
}

export interface KeyScopeMatch {
  readonly scopeId: string;
  readonly binding: string;
}

interface RegisteredScope {
  readonly definition: KeyScopeDefinition;
  readonly order: number;
}

const registry = new Map<number, RegisteredScope>();
let nextOrder = 1;

function normalizeBindingBase(token: string): string {
  const lower = token.toLowerCase();
  if (lower === 'space' || lower === 'spacebar') return ' ';
  if (lower === 'esc') return 'escape';
  return lower;
}

export function matchKeyEvent(event: KeyScopeEventLike, binding: string): boolean {
  const trimmed = binding.trim();
  if (trimmed.length === 0) return false;

  const parts = trimmed.split('+');
  const rawKey = parts[parts.length - 1];
  if (!rawKey) return false;

  const modifierParts = parts.slice(0, -1).map((part) => part.trim().toLowerCase());
  const hasModifiers = modifierParts.length > 0;
  let needCtrl = false;
  let needMeta = false;
  let needAlt = false;
  let needShift = false;
  let needMod = false;

  for (const mod of modifierParts) {
    if (mod === 'ctrl' || mod === 'control') needCtrl = true;
    else if (mod === 'meta' || mod === 'cmd' || mod === 'command') needMeta = true;
    else if (mod === 'alt' || mod === 'option') needAlt = true;
    else if (mod === 'shift') needShift = true;
    else if (mod === 'mod') needMod = true;
    else return false;
  }

  const ctrl = Boolean(event.ctrlKey);
  const meta = Boolean(event.metaKey);
  const alt = Boolean(event.altKey);
  const shift = Boolean(event.shiftKey);

  if (hasModifiers) {
    if (needMod) {
      if (!(meta || ctrl)) return false;
    } else {
      if (ctrl !== needCtrl || meta !== needMeta) return false;
    }
    if (alt !== needAlt || shift !== needShift) return false;
  } else {
    if (ctrl || meta || alt) return false;
  }

  const base = normalizeBindingBase(rawKey);
  if (base === ' ') {
    return event.key === ' ' && !shift;
  }
  if (base === 'escape') {
    return event.key === 'Escape';
  }
  if (rawKey.length === 1 && !hasModifiers) {
    const isUppercaseLetter = rawKey !== rawKey.toLowerCase() && rawKey === rawKey.toUpperCase();
    const isLowercaseLetter = rawKey !== rawKey.toUpperCase() && rawKey === rawKey.toLowerCase();
    if (isUppercaseLetter) {
      return shift && event.key.toLowerCase() === base;
    }
    if (isLowercaseLetter) {
      return !shift && event.key.toLowerCase() === base;
    }
  }
  return event.key.toLowerCase() === base;
}

export function registerKeyScope(definition: KeyScopeDefinition): () => void {
  const order = nextOrder++;
  registry.set(order, { definition, order });
  return () => {
    registry.delete(order);
  };
}

export function updateKeyScope(orderToken: number, definition: KeyScopeDefinition): void {
  const existing = registry.get(orderToken);
  if (existing) {
    registry.set(orderToken, { definition, order: existing.order });
  }
}

export function registerKeyScopeWithHandle(definition: KeyScopeDefinition): {
  readonly token: number;
  readonly unregister: () => void;
} {
  const token = nextOrder++;
  registry.set(token, { definition, order: token });
  return {
    token,
    unregister: () => {
      registry.delete(token);
    },
  };
}

export function getActiveKeyScopes(event?: KeyScopeEventLike): KeyScopeDefinition[] {
  const entries = Array.from(registry.values()).sort((a, b) => {
    if (b.definition.priority !== a.definition.priority) {
      return b.definition.priority - a.definition.priority;
    }
    return b.order - a.order;
  });
  if (!event) return entries.map((entry) => entry.definition);
  return entries
    .map((entry) => entry.definition)
    .filter((definition) => !definition.when || definition.when(event));
}

/**
 * Dispatches a keyboard event across active scopes sorted by priority desc, then LIFO order.
 * Callers control `event.repeat` inside individual handlers so navigation keys can opt in/out.
 */
export function dispatchKeyScopes(event: KeyScopeEventLike): KeyScopeMatch | null {
  if (event.defaultPrevented || isImeComposingKeyEvent(event)) return null;
  const activeScopes = getActiveKeyScopes(event);
  for (const scope of activeScopes) {
    for (const [binding, handler] of Object.entries(scope.bindings)) {
      if (!matchKeyEvent(event, binding)) continue;
      const result = handler(event);
      if (result === true || (result === undefined && event.defaultPrevented)) {
        return { scopeId: scope.id, binding };
      }
    }
  }
  return null;
}

export function clearKeyScopes(): void {
  registry.clear();
}
