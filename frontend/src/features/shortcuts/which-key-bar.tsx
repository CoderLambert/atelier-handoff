/**
 * @file 底部轻盈浮动 which-key 菜单条。
 * @implementation 展示 Vim Leader 当前层级（root / go / window / session）的可执行键位，支持键盘与鼠标点击触发，严格使用工作台语义令牌。
 * @updated 2026-12-29T05:57:00-08:00
 */
import { formatShortcutBinding } from '@shared/shortcuts';
import { useUiTranslation } from '@/i18n';

export type LeaderMenuState = 'closed' | 'root' | 'go' | 'window' | 'session';

export interface WhichKeyItem {
  readonly id?: string;
  readonly key: string | null;
  readonly label: string;
  readonly disabled?: boolean;
  readonly isGroup?: boolean;
  readonly onSelect: () => void;
}

export interface WhichKeyBarProps {
  readonly mode: Exclude<LeaderMenuState, 'closed'>;
  readonly items: readonly WhichKeyItem[];
  readonly liveMessage: string;
  readonly onBack: () => void;
  readonly onClose: () => void;
}

const ESC_KEY_LABEL = formatShortcutBinding({ code: 'Escape', modifiers: [] }, 'other');

export function WhichKeyBar({ mode, items, liveMessage, onBack, onClose }: WhichKeyBarProps) {
  const { t } = useUiTranslation('shortcuts');
  const title =
    mode === 'go'
      ? t('whichKeyGroupGo')
      : mode === 'window'
        ? t('whichKeyGroupWindow')
        : mode === 'session'
          ? t('whichKeyGroupSession')
          : t('whichKeyTitle');
  const hint = mode === 'go' ? t('whichKeyGoHint') : t('whichKeyRootHint');

  return (
    <div
      className="which-key-bar-anchor"
      data-shortcut-surface="navigator"
      data-state="open"
      role="dialog"
      aria-label={title}
      aria-modal="false"
    >
      <span className="sr-only" aria-live="polite">
        {liveMessage}
      </span>
      <div className="which-key-bar">
        <div className="which-key-header">
          <span className="which-key-title">{title}</span>
          <span className="which-key-hint">{hint}</span>
        </div>
        <div className="which-key-items">
          {items.length === 0 ? (
            <span className="which-key-empty">{t('whichKeyEmptyGroup')}</span>
          ) : (
            items.map((item, index) => (
              <button
                key={`${mode}:${item.id ?? item.key ?? 'nokey'}:${index}`}
                type="button"
                className="which-key-item"
                data-group={item.isGroup ? 'true' : undefined}
                disabled={item.disabled}
                onClick={item.onSelect}
              >
                {item.key !== null ? <kbd className="which-key-kbd">{item.key}</kbd> : null}
                <span className="which-key-label">{item.label}</span>
              </button>
            ))
          )}
        </div>
        <div className="which-key-actions">
          {mode !== 'root' ? (
            <button type="button" className="which-key-action-btn" onClick={onBack}>
              <kbd>⌫</kbd>
              <span>{t('whichKeyBack')}</span>
            </button>
          ) : null}
          <button type="button" className="which-key-action-btn" onClick={onClose}>
            <kbd>{ESC_KEY_LABEL}</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
