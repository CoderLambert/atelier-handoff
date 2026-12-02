/**
 * @file 编辑桌面工作区的主题皮肤与默认面板宽度。
 * @implementation 提供主题预览，校验并保存导航栏和共享右侧工具的默认宽度，同时更新当前尺寸。
 * @updated 2026-12-02T02:58:00-06:00
 */
import { useUiTranslation } from '@/i18n';
import { useEffect, useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemePicker } from '@/components/theme-picker';
import { useUiTheme } from '@/theme';
import {
  initialWorkspaceLayout,
  minNavigationWidth,
  maxNavigationWidth,
  minInspectorWidth,
  maxInspectorWidth,
  paneWidthsSchema,
  type WorkspaceLayout,
} from '@shared/workspace-layout';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  MAX_SIDEBAR_VISIBLE_SESSIONS,
  MIN_SIDEBAR_VISIBLE_SESSIONS,
  resetSidebarPreferences,
  setSidebarVisibleSessionLimit,
  useSidebarPreferences,
} from '@/features/sidebar/sidebar-preferences';

export interface WorkspaceLayoutFormProps {
  layout: WorkspaceLayout;
  pending: boolean;
  error?: string;
  onApply: (layout: WorkspaceLayout) => void;
}

export function WorkspaceLayoutForm({ layout, pending, error, onApply }: WorkspaceLayoutFormProps) {
  const { t } = useUiTranslation('inspector');
  const { theme, setTheme } = useUiTheme();
  const sidebarPrefs = useSidebarPreferences();
  const [visibleDraft, setVisibleDraft] = useState(String(sidebarPrefs.defaultVisibleSessions));
  useEffect(() => {
    setVisibleDraft(String(sidebarPrefs.defaultVisibleSessions));
  }, [sidebarPrefs.defaultVisibleSessions]);
  const parsedVisible = visibleDraft.trim() === '' ? Number.NaN : Number(visibleDraft);
  const invalidVisible =
    !Number.isInteger(parsedVisible) ||
    parsedVisible < MIN_SIDEBAR_VISIBLE_SESSIONS ||
    parsedVisible > MAX_SIDEBAR_VISIBLE_SESSIONS;
  const commitVisibleDraft = () => {
    if (invalidVisible) {
      setVisibleDraft(String(sidebarPrefs.defaultVisibleSessions));
      return;
    }
    setSidebarVisibleSessionLimit(parsedVisible);
  };
  const hasCustomSidebarPrefs =
    sidebarPrefs.defaultVisibleSessions !== DEFAULT_SIDEBAR_VISIBLE_SESSIONS ||
    sidebarPrefs.projectOrder.length > 0 ||
    Object.keys(sidebarPrefs.sessionOrderByGroup).length > 0;
  const id = useId();
  const [left, setLeft] = useState(String(layout.defaults.left));
  const [right, setRight] = useState(String(Math.max(minInspectorWidth, layout.defaults.right)));
  const widths = paneWidthsSchema.safeParse({ left: Number(left), right: Number(right) });
  const invalidLeft =
    !Number.isInteger(Number(left)) ||
    Number(left) < minNavigationWidth ||
    Number(left) > maxNavigationWidth;
  const invalidRight =
    !Number.isInteger(Number(right)) ||
    Number(right) < minInspectorWidth ||
    Number(right) > maxInspectorWidth;
  return (
    <form
      className="settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && widths.success && !invalidRight)
          onApply({ defaults: widths.data, recent: widths.data, collapsed: false });
      }}
    >
      <fieldset className="settings-form-section">
        <legend>{t('layout.themeSection')}</legend>
        <div className="settings-field-row">
          <div className="settings-field-copy">
            <label htmlFor={`${id}-theme`}>{t('layout.themeLabel')}</label>
            <p id={`${id}-theme-help`}>{t('layout.themeHint')}</p>
          </div>
          <ThemePicker triggerId={`${id}-theme`} />
        </div>
      </fieldset>
      <fieldset className="settings-form-section" disabled={pending}>
        <legend>{t('layout.defaultWidths')}</legend>
        <p className="settings-section-description">{t('layout.widthsHint')}</p>
        <div className="settings-field-row" data-invalid={invalidLeft}>
          <div className="settings-field-copy">
            <label htmlFor={`${id}-navigation`}>{t('layout.navigationWidth')}</label>
            <p id={`${id}-navigation-help`}>
              {t('layout.navigationRange', { min: minNavigationWidth, max: maxNavigationWidth })}
            </p>
          </div>
          <Input
            id={`${id}-navigation`}
            type="number"
            className="field settings-input"
            min={minNavigationWidth}
            max={maxNavigationWidth}
            step={1}
            value={left}
            disabled={pending}
            aria-invalid={invalidLeft}
            aria-describedby={`${id}-navigation-help`}
            onChange={(event) => setLeft(event.target.value)}
            required
          />
        </div>
        <div className="settings-field-row" data-invalid={invalidRight}>
          <div className="settings-field-copy">
            <label htmlFor={`${id}-inspector`}>{t('layout.rightToolWidth')}</label>
            <p id={`${id}-inspector-help`}>
              {t('layout.rightToolRange', { min: minInspectorWidth, max: maxInspectorWidth })}
            </p>
          </div>
          <Input
            id={`${id}-inspector`}
            type="number"
            className="field settings-input"
            min={minInspectorWidth}
            max={maxInspectorWidth}
            step={1}
            value={right}
            disabled={pending}
            aria-invalid={invalidRight}
            aria-describedby={`${id}-inspector-help`}
            onChange={(event) => setRight(event.target.value)}
            required
          />
        </div>
        <p className="settings-help">{t('layout.saveHint')}</p>
      </fieldset>
      <fieldset className="settings-form-section">
        <legend>{t('layout.sidebarSection')}</legend>
        <p className="settings-section-description">{t('layout.sidebarLocalHint')}</p>
        <div className="settings-field-row" data-invalid={invalidVisible}>
          <div className="settings-field-copy">
            <label htmlFor={`${id}-visible-sessions`}>{t('layout.visibleSessionsLabel')}</label>
            <p id={`${id}-visible-sessions-help`}>
              {invalidVisible
                ? t('layout.visibleSessionsInvalid', {
                    min: MIN_SIDEBAR_VISIBLE_SESSIONS,
                    max: MAX_SIDEBAR_VISIBLE_SESSIONS,
                  })
                : t('layout.visibleSessionsHint', {
                    min: MIN_SIDEBAR_VISIBLE_SESSIONS,
                    max: MAX_SIDEBAR_VISIBLE_SESSIONS,
                  })}
            </p>
          </div>
          <Input
            id={`${id}-visible-sessions`}
            type="number"
            className="field settings-input"
            min={MIN_SIDEBAR_VISIBLE_SESSIONS}
            max={MAX_SIDEBAR_VISIBLE_SESSIONS}
            step={1}
            value={visibleDraft}
            aria-invalid={invalidVisible}
            aria-describedby={`${id}-visible-sessions-help`}
            onChange={(event) => setVisibleDraft(event.target.value)}
            onBlur={commitVisibleDraft}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitVisibleDraft();
              }
            }}
          />
        </div>
        {hasCustomSidebarPrefs ? (
          <div className="settings-field-row">
            <div className="settings-field-copy" />
            <Button type="button" variant="outline" size="sm" onClick={resetSidebarPreferences}>
              <RotateCcw data-icon="inline-start" aria-hidden="true" />
              {t('layout.resetSidebarDefaults')}
            </Button>
          </div>
        ) : null}
      </fieldset>
      <div className="settings-save-bar">
        <div className="settings-save-feedback" aria-live="polite">
          {error ? (
            <p role="alert" className="settings-error">
              {error}
            </p>
          ) : !widths.success || invalidRight ? (
            <p role="alert" className="settings-error">
              {t('layout.invalidWidth')}
            </p>
          ) : (
            <p>
              {t('layout.defaults', {
                left: initialWorkspaceLayout.defaults.left,
                right: initialWorkspaceLayout.defaults.right,
              })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              setLeft(String(initialWorkspaceLayout.defaults.left));
              setRight(String(initialWorkspaceLayout.defaults.right));
              onApply(initialWorkspaceLayout);
            }}
          >
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            {t('layout.reset')}
          </Button>
          <Button type="submit" disabled={pending || !widths.success || invalidRight}>
            {pending ? t('layout.saving') : t('layout.save')}
          </Button>
        </div>
      </div>
    </form>
  );
}
