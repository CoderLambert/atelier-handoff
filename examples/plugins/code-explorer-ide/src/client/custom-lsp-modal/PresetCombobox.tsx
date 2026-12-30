/**
 * @file 自定义 LSP 弹窗内的可搜索预设选择器（Combobox）。
 * @implementation 从 CustomLspModal.tsx 拆分预设筛选、键盘上下选择与外部点击收起逻辑，保持零原生 select。
 * @updated 2026-12-29T23:44:00-08:00
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CUSTOM_LSP_PRESETS, type CustomLspPreset } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';

export interface PresetComboboxProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onApplyPreset: (preset: CustomLspPreset) => void;
  readonly t: (key: PluginMessageKey) => string;
}

export function PresetCombobox({ open, onOpenChange, onApplyPreset, t }: PresetComboboxProps) {
  const [presetQuery, setPresetQuery] = useState('');
  const [presetHighlight, setPresetHighlight] = useState(0);
  const presetWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (target && presetWrapRef.current && !presetWrapRef.current.contains(target)) {
        onOpenChange(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [onOpenChange, open]);

  const filteredPresets = useMemo(() => {
    const q = presetQuery.trim().toLowerCase();
    if (!q) return CUSTOM_LSP_PRESETS;
    return CUSTOM_LSP_PRESETS.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.config.name.toLowerCase().includes(q) ||
        p.config.languageId.toLowerCase().includes(q) ||
        p.config.command.toLowerCase().includes(q) ||
        p.config.extensions.some((ext) => ext.toLowerCase().includes(q)),
    );
  }, [presetQuery]);

  const handleSelect = (preset: CustomLspPreset) => {
    onApplyPreset(preset);
    onOpenChange(false);
    setPresetQuery('');
  };

  const handlePresetKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (!open && (ev.key === 'ArrowDown' || ev.key === 'Enter')) {
      ev.preventDefault();
      onOpenChange(true);
      return;
    }
    if (!open) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setPresetHighlight((prev) =>
        filteredPresets.length === 0 ? 0 : (prev + 1) % filteredPresets.length,
      );
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setPresetHighlight((prev) =>
        filteredPresets.length === 0
          ? 0
          : (prev - 1 + filteredPresets.length) % filteredPresets.length,
      );
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const target = filteredPresets[presetHighlight];
      if (target) handleSelect(target);
    }
  };

  return (
    <div className="ce-preset-combobox" ref={presetWrapRef}>
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls="ce-custom-lsp-presets-listbox"
        aria-label={t('customLsp.presetPlaceholder')}
        className="ce-input ce-preset-input"
        placeholder={t('customLsp.presetPlaceholder')}
        value={presetQuery}
        spellCheck={false}
        onFocus={() => onOpenChange(true)}
        onChange={(ev) => {
          setPresetQuery(ev.target.value);
          setPresetHighlight(0);
          onOpenChange(true);
        }}
        onKeyDown={handlePresetKeyDown}
      />
      {open && (
        <div id="ce-custom-lsp-presets-listbox" role="listbox" className="ce-preset-listbox">
          {filteredPresets.length === 0 ? (
            <div className="ce-preset-empty">{t('customLsp.presetNoMatch')}</div>
          ) : (
            filteredPresets.map((preset, idx) => (
              <button
                key={preset.presetId}
                type="button"
                role="option"
                aria-selected={idx === presetHighlight}
                className="ce-preset-option"
                data-active={idx === presetHighlight}
                onMouseEnter={() => setPresetHighlight(idx)}
                onClick={() => handleSelect(preset)}
              >
                <span className="ce-preset-option-name">{preset.label}</span>
                <span className="ce-preset-option-meta">
                  {preset.config.command} · {preset.config.extensions.join(' ')}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
