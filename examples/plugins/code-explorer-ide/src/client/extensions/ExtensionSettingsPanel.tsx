/**
 * @file 渲染单个扩展的动态 settingsSchema 设置表单（开关、枚举单选组、文本/数字输入）。
 * @implementation 遵循无原生 select 规范，使用 role="switch" 与 role="radiogroup" 控件更新扩展配置。
 * @updated 2026-12-26T19:12:00-08:00
 */
import type { EditorExtensionRuntimeItem } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { resolveSettingValue, type SettingField } from './model';

export interface ExtensionSettingsPanelProps {
  readonly item: EditorExtensionRuntimeItem;
  readonly schema: readonly SettingField[];
  readonly busy: boolean;
  readonly draftInputs: Readonly<Record<string, string>>;
  readonly resolveManifestText: (key: string) => string;
  readonly onDraftChange: (draftKey: string, value: string) => void;
  readonly onUpdateSetting: (extensionId: string, key: string, value: unknown) => void;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function ExtensionSettingsPanel({
  item,
  schema,
  busy,
  draftInputs,
  resolveManifestText,
  onDraftChange,
  onUpdateSetting,
  t,
}: ExtensionSettingsPanelProps) {
  const id = item.manifest.id;
  return (
    <div className="ce-ext-settings">
      {schema.map((field) => {
        const fieldLabel = resolveManifestText(field.labelKey);
        const fieldDesc = field.descriptionKey ? resolveManifestText(field.descriptionKey) : '';
        const currentValue = resolveSettingValue(item, field);
        const draftKey = `${id}:${field.key}`;

        if (field.type === 'boolean') {
          const checked = Boolean(currentValue);
          return (
            <div key={field.key} className="ce-ext-setting-field">
              <div className="ce-ext-setting-row">
                <span className="ce-ext-setting-label">{fieldLabel}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  aria-label={fieldLabel}
                  disabled={busy}
                  className="ce-ext-switch"
                  data-checked={checked}
                  onClick={() => onUpdateSetting(id, field.key, !checked)}
                >
                  <span className="ce-ext-switch-thumb" />
                </button>
              </div>
              {fieldDesc && <div className="ce-ext-setting-desc">{fieldDesc}</div>}
            </div>
          );
        }

        if (field.type === 'enum' && field.enumValues && field.enumValues.length > 0) {
          const activeEnum = String(currentValue ?? '');
          return (
            <div key={field.key} className="ce-ext-setting-field">
              <span className="ce-ext-setting-label">{fieldLabel}</span>
              {fieldDesc && <div className="ce-ext-setting-desc">{fieldDesc}</div>}
              <div className="ce-ext-enum-group" role="radiogroup" aria-label={fieldLabel}>
                {field.enumValues.map((option) => {
                  const active = activeEnum === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={busy}
                      className="ce-ext-enum-btn"
                      data-active={active}
                      onClick={() => onUpdateSetting(id, field.key, option)}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }

        const currentText = String(currentValue ?? '');
        const draftText = draftInputs[draftKey] !== undefined ? draftInputs[draftKey] : currentText;

        return (
          <div key={field.key} className="ce-ext-setting-field">
            <span className="ce-ext-setting-label">{fieldLabel}</span>
            {fieldDesc && <div className="ce-ext-setting-desc">{fieldDesc}</div>}
            <div className="ce-ext-setting-input-row">
              <input
                type={field.type === 'number' ? 'number' : 'text'}
                className="ce-input ce-ext-setting-input"
                aria-label={fieldLabel}
                value={draftText}
                min={field.min}
                max={field.max}
                onChange={(ev) => onDraftChange(draftKey, ev.target.value)}
              />
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-ext-restart-btn"
                disabled={busy || draftText === currentText}
                onClick={() => {
                  const nextVal = field.type === 'number' ? Number(draftText) : draftText.trim();
                  onUpdateSetting(id, field.key, nextVal);
                }}
              >
                {t('extensions.save')}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
