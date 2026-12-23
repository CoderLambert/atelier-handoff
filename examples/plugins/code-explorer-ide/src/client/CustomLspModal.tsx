/**
 * @file 自定义本地 stdio LSP 服务的创建与编辑弹窗（支持 17 种预设快速填充、表单/JSON 双模式与 5 秒真实握手测试）。
 * @implementation 采用自定义可搜索 Combobox 预设选择器（零原生 select）、CSS Grid 表单布局与安全边界提示，遵循 Operate 模式与双主题语义令牌。
 * @updated 2026-12-22T21:20:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  CUSTOM_LSP_PRESETS,
  type CustomLspPreset,
  type CustomLspServerConfig,
  type CustomLspTestResult,
} from '@atelier/plugin-sdk';
import { usePluginI18n } from './i18n';
import { PLUGIN_ID } from './types';

export interface CustomLspModalProps {
  readonly initialServer?: CustomLspServerConfig | null;
  readonly existingBuiltinLanguages: ReadonlySet<string>;
  readonly projectId: string | null;
  readonly onSave: (server: CustomLspServerConfig) => Promise<string | null>;
  readonly onTest?: (server: CustomLspServerConfig) => Promise<CustomLspTestResult | null>;
  readonly onClose: () => void;
}

type EditorMode = 'form' | 'json';

function parseList(raw: string): string[] {
  return raw
    .split(/[\s,]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseArgs(raw: string): string[] {
  const result: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/u.test(ch)) {
      if (current.length > 0) {
        result.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) result.push(current);
  return result;
}

function normalizeExtensions(raw: string): string[] {
  return parseList(raw).map((ext) => (ext.startsWith('.') ? ext : `.${ext}`));
}

function buildInitialDraft(initial?: CustomLspServerConfig | null) {
  return {
    id: initial?.id ?? 'custom.',
    name: initial?.name ?? '',
    description: initial?.description ?? '',
    languageId: initial?.languageId ?? '',
    extensions: (initial?.extensions ?? []).join(', '),
    filenames: (initial?.filenames ?? []).join(', '),
    command: initial?.command ?? '',
    args: (initial?.args ?? []).join(' '),
    rootMarkers: (initial?.rootMarkers ?? ['.git']).join(', '),
    requireRootMarker: initial?.requireRootMarker ?? false,
    enabled: initial?.enabled ?? true,
  };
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
  const [presetQuery, setPresetQuery] = useState('');
  const [presetHighlight, setPresetHighlight] = useState(0);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [formError, setFormError] = useState('');
  const [testResult, setTestResult] = useState<CustomLspTestResult | null>(null);

  const presetWrapRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!presetOpen) return;
    const onMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (target && presetWrapRef.current && !presetWrapRef.current.contains(target)) {
        setPresetOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [presetOpen]);

  const [presetExtras, setPresetExtras] = useState<
    Pick<
      CustomLspServerConfig,
      'languageIdByExtension' | 'env' | 'initializationOptions' | 'settings' | 'initializeTimeoutMs'
    >
  >(() => ({
    ...(initialServer?.languageIdByExtension
      ? { languageIdByExtension: initialServer.languageIdByExtension }
      : {}),
    ...(initialServer?.env ? { env: initialServer.env } : {}),
    ...(initialServer?.initializationOptions
      ? { initializationOptions: initialServer.initializationOptions }
      : {}),
    ...(initialServer?.settings ? { settings: initialServer.settings } : {}),
    ...(initialServer?.initializeTimeoutMs
      ? { initializeTimeoutMs: initialServer.initializeTimeoutMs }
      : {}),
  }));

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

  const buildConfigFromForm = useCallback((): CustomLspServerConfig | { error: string } => {
    const id = draft.id.trim();
    const name = draft.name.trim();
    const languageId = draft.languageId.trim().toLowerCase();
    const command = draft.command.trim();
    const extensions = normalizeExtensions(draft.extensions);
    const filenames = parseList(draft.filenames);
    const args = parseArgs(draft.args);
    const rootMarkers = parseList(draft.rootMarkers);

    if (!/^custom\.[a-z0-9][a-z0-9._-]{0,63}$/u.test(id)) {
      return { error: t('customLsp.errInvalidId') };
    }
    if (!name || !languageId || !command) {
      return { error: t('customLsp.errRequiredFields') };
    }
    if (extensions.length === 0 && filenames.length === 0) {
      return { error: t('customLsp.errExtensionsRequired') };
    }

    return {
      id,
      name,
      ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
      enabled: draft.enabled,
      languageId,
      extensions,
      filenames,
      command,
      args,
      rootMarkers: rootMarkers.length > 0 ? rootMarkers : ['.git'],
      requireRootMarker: draft.requireRootMarker,
      ...presetExtras,
    };
  }, [draft, presetExtras, t]);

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
    setPresetExtras({
      ...(nextConfig.languageIdByExtension
        ? { languageIdByExtension: { ...nextConfig.languageIdByExtension } }
        : {}),
      ...(nextConfig.env ? { env: { ...nextConfig.env } } : {}),
      ...(nextConfig.initializationOptions
        ? { initializationOptions: { ...nextConfig.initializationOptions } }
        : {}),
      ...(nextConfig.settings ? { settings: { ...nextConfig.settings } } : {}),
      ...(nextConfig.initializeTimeoutMs
        ? { initializeTimeoutMs: nextConfig.initializeTimeoutMs }
        : {}),
    });
    setDraft(buildInitialDraft(nextConfig));
    setJsonText(JSON.stringify(nextConfig, null, 2));
    setPresetOpen(false);
    setPresetQuery('');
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
        setJsonText(
          JSON.stringify(
            {
              id: draft.id.trim() || 'custom.example',
              name: draft.name.trim() || 'Example LSP',
              enabled: true,
              languageId: draft.languageId.trim() || 'example',
              extensions: normalizeExtensions(draft.extensions),
              filenames: parseList(draft.filenames),
              command: draft.command.trim() || 'example-lsp',
              args: parseArgs(draft.args),
              rootMarkers: parseList(draft.rootMarkers),
              requireRootMarker: draft.requireRootMarker,
            },
            null,
            2,
          ),
        );
      }
    } else {
      try {
        const parsed = JSON.parse(jsonText) as CustomLspServerConfig;
        if (parsed && typeof parsed === 'object') {
          setDraft(buildInitialDraft(parsed));
          setPresetExtras({
            ...(parsed.languageIdByExtension
              ? { languageIdByExtension: { ...parsed.languageIdByExtension } }
              : {}),
            ...(parsed.env ? { env: { ...parsed.env } } : {}),
            ...(parsed.initializationOptions
              ? { initializationOptions: { ...parsed.initializationOptions } }
              : {}),
            ...(parsed.settings ? { settings: { ...parsed.settings } } : {}),
            ...(parsed.initializeTimeoutMs
              ? { initializeTimeoutMs: parsed.initializeTimeoutMs }
              : {}),
          });
        }
      } catch {
        // Keep current form draft if JSON is temporarily invalid.
      }
    }
    setMode(nextMode);
    setFormError('');
  };

  const handlePresetKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (!presetOpen && (ev.key === 'ArrowDown' || ev.key === 'Enter')) {
      ev.preventDefault();
      setPresetOpen(true);
      return;
    }
    if (!presetOpen) return;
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
      if (target) applyPreset(target);
    }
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
            <div className="ce-preset-combobox" ref={presetWrapRef}>
              <input
                type="text"
                role="combobox"
                aria-expanded={presetOpen}
                aria-controls="ce-custom-lsp-presets-listbox"
                aria-label={t('customLsp.presetPlaceholder')}
                className="ce-input ce-preset-input"
                placeholder={t('customLsp.presetPlaceholder')}
                value={presetQuery}
                spellCheck={false}
                onFocus={() => setPresetOpen(true)}
                onChange={(ev) => {
                  setPresetQuery(ev.target.value);
                  setPresetHighlight(0);
                  setPresetOpen(true);
                }}
                onKeyDown={handlePresetKeyDown}
              />
              {presetOpen && (
                <div
                  id="ce-custom-lsp-presets-listbox"
                  role="listbox"
                  className="ce-preset-listbox"
                >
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
                        onClick={() => applyPreset(preset)}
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
          )}
        </div>

        <div className="ce-modal-body">
          {mode === 'form' ? (
            <div className="ce-modal-grid">
              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldId')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.id}
                  disabled={isEditing}
                  spellCheck={false}
                  placeholder="custom.terraform"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, id: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldName')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.name}
                  placeholder="Terraform Language Server"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, name: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldCommand')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.command}
                  spellCheck={false}
                  placeholder="terraform-ls"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, command: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldArgs')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.args}
                  spellCheck={false}
                  placeholder="serve"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, args: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldLanguageId')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.languageId}
                  spellCheck={false}
                  placeholder="terraform"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, languageId: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldExtensions')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.extensions}
                  spellCheck={false}
                  placeholder=".tf, .tfvars"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, extensions: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldFilenames')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.filenames}
                  spellCheck={false}
                  placeholder="Justfile"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, filenames: ev.target.value }))}
                />
              </label>

              <label className="ce-modal-field">
                <span className="ce-modal-label">{t('customLsp.fieldRootMarkers')}</span>
                <input
                  type="text"
                  className="ce-input"
                  value={draft.rootMarkers}
                  spellCheck={false}
                  placeholder=".terraform, .git"
                  onChange={(ev) => setDraft((prev) => ({ ...prev, rootMarkers: ev.target.value }))}
                />
              </label>

              <div className="ce-modal-switch-row ce-modal-span-full">
                <span className="ce-modal-label">{t('customLsp.fieldRequireRootMarker')}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.requireRootMarker}
                  className="ce-ext-switch"
                  data-checked={draft.requireRootMarker}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, requireRootMarker: !prev.requireRootMarker }))
                  }
                >
                  <span className="ce-ext-switch-thumb" />
                </button>
              </div>
            </div>
          ) : (
            <textarea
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

          {testResult && (
            <div
              className="ce-modal-test-result"
              data-ok={testResult.ok}
              role="status"
            >
              <div className="ce-modal-test-head">
                <strong>
                  {testResult.ok ? t('customLsp.testSuccess') : t('customLsp.testFailed')}
                </strong>
                <span className="ce-tabular-nums">{testResult.durationMs} ms</span>
              </div>
              {testResult.ok && testResult.capabilities && (
                <div className="ce-modal-test-caps">
                  {testResult.serverInfo?.name ? (
                    <span className="ce-ext-badge">{testResult.serverInfo.name}</span>
                  ) : null}
                  {testResult.capabilities.hover && <span className="ce-ext-badge">Hover</span>}
                  {testResult.capabilities.completion && (
                    <span className="ce-ext-badge">Completion</span>
                  )}
                  {testResult.capabilities.definition && (
                    <span className="ce-ext-badge">Definition</span>
                  )}
                  {testResult.capabilities.formatting && (
                    <span className="ce-ext-badge">Formatting</span>
                  )}
                </div>
              )}
              {!testResult.ok && (testResult.error || testResult.stderr) && (
                <pre className="ce-modal-test-stderr">
                  {testResult.error ?? ''}
                  {testResult.stderr ? `\n${testResult.stderr}` : ''}
                </pre>
              )}
            </div>
          )}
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
