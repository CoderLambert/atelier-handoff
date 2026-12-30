/**
 * @file 按需打开的 AST 规则管理与 Before/After 造规则预览弹窗。
 * @implementation 采用一体化顶栏（标题 + 分段标签切换）与底部锚定操作栏，提供高信息密度项目规则列表与左右分栏 Before/After 高亮造规则实时预览工作区（含删除模式识别与预览过期检测）。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, RefreshCw, Search, Sparkles, X } from 'lucide-react';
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
import { AstRuleCard } from './AstRuleCard';
import {
  createEmptyRuleBuilderDraft,
  mergeRulesWithPreferences,
  validateAstRuleBuilderInput,
  type AstRuleBuilderDraft,
} from './ast-rules-state';
import { HostTooltip } from '../host-ui-registry';

type ModalTab = 'rules' | 'builder';
type RuleFilterMode = 'all' | 'deterministic' | 'ai-assisted' | 'disabled';

export interface AstRulesModalProps {
  readonly projectId: string | null;
  readonly onClose: () => void;
  readonly initialTab?: ModalTab;
  readonly initialDraft?: Partial<AstRuleBuilderDraft>;
}

export function AstRulesModal({
  projectId,
  onClose,
  initialTab = 'rules',
  initialDraft,
}: AstRulesModalProps) {
  const { t } = usePluginI18n();
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);

  // Tab 1: Project rules + SQLite local preferences
  const [rules, setRules] = useState<readonly AstRuleSummary[]>([]);
  const [configSource, setConfigSource] = useState<'workspace-root' | 'atelier-dir' | 'builtin'>(
    'builtin',
  );
  const [preferences, setPreferences] = useState<readonly AstRulePreference[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [savingRuleIds, setSavingRuleIds] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedRuleIds, setExpandedRuleIds] = useState<ReadonlySet<string>>(() => new Set());
  const [saveError, setSaveError] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<RuleFilterMode>('all');

  // Tab 2: Before/After rule builder
  const [draft, setDraft] = useState<AstRuleBuilderDraft>(() => ({
    ...createEmptyRuleBuilderDraft(),
    ...(initialDraft ?? {}),
  }));
  const [builderError, setBuilderError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<AstRulePreviewResponse | null>(null);
  const [lastPreviewedDraftJson, setLastPreviewedDraftJson] = useState<string | null>(null);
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

  const loadRulesAndPrefs = useCallback(async () => {
    if (!projectId) return;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    setLoading(true);
    setLoadError('');
    try {
      const [catalog, prefsResp] = await Promise.all([
        fetchAstRulesCatalog(projectId, controller.signal),
        fetchAstRulePreferences(projectId, controller.signal),
      ]);
      if (controller.signal.aborted || !mountedRef.current) return;
      setRules(catalog.rules);
      setConfigSource(catalog.configSource);
      setPreferences(prefsResp.preferences);
      const nextDrafts: Record<string, string> = {};
      for (const pref of prefsResp.preferences) {
        nextDrafts[pref.ruleId] = pref.localNote;
      }
      setNoteDrafts(nextDrafts);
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

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.isComposing || ev.defaultPrevented) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const mergedRules = useMemo(
    () => mergeRulesWithPreferences(rules, preferences),
    [rules, preferences],
  );

  const filteredRules = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return mergedRules.filter(({ rule, enabled, localNote }) => {
      if (filterMode === 'deterministic' && rule.fixStrategy !== 'deterministic') return false;
      if (filterMode === 'ai-assisted' && rule.fixStrategy !== 'ai-assisted') return false;
      if (filterMode === 'disabled' && enabled) return false;
      if (!needle) return true;
      return (
        rule.id.toLowerCase().includes(needle) ||
        rule.message.toLowerCase().includes(needle) ||
        rule.language.toLowerCase().includes(needle) ||
        localNote.toLowerCase().includes(needle)
      );
    });
  }, [mergedRules, searchQuery, filterMode]);

  const isPreviewStale = useMemo(
    () => Boolean(previewResult) && lastPreviewedDraftJson !== JSON.stringify(draft),
    [draft, lastPreviewedDraftJson, previewResult],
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
        const saved = await upsertAstRulePreference(projectId, ruleId, {
          enabled,
          localNote,
        });
        if (!mountedRef.current) return;
        setPreferences((prev) => {
          const exists = prev.some((item) => item.ruleId === saved.ruleId);
          if (exists) {
            return prev.map((item) => (item.ruleId === saved.ruleId ? saved : item));
          }
          return [...prev, saved];
        });
        setNoteDrafts((prev) => ({ ...prev, [saved.ruleId]: saved.localNote }));
      } catch (err) {
        if (!mountedRef.current) return;
        setSaveError(err instanceof Error ? err.message : t('astRules.saveFailed'));
      } finally {
        if (mountedRef.current) {
          setSavingRuleIds((prev) => {
            if (!prev.has(ruleId)) return prev;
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
    const draftSnapshot = JSON.stringify(draft);

    setBuilderError('');
    setPreviewing(true);
    try {
      const result = await previewAstRule(projectId, validation.payload, controller.signal);
      if (controller.signal.aborted || !mountedRef.current) return;
      setPreviewResult(result);
      setLastPreviewedDraftJson(draftSnapshot);
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) return;
      setBuilderError(err instanceof Error ? err.message : t('astRules.previewFailed'));
    } finally {
      if (!controller.signal.aborted && mountedRef.current) {
        setPreviewing(false);
      }
    }
  }, [draft, previewing, projectId, t]);

  const handleToggleRuleExpanded = useCallback((ruleId: string) => {
    setExpandedRuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(ruleId)) {
        next.delete(ruleId);
      } else {
        next.add(ruleId);
      }
      return next;
    });
  }, []);

  const handleLoadRuleInBuilder = useCallback((rule: AstRuleSummary) => {
    const invalidList = rule.examples?.invalid ?? [];
    const validList = rule.examples?.valid ?? [];
    setDraft({
      id: `${rule.id}-custom`,
      language: rule.language,
      severity: rule.severity === 'error' ? 'error' : 'warning',
      message: rule.message,
      beforeCode: rule.rulePattern ?? invalidList[0] ?? '',
      afterCode: rule.ruleFix ?? '',
      removeMatch: rule.ruleFix === '',
      validExamplesText: validList.join('\n\n'),
      invalidExamplesText: invalidList.join('\n\n'),
    });
    setBuilderError('');
    setPreviewResult(null);
    setLastPreviewedDraftJson(null);
    setActiveTab('builder');
  }, []);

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
        <div className="ce-modal-header ce-ast-header">
          <div className="ce-modal-title-group">
            <Sparkles size={15} className="ce-ext-card-icon" aria-hidden="true" />
            <h3 className="ce-modal-title">{t('astRules.modalTitle')}</h3>
            <span className="ce-ast-badge">{configSource}</span>
          </div>

          <div
            className="ce-ast-header-tabs"
            role="tablist"
            aria-label={t('astRules.tabsAria')}
            onKeyDown={(ev) => {
              if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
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
              className="ce-ast-header-tab"
              data-active={activeTab === 'rules'}
              onClick={() => setActiveTab('rules')}
            >
              <span>{t('astRules.tabRules')}</span>
              {mergedRules.length > 0 && (
                <span className="ce-ast-tab-count">{mergedRules.length}</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'builder'}
              tabIndex={activeTab === 'builder' ? 0 : -1}
              className="ce-ast-header-tab"
              data-active={activeTab === 'builder'}
              onClick={() => setActiveTab('builder')}
            >
              <span>{t('astRules.tabBuilder')}</span>
            </button>
          </div>

          <div className="ce-ast-header-actions">
            {activeTab === 'rules' && (
              <HostTooltip content={t('astRules.refresh')}>
                <button
                  type="button"
                  className="ce-icon-btn"
                  disabled={loading || !projectId}
                  onClick={() => void loadRulesAndPrefs()}
                  aria-label={t('astRules.refresh')}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                </button>
              </HostTooltip>
            )}
            <button
              type="button"
              className="ce-icon-btn"
              onClick={onClose}
              aria-label={t('astRules.close')}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={`ce-modal-body ${activeTab === 'builder' ? 'ce-modal-body--split' : ''}`}>
          {!projectId ? (
            <div className="ce-problems-empty">{t('astRules.noProject')}</div>
          ) : activeTab === 'rules' ? (
            <>
              <div className="ce-ast-toolbar">
                <div className="ce-ast-search-wrap">
                  <Search size={13} className="ce-ast-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="ce-input ce-ast-search-input"
                    placeholder={t('astRules.searchPlaceholder')}
                    aria-label={t('astRules.searchPlaceholder')}
                    value={searchQuery}
                    onChange={(ev) => setSearchQuery(ev.target.value)}
                  />
                </div>
                <div
                  className="ce-ast-pills"
                  role="radiogroup"
                  aria-label={t('astRules.filterAria')}
                >
                  {(
                    [
                      ['all', t('astRules.filterAll')],
                      ['deterministic', t('astRules.badgeZeroToken')],
                      ['ai-assisted', t('astRules.badgeAiFix')],
                      ['disabled', t('astRules.filterDisabled')],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={filterMode === mode}
                      className="ce-ast-pill"
                      data-active={filterMode === mode}
                      onClick={() => setFilterMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="ce-ast-count">
                  {filteredRules.length} / {mergedRules.length}
                </span>
              </div>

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
              ) : filteredRules.length === 0 ? (
                <div className="ce-problems-empty">{t('astRules.noMatchingRules')}</div>
              ) : (
                <div className="ce-ast-rules-list">
                  {filteredRules.map(({ rule, enabled, localNote }) => {
                    const noteValue = noteDrafts[rule.id] ?? localNote;
                    const isSaving = savingRuleIds.has(rule.id);
                    return (
                      <AstRuleCard
                        key={rule.id}
                        rule={rule}
                        enabled={enabled}
                        localNote={localNote}
                        noteValue={noteValue}
                        isSaving={isSaving}
                        expanded={expandedRuleIds.has(rule.id)}
                        onToggleExpanded={() => handleToggleRuleExpanded(rule.id)}
                        onToggleEnabled={() => void persistPreference(rule.id, !enabled, noteValue)}
                        onChangeNote={(next) =>
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [rule.id]: next,
                          }))
                        }
                        onSaveNote={() => void persistPreference(rule.id, enabled, noteValue)}
                        onLoadInBuilder={handleLoadRuleInBuilder}
                        t={t}
                      />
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
              previewing={previewing}
              previewResult={previewResult}
              isPreviewStale={isPreviewStale}
              copiedYaml={copiedYaml}
              onCopyYaml={() => void handleCopyYaml()}
              onRunPreview={() => void handleTestAndPreview()}
              t={t}
            />
          )}
        </div>

        <div className="ce-modal-footer ce-ast-footer">
          {activeTab === 'builder' ? (
            <div className="ce-ast-footer-primary">
              <button
                type="button"
                className="ce-btn ce-btn-primary"
                disabled={previewing || !projectId}
                onClick={() => void handleTestAndPreview()}
              >
                <Play size={12} aria-hidden="true" />
                <span>{previewing ? t('astRules.previewing') : t('astRules.testAndPreview')}</span>
              </button>
              <kbd className="ce-ast-kbd">Ctrl+Enter</kbd>
            </div>
          ) : (
            <span className="ce-ast-footer-hint">{t('astRules.localPrefsCaption')}</span>
          )}
          <div className="ce-modal-footer-right">
            <button type="button" className="ce-btn ce-btn-outline" onClick={onClose}>
              {t('astRules.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
