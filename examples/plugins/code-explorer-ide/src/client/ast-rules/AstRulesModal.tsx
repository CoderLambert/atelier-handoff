/**
 * @file 按需打开的 AST 规则管理与 Before/After 造规则预览弹窗。
 * @implementation 复用 CustomLspModal 语义化模态壳与 --ui-* 主题令牌，提供两个标签页：项目规则与本地 SQLite 偏好开关、无 $VAR 令牌点击器的极简 Before/After 造规则预览（含 Blast Radius 预警）。
 * @updated 2026-12-27T11:10:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, RefreshCw, Sparkles, X } from 'lucide-react';
import type {
  AstRulePreference,
  AstRulePreviewResponse,
  AstRuleSummary,
} from '@atelier/plugin-sdk';
import { usePluginI18n } from '../i18n';
import {
  fetchAstRulePreferences,
  fetchAstRulesCatalog,
  previewAstRule,
  upsertAstRulePreference,
} from '../runtime/ast-fix-client';
import { copyText, PLUGIN_ID } from '../types';
import { AstRuleBuilderTab } from './AstRuleBuilderTab';
import {
  createEmptyRuleBuilderDraft,
  mergeRulesWithPreferences,
  validateAstRuleBuilderInput,
} from './ast-rules-state';

export interface AstRulesModalProps {
  readonly projectId: string | null;
  readonly onClose: () => void;
}

type ModalTab = 'rules' | 'builder';

export function AstRulesModal({ projectId, onClose }: AstRulesModalProps) {
  const { t } = usePluginI18n();
  const [activeTab, setActiveTab] = useState<ModalTab>('rules');

  // Tab 1: Catalog & local SQLite preferences
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [configSource, setConfigSource] = useState<
    'workspace-root' | 'atelier-dir' | 'builtin' | null
  >(null);
  const [rules, setRules] = useState<readonly AstRuleSummary[]>([]);
  const [preferences, setPreferences] = useState<readonly AstRulePreference[]>([]);
  const [noteDrafts, setNoteDrafts] = useState<Readonly<Record<string, string>>>({});
  const [savingRuleIds, setSavingRuleIds] = useState<ReadonlySet<string>>(() => new Set());
  const [saveError, setSaveError] = useState('');

  // Tab 2: Before / After Rule Builder
  const [draft, setDraft] = useState(createEmptyRuleBuilderDraft);
  const [builderError, setBuilderError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<AstRulePreviewResponse | null>(null);
  const [copiedYaml, setCopiedYaml] = useState(false);
  const mountedRef = useRef(true);
  const loadAbortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadAbortRef.current?.abort();
      previewAbortRef.current?.abort();
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const loadRulesAndPrefs = useCallback(async () => {
    if (!projectId) return;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoading(true);
    setLoadError('');
    try {
      const [catalogRes, prefsRes] = await Promise.all([
        fetchAstRulesCatalog(projectId, controller.signal),
        fetchAstRulePreferences(projectId, controller.signal),
      ]);
      if (controller.signal.aborted || !mountedRef.current) return;
      setConfigSource(catalogRes.configSource);
      setRules(catalogRes.rules);
      setPreferences(prefsRes.preferences);
      const nextNotes: Record<string, string> = {};
      for (const p of prefsRes.preferences) {
        nextNotes[p.ruleId] = p.localNote;
      }
      setNoteDrafts(nextNotes);
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setLoadError(err instanceof Error ? err.message : t('astRules.loadFailed'));
    } finally {
      if (!controller.signal.aborted && mountedRef.current) {
        setLoading(false);
      }
    }
  }, [projectId, t]);

  useEffect(() => {
    void loadRulesAndPrefs();
  }, [loadRulesAndPrefs]);

  const mergedRules = useMemo(
    () => mergeRulesWithPreferences(rules, preferences),
    [preferences, rules],
  );

  const persistPreference = useCallback(
    async (ruleId: string, enabled: boolean, localNote: string) => {
      if (!projectId) return;
      setSavingRuleIds((prev) => {
        const next = new Set(prev);
        next.add(ruleId);
        return next;
      });
      setSaveError('');
      try {
        const updated = await upsertAstRulePreference(projectId, ruleId, {
          enabled,
          localNote,
        });
        if (!mountedRef.current) return;
        setPreferences((prev) => {
          const idx = prev.findIndex((p) => p.ruleId === updated.ruleId);
          if (idx === -1) return [...prev, updated];
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        });
      } catch (err) {
        if (!mountedRef.current) return;
        setSaveError(err instanceof Error ? err.message : t('astRules.saveFailed'));
      } finally {
        if (mountedRef.current) {
          setSavingRuleIds((prev) => {
            const next = new Set(prev);
            next.delete(ruleId);
            return next;
          });
        }
      }
    },
    [projectId, t],
  );

  const handleTestAndPreview = useCallback(async () => {
    if (!projectId || previewing) return;
    const validation = validateAstRuleBuilderInput(draft);
    if (!validation.ok) {
      const errorMap = {
        invalidId: t('astRules.errInvalidId'),
        requiredFields: t('astRules.errMessageRequired'),
        beforeCodeRequired: t('astRules.errBeforeCodeRequired'),
      } as const;
      setBuilderError(errorMap[validation.error]);
      return;
    }

    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setBuilderError('');
    setPreviewing(true);
    setCopiedYaml(false);
    try {
      const res = await previewAstRule(projectId, validation.payload, controller.signal);
      if (controller.signal.aborted || !mountedRef.current) return;
      setPreviewResult(res);
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setBuilderError(err instanceof Error ? err.message : t('astRules.previewFailed'));
    } finally {
      if (!controller.signal.aborted && mountedRef.current) {
        setPreviewing(false);
      }
    }
  }, [draft, previewing, projectId, t]);

  const handleCopyYaml = useCallback(async () => {
    if (!previewResult?.yaml) return;
    try {
      await copyText(previewResult.yaml);
      if (!mountedRef.current) return;
      setCopiedYaml(true);
      if (copiedTimerRef.current !== null) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = null;
        if (mountedRef.current) setCopiedYaml(false);
      }, 1600);
    } catch {
      // Clipboard may be blocked in restricted contexts.
    }
  }, [previewResult]);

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
        className="ce-modal-dialog ce-modal-dialog--ast-rules"
        role="dialog"
        aria-modal="true"
        aria-label={t('astRules.modalTitle')}
      >
        <div className="ce-modal-header">
          <div className="ce-modal-title-group">
            <Sparkles size={15} aria-hidden="true" />
            <h3 className="ce-modal-title">{t('astRules.modalTitle')}</h3>
            {configSource && <span className="ce-ast-badge">{configSource}</span>}
          </div>
          <button
            type="button"
            className="ce-icon-btn"
            aria-label={t('extensions.cancel')}
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="ce-modal-toolbar">
          <div
            className="ce-ext-scope-bar"
            role="tablist"
            aria-label={t('astRules.tabsAria')}
            onKeyDown={(ev) => {
              if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
                ev.preventDefault();
                setActiveTab((prev) => (prev === 'rules' ? 'builder' : 'rules'));
              }
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rules'}
              tabIndex={activeTab === 'rules' ? 0 : -1}
              className="ce-ext-scope-btn"
              data-active={activeTab === 'rules'}
              onClick={() => setActiveTab('rules')}
            >
              {t('astRules.tabRules')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'builder'}
              tabIndex={activeTab === 'builder' ? 0 : -1}
              className="ce-ext-scope-btn"
              data-active={activeTab === 'builder'}
              onClick={() => setActiveTab('builder')}
            >
              {t('astRules.tabBuilder')}
            </button>
          </div>
          <div className="ce-modal-footer-right">
            {activeTab === 'rules' && (
              <button
                type="button"
                className="ce-btn ce-btn-outline"
                disabled={loading || !projectId}
                onClick={() => void loadRulesAndPrefs()}
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>{t('astRules.refresh')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="ce-modal-body">
          {!projectId ? (
            <div className="ce-problems-empty">{t('astRules.noProject')}</div>
          ) : activeTab === 'rules' ? (
            <>
              <p className="ce-ast-caption">{t('astRules.localPrefsCaption')}</p>

              {loadError && (
                <div className="ce-ext-error-note" role="alert">
                  {loadError}
                </div>
              )}
              {saveError && (
                <div className="ce-ext-error-note" role="alert">
                  {saveError}
                </div>
              )}

              {loading ? (
                <div className="ce-problems-empty">{t('astRules.loading')}</div>
              ) : mergedRules.length === 0 ? (
                <div className="ce-problems-empty">{t('astRules.emptyRules')}</div>
              ) : (
                <div className="ce-ast-rules-list">
                  {mergedRules.map(({ rule, enabled, localNote }) => {
                    const noteValue = noteDrafts[rule.id] ?? localNote;
                    const isSaving = savingRuleIds.has(rule.id);
                    return (
                      <div key={rule.id} className="ce-ast-rule-card" data-enabled={enabled}>
                        <div className="ce-ast-rule-head">
                          <div className="ce-ast-rule-meta">
                            <span className="ce-ast-rule-id">{rule.id}</span>
                            <span className="ce-ast-badge">{rule.language}</span>
                            <span
                              className={`ce-ast-badge ${
                                rule.severity === 'error'
                                  ? 'ce-ast-badge--error'
                                  : 'ce-ast-badge--warning'
                              }`}
                            >
                              {rule.severity}
                            </span>
                            <span
                              className={`ce-ast-badge ${
                                rule.fixStrategy === 'deterministic'
                                  ? 'ce-ast-badge--zero'
                                  : 'ce-ast-badge--ai'
                              }`}
                            >
                              {rule.fixStrategy === 'deterministic'
                                ? t('astRules.badgeZeroToken')
                                : t('astRules.badgeAiFix')}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={t('astRules.toggleRuleAria', { id: rule.id })}
                            disabled={isSaving}
                            className="ce-ext-switch"
                            data-checked={enabled}
                            onClick={() => void persistPreference(rule.id, !enabled, noteValue)}
                          >
                            <span className="ce-ext-switch-thumb" />
                          </button>
                        </div>

                        <p className="ce-ast-rule-msg">{rule.message}</p>
                        <div className="ce-ast-rule-source">{rule.sourcePath}</div>

                        <div className="ce-ast-note-row">
                          <input
                            type="text"
                            className="ce-input"
                            placeholder={t('astRules.localNotePlaceholder')}
                            aria-label={t('astRules.localNoteAria', { id: rule.id })}
                            value={noteValue}
                            maxLength={500}
                            onChange={(ev) =>
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [rule.id]: ev.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="ce-btn ce-btn-outline"
                            disabled={isSaving || noteValue === localNote}
                            onClick={() => void persistPreference(rule.id, enabled, noteValue)}
                          >
                            {isSaving ? t('customLsp.saving') : t('extensions.save')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <AstRuleBuilderTab
              draft={draft}
              setDraft={setDraft}
              builderError={builderError}
              previewResult={previewResult}
              copiedYaml={copiedYaml}
              onCopyYaml={() => void handleCopyYaml()}
              t={t}
            />
          )}
        </div>

        <div className="ce-modal-footer">
          {activeTab === 'builder' && (
            <button
              type="button"
              className="ce-btn ce-btn-primary"
              disabled={previewing || !projectId}
              onClick={() => void handleTestAndPreview()}
            >
              <Play size={12} aria-hidden="true" />
              <span>{previewing ? t('astRules.previewing') : t('astRules.testAndPreview')}</span>
            </button>
          )}
          <div className="ce-modal-footer-right">
            <button type="button" className="ce-btn ce-btn-outline" onClick={onClose}>
              {t('extensions.cancel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
