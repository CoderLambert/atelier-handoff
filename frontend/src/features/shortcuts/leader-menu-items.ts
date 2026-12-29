/**
 * @file 构建 WhichKeyBar 的根菜单、Go 导航与当前激活 Leader 菜单项。
 * @implementation 从 ShortcutHost 抽离纯函数以保持职责单一并满足文件行数上限。
 * @updated 2026-12-29T08:20:00-08:00
 */

import { getRailKeyTipByKey, type RailKeyTipMap } from './rail-keytips';
import type { LeaderMenuState, WhichKeyItem } from './which-key-bar';

export interface RootLeaderItemOptions {
  readonly t: (key: string) => string;
  readonly onSelectGroup: (mode: Exclude<LeaderMenuState, 'closed' | 'root'>) => void;
  readonly onFocusComposer?: () => void;
  readonly onOpenHintMode: () => void;
  readonly runAfterClose: (action: () => void) => void;
}

export function buildRootLeaderItems(options: RootLeaderItemOptions): WhichKeyItem[] {
  const { t, onSelectGroup, onFocusComposer, onOpenHintMode, runAfterClose } = options;
  return [
    {
      id: 'group.go',
      key: 'g',
      label: t('whichKeyGroupGo'),
      isGroup: true,
      onSelect: () => onSelectGroup('go'),
    },
    {
      id: 'group.window',
      key: 'w',
      label: t('whichKeyGroupWindow'),
      isGroup: true,
      onSelect: () => onSelectGroup('window'),
    },
    {
      id: 'group.session',
      key: 's',
      label: t('whichKeyGroupSession'),
      isGroup: true,
      onSelect: () => onSelectGroup('session'),
    },
    {
      id: 'action.focusComposer',
      key: 'i',
      label: t('whichKeyFocusComposer'),
      disabled: !onFocusComposer,
      onSelect: () => {
        if (onFocusComposer) runAfterClose(onFocusComposer);
      },
    },
    {
      id: 'action.followHint',
      key: 'f',
      label: t('whichKeyFollowHint'),
      onSelect: () => {
        runAfterClose(onOpenHintMode);
      },
    },
  ];
}

export function buildGoLeaderItems(
  railKeyTips: RailKeyTipMap | undefined,
  runAfterClose: (action: () => void) => void,
): WhichKeyItem[] {
  if (!railKeyTips) return [];
  return railKeyTips.ordered.map((tip) => ({
    id: tip.id,
    key: tip.key,
    label: tip.label,
    disabled: !tip.run,
    onSelect: () => {
      if (tip.run) runAfterClose(tip.run);
    },
  }));
}

export function resolveActiveLeaderItems(params: {
  readonly mode: LeaderMenuState;
  readonly rootItems: readonly WhichKeyItem[];
  readonly goItems: readonly WhichKeyItem[];
  readonly windowItems: readonly WhichKeyItem[];
  readonly sessionItems: readonly WhichKeyItem[];
}): readonly WhichKeyItem[] {
  if (params.mode === 'root') return params.rootItems;
  if (params.mode === 'go') return params.goItems;
  if (params.mode === 'window') return params.windowItems;
  if (params.mode === 'session') return params.sessionItems;
  return [];
}

export function resolveLeaderLiveMessage(
  mode: LeaderMenuState,
  t: (key: string) => string,
): string {
  if (mode === 'go') return t('whichKeyLiveGo');
  if (mode === 'window') return t('whichKeyLiveWindow');
  if (mode === 'session') return t('whichKeyLiveSession');
  return t('whichKeyLiveRoot');
}

export function isPlainSingleKey(
  input: {
    readonly key: string;
    readonly shiftKey: boolean;
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly repeat?: boolean;
  },
  expectedLowercaseKey: string,
): boolean {
  return (
    input.key.toLowerCase() === expectedLowercaseKey &&
    !input.shiftKey &&
    !input.metaKey &&
    !input.ctrlKey &&
    !input.altKey &&
    !input.repeat
  );
}

export function consumeKeyEvent(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

export function isScopeBlocked(allowNavigator = false, allowQuickActions = false): boolean {
  if (document.activeElement?.closest('[data-shortcuts-block]')) return true;
  return Array.from(
    document.querySelectorAll(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"], [data-shortcuts-recording="true"]',
    ),
  ).some(
    (element) =>
      !(allowNavigator && element.closest('[data-shortcut-surface="navigator"]')) &&
      !(allowQuickActions && element.closest('[data-shortcut-surface="quick-actions"]')) &&
      element.getClientRects().length > 0,
  );
}

export function isComposerTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      '.composer-editor, [data-composer-input], .composer-input, .composer textarea, .chat-composer textarea',
    ),
  );
}

export type OpenLeaderKeyResolution =
  | { readonly kind: 'mode'; readonly mode: Exclude<LeaderMenuState, 'closed' | 'root'> }
  | { readonly kind: 'run'; readonly action: () => void };

export function resolveOpenLeaderKeyAction(params: {
  readonly leaderMode: LeaderMenuState;
  readonly lowerKey: string;
  readonly railKeyTips?: RailKeyTipMap;
  readonly windowActions: readonly WhichKeyItem[];
  readonly sessionActions: readonly WhichKeyItem[];
  readonly onFocusComposer?: () => void;
  readonly onFollowHint: () => void;
}): OpenLeaderKeyResolution | null {
  const { leaderMode, lowerKey, railKeyTips, windowActions, sessionActions } = params;
  if (leaderMode === 'root') {
    if (lowerKey === 'g' || lowerKey === 'w' || lowerKey === 's') {
      return {
        kind: 'mode',
        mode: lowerKey === 'g' ? 'go' : lowerKey === 'w' ? 'window' : 'session',
      };
    }
    if (lowerKey === 'i' && params.onFocusComposer) {
      return { kind: 'run', action: params.onFocusComposer };
    }
    if (lowerKey === 'f') {
      return { kind: 'run', action: params.onFollowHint };
    }
    return null;
  }
  if (leaderMode === 'go' && railKeyTips) {
    const tip = getRailKeyTipByKey(railKeyTips, lowerKey);
    return tip?.run ? { kind: 'run', action: tip.run } : null;
  }
  if (leaderMode === 'window' || leaderMode === 'session') {
    const pool = leaderMode === 'window' ? windowActions : sessionActions;
    const match = pool.find(
      (item) => !item.disabled && item.key !== null && item.key.toLowerCase() === lowerKey,
    );
    return match ? { kind: 'run', action: match.onSelect } : null;
  }
  return null;
}
