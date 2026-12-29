/**
 * @file 经由 body Portal 渲染的智能实时 Hint 徽章层与顶部前缀 HUD。
 * @implementation 全部使用非交互 span 徽章（pointer-events: none, aria-hidden="true"），支持实时前缀高亮、淡出未匹配目标与无匹配提示，严格使用 --ui-* 令牌。
 * @updated 2026-12-29T07:50:00-08:00
 */
import { createPortal } from 'react-dom';
import { useUiTranslation } from '@/i18n';
import type { HintResolvedTarget } from './hint-scanner';

export interface HintLayerProps {
  readonly visible: boolean;
  readonly hints: readonly HintResolvedTarget[];
  readonly prefix: string;
  readonly noMatch: boolean;
}

const VIEWPORT_PADDING = 4;

export function HintLayer({ visible, hints, prefix, noMatch }: HintLayerProps) {
  const { t } = useUiTranslation('shortcuts');
  if (!visible || typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  const normalizedPrefix = prefix.toLowerCase();
  const matchedCount =
    normalizedPrefix.length === 0
      ? hints.length
      : hints.filter((item) => item.label.startsWith(normalizedPrefix)).length;

  const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - 22);
  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - 34);

  return createPortal(
    <>
      <div className="hint-layer" aria-hidden="true">
        {hints.map((hint) => {
          const isMatched =
            normalizedPrefix.length === 0 || hint.label.startsWith(normalizedPrefix);
          const matchedPart =
            normalizedPrefix.length > 0 && isMatched
              ? hint.label.slice(0, normalizedPrefix.length)
              : '';
          const remainingPart =
            normalizedPrefix.length > 0 && isMatched
              ? hint.label.slice(normalizedPrefix.length)
              : hint.label;
          const top = Math.min(maxTop, Math.max(VIEWPORT_PADDING, hint.rect.top));
          const left = Math.min(maxLeft, Math.max(VIEWPORT_PADDING, hint.rect.left));

          return (
            <span
              key={hint.id}
              className="hint-badge"
              data-dimmed={isMatched ? undefined : 'true'}
              style={{ top: `${top}px`, left: `${left}px` }}
            >
              {matchedPart ? <span className="hint-badge-matched">{matchedPart}</span> : null}
              <span>{remainingPart}</span>
            </span>
          );
        })}
      </div>
      <div
        className="hint-hud"
        role="status"
        aria-live="polite"
        data-no-match={noMatch || undefined}
      >
        <span className="hint-hud-title">{t('hintHudTitle')}</span>
        {normalizedPrefix ? <kbd className="hint-hud-prefix">{normalizedPrefix}</kbd> : null}
        <span className="hint-hud-meta">
          {noMatch ? t('hintHudNoMatch') : `${matchedCount} · ${t('hintHudPlaceholder')}`}
        </span>
      </div>
    </>,
    document.body,
  );
}
