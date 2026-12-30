/**
 * @file 自定义本地 stdio LSP 服务的创建与编辑弹窗（支持 17 种预设快速填充、表单/JSON 双模式与 5 秒真实握手测试）。
 * @implementation 协调状态、双模式切换与提交/测试流程，将解析校验、预设选择器、表单字段与测试结果委托至 custom-lsp-modal/ 子模块。
 * @updated 2026-12-29T23:44:00-08:00
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CustomLspPreset,
  CustomLspServerConfig,
  CustomLspTestResult,
} from '@atelier/plugin-sdk';
import { HostTextarea } from './host-ui-registry';
import { usePluginI18n } from './i18n';
import { PLUGIN_ID } from './types';
import {
  buildConfigFromDraft,
  buildFallbackJsonTemplate,
  buildInitialDraft,
  extractPresetExtras,
  type CustomLspPresetExtras,
  type EditorMode,
} from './custom-lsp-modal/config-utils';
import { CustomLspFormFields } from './custom-lsp-modal/CustomLspFormFields';
import { PresetCombobox } from './custom-lsp-modal/PresetCombobox';
import { TestResultPanel } from './custom-lsp-modal/TestResultPanel';

export interface CustomLspModalProps {
  readonly initialServer?: CustomLspServerConfig | null;
  readonly existingBuiltinLanguages: ReadonlySet<string>;
  readonly projectId: string | null;
  readonly onSave: (server: CustomLspServerConfig) => Promise<string | null>;
  readonly onTest?: (server: CustomLspServerConfig) => Promise<CustomLspTestResult | null>;
  readonly onClose: () => void;
}

export function CustomLspModal({
  initialServer,
  existingBuiltinLanguages,
  onSave,
  onTest,
  onClose,
}: CustomLspModalProps) {
  const { t } = usePluginI18n();
  const isEditing = Boolean(initialServer);
  const [mode, setMode] = useState<EditorMode>('form');
  const [draft, setDraft] = useState(() => buildInitialDraft(initialServer));
  const [jsonText, setJsonText] = useState(() =>
    initialServer ? JSON.stringify(initialServer, null, 2) : '',
  );
  const [presetOpen, setPresetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [formError, setFormError] = useState('');
  const [testResult, setTestResult] = useState<CustomLspTestResult | null>(null);
  const [presetExtras, setPresetExtras] = useState<CustomLspPresetExtras>(() =>
    extractPresetExtras(initialServer),
  );

  useEffect(() => {
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (presetOpen) {
          setPresetOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, presetOpen]);

  const buildConfigFromForm = useCallback(
    () => buildConfigFromDraft(draft, presetExtras, t),
    [draft, presetExtras, t],
  );

  const buildActiveConfig = useCallback((): CustomLspServerConfig | { error: string } => {
    if (mode === 'form') return buildConfigFromForm();
    try {
      const parsed = JSON.parse(jsonText) as CustomLspServerConfig;
      if (!parsed || typeof parsed !== 'object') {
        return { error: t('customLsp.errInvalidJson') };
      }
      return parsed;
    } catch {
      return { error: t('customLsp.errInvalidJson') };
    }
  }, [buildConfigFromForm, jsonText, mode, t]);

  const applyPreset = (preset: CustomLspPreset) => {
    const nextConfig: CustomLspServerConfig = {
      ...preset.config,
      description: preset.config.description || preset.installHint,
    };
    setPresetExtras(extractPresetExtras(nextConfig, true));
    setDraft(buildInitialDraft(nextConfig));
    setJsonText(JSON.stringify(nextConfig, null, 2));
    setFormError('');
    setTestResult(null);
  };

  const handleModeSwitch = (nextMode: EditorMode) => {
    if (nextMode === mode) return;
    if (nextMode === 'json') {
      const built = buildConfigFromForm();
      if (!('error' in built)) {
        setJsonText(JSON.stringify(built, null, 2));
      } else if (!jsonText.trim()) {
        setJsonText(buildFallbackJsonTemplate(draft));
      }
    } else {
      try {
        const parsed = JSON.parse(jsonText) as CustomLspServerConfig;
        if (parsed && typeof parsed === 'object') {
          setDraft(buildInitialDraft(parsed));
          setPresetExtras(extractPresetExtras(parsed, true));
        }
      } catch {
        // Keep current form draft if JSON is temporarily invalid.
      }
    }
    setMode(nextMode);
    setFormError('');
  };

  const handleTest = async () => {
    if (!onTest || testing) return;
    const built = buildActiveConfig();
    if ('error' in built) {
      setFormError(built.error);
      return;
    }
    setFormError('');
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTest(built);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async () => {
    if (saving) return;
    const built = buildActiveConfig();
    if ('error' in built) {
      setFormError(built.error);
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const err = await onSave(built);
      if (err) {
        setFormError(err);
      } else {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const overlapsBuiltin = useMemo(() => {
    const lang = draft.languageId.trim().toLowerCase();
    return Boolean(lang && existingBuiltinLanguages.has(lang));
  }, [draft.languageId, existingBuiltinLanguages]);

  return (
    <div
      className="ce-modal-backdrop"
      data-plugin-id={PLUGIN_ID}
      role="presentation"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        className="ce-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? t('customLsp.editTitle') : t('customLsp.addTitle')}
      >
        <div className="ce-modal-header">
          <h3 className="ce-modal-title">
            {isEditing ? t('customLsp.editTitle') : t('customLsp.addTitle')}
          </h3>
          <button
            type="button"
            className="ce-icon-btn"
            aria-label={t('extensions.cancel')}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="ce-modal-toolbar">
          <div className="ce-ext-scope-bar" role="tablist" aria-label={t('customLsp.modeLabel')}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'form'}
              tabIndex={mode === 'form' ? 0 : -1}
              className="ce-ext-scope-btn"
              data-active={mode === 'form'}
              onClick={() => handleModeSwitch('form')}
            >
              {t('customLsp.modeForm')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'json'}
              tabIndex={mode === 'json' ? 0 : -1}
              className="ce-ext-scope-btn"
              data-active={mode === 'json'}
              onClick={() => handleModeSwitch('json')}
            >
              {t('customLsp.modeJson')}
            </button>
          </div>

          {!isEditing && (
            <PresetCombobox
              open={presetOpen}
              onOpenChange={setPresetOpen}
              onApplyPreset={applyPreset}
              t={t}
            />
          )}
        </div>

        <div className="ce-modal-body">
          {mode === 'form' ? (
            <CustomLspFormFields draft={draft} isEditing={isEditing} setDraft={setDraft} t={t} />
          ) : (
            <HostTextarea
              className="ce-input ce-modal-json-area"
              rows={12}
              spellCheck={false}
              aria-label={t('customLsp.modeJson')}
              value={jsonText}
              onChange={(ev) => setJsonText(ev.target.value)}
            />
          )}

          {overlapsBuiltin && (
            <div className="ce-modal-notice" role="note">
              {t('customLsp.builtinCoexistHint')}
            </div>
          )}

          {formError && (
            <div className="ce-ext-error-note" role="alert">
              {formError}
            </div>
          )}

          {testResult && <TestResultPanel testResult={testResult} t={t} />}
        </div>

        <div className="ce-modal-footer">
          {onTest && (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              disabled={testing || saving}
              onClick={() => void handleTest()}
            >
              {testing ? t('customLsp.testing') : t('customLsp.testBtn')}
            </button>
          )}
          <div className="ce-modal-footer-right">
            <button type="button" className="ce-btn ce-btn-outline" onClick={onClose}>
              {t('extensions.cancel')}
            </button>
            <button
              type="button"
              className="ce-btn ce-btn-primary"
              disabled={saving}
              onClick={() => void handleSubmit()}
            >
              {saving ? t('customLsp.saving') : t('extensions.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
