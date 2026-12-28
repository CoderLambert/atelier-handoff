/**
 * @file 宿主工作台底部面板（ide-bottom-panel）的 Problems & References 槽位视图。
 * @implementation 消费项目级共享诊断、多标签编辑器内容与引用结果 Store，以 embedded 模式复用 ProblemsDrawer，接入 Oxlint 全仓扫描/清空及单条/批量直接发给 AI 修复。
 * @updated 2026-12-28T15:06:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AtelierHostSDK,
  LspDiagnostic,
  LspLocation,
  PluginSlotRenderProps,
} from '@atelier/plugin-sdk';
import { AstRulesModal } from './ast-rules/AstRulesModal';
import { usePluginI18n } from './i18n';
import { buildProblemsAiFixPrompt } from './problems/problems-helpers';
import { ProblemsDrawer, type WorkspaceScanSummaryMeta } from './ProblemsDrawer';
import { fetchAstRulesCatalog } from './runtime/ast-fix-client';
import { PLUGIN_ID, type CodeExplorerActions } from './types';

export interface ProblemsPanelSlotProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function ProblemsPanelSlot({ projectId, sdk, actions }: ProblemsPanelSlotProps) {
  const { t, locale } = usePluginI18n();
  const { diagnostics, truncated } = actions.useProjectDiagnostics(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const referencesPanel = actions.useReferencesPanel(projectId);
  const [astRulesOpen, setAstRulesOpen] = useState(false);
  const [aiAssistedRuleIds, setAiAssistedRuleIds] = useState<ReadonlySet<string> | null>(null);
  const [scanningWorkspace, setScanningWorkspace] = useState(false);
  const [workspaceScanMeta, setWorkspaceScanMeta] = useState<WorkspaceScanSummaryMeta | null>(null);
  const pendingFixTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setWorkspaceScanMeta(null);
    setScanningWorkspace(false);
    if (!projectId) {
      setAiAssistedRuleIds(null);
      return;
    }
    setAiAssistedRuleIds(null);
    const controller = new AbortController();
    fetchAstRulesCatalog(projectId, controller.signal)
      .then((catalog) => {
        const next = new Set<string>();
        for (const rule of catalog.rules) {
          if (rule.fixStrategy === 'ai-assisted') {
            next.add(rule.id);
            next.add(rule.canonicalId);
          }
        }
        setAiAssistedRuleIds(next);
      })
      .catch(() => {
        // Catalog endpoint may be unavailable during initial startup; keep empty set gracefully.
      });
    return () => controller.abort();
  }, [projectId]);

  const tabContentByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const tab of editorTabs.state.tabs) {
      if (tab.loaded) {
        map.set(tab.path, tab.draftContent);
      }
    }
    return map;
  }, [editorTabs.state.tabs]);

  const handleSelectDiagnostic = useCallback(
    (diag: LspDiagnostic) => {
      actions.openFileSurface(diag.path, diag.line, diag.column, projectId);
    },
    [actions, projectId],
  );

  const handleSelectReference = useCallback(
    (loc: LspLocation) => {
      actions.openFileSurface(loc.path, loc.line, loc.column, projectId);
    },
    [actions, projectId],
  );

  const handleScanOxlintWorkspace = useCallback(() => {
    if (!projectId || scanningWorkspace) return;
    const scanFn = sdk.workbench?.diagnostics?.scanOxlintWorkspace;
    if (!scanFn) return;
    setScanningWorkspace(true);
    void scanFn({ projectId })
      .then((res) => {
        if (!res.ok) {
          sdk.ui.toast({
            message: t('problems.scanFailed', { message: res.message || res.reason }),
            tone: 'warning',
            durationMs: 3200,
          });
          return;
        }
        setWorkspaceScanMeta({
          totalFiles: res.data.totalFiles,
          durationMs: res.data.durationMs,
        });
      })
      .catch((err) => {
        sdk.ui.toast({
          message: t('problems.scanFailed', {
            message: err instanceof Error ? err.message : String(err),
          }),
          tone: 'warning',
          durationMs: 3200,
        });
      })
      .finally(() => {
        setScanningWorkspace(false);
      });
  }, [projectId, scanningWorkspace, sdk, t]);

  const handleClearOxlintWorkspace = useCallback(() => {
    if (!projectId || scanningWorkspace) return;
    const clearFn = sdk.workbench?.diagnostics?.clearOxlintWorkspace;
    if (!clearFn) return;
    void clearFn({ projectId })
      .then((res) => {
        if (!res.ok) {
          sdk.ui.toast({
            message: t('problems.clearFailed', { message: res.message || res.reason }),
            tone: 'warning',
            durationMs: 3200,
          });
          return;
        }
        setWorkspaceScanMeta(null);
      })
      .catch((err) => {
        sdk.ui.toast({
          message: t('problems.clearFailed', {
            message: err instanceof Error ? err.message : String(err),
          }),
          tone: 'warning',
          durationMs: 3200,
        });
      });
  }, [projectId, scanningWorkspace, sdk, t]);

  const handleSendDiagnosticsToAi = useCallback(
    (items: readonly LspDiagnostic[]) => {
      if (items.length === 0) return;
      const prompt = buildProblemsAiFixPrompt(
        items,
        tabContentByPath,
        locale === 'zh' ? 'zh' : 'en',
      );
      if (!prompt.trim()) return;
      const contextPaths = [...new Set(items.map((d) => d.path))].slice(0, 10);
      void sdk.workbench.chat
        .insertToComposer({
          text: prompt,
          contextPaths,
          mode: 'replace',
          focus: true,
          submit: true,
        })
        .then((res) => {
          sdk.ui.toast({
            message: res.ok
              ? t('problems.sentToAiToast')
              : res.message || t('problems.sendToAiFailed'),
            tone: res.ok ? 'success' : 'warning',
            durationMs: res.ok ? 2000 : 2800,
          });
        })
        .catch(() => {
          sdk.ui.toast({
            message: t('problems.sendToAiFailed'),
            tone: 'warning',
            durationMs: 2800,
          });
        });
    },
    [locale, sdk, t, tabContentByPath],
  );

  useEffect(() => {
    return () => {
      if (pendingFixTimerRef.current !== null) {
        clearTimeout(pendingFixTimerRef.current);
        pendingFixTimerRef.current = null;
      }
    };
  }, []);

  const handleRequestAiInlineFix = useCallback(
    (filePath: string, diagnostic: LspDiagnostic) => {
      actions.openFileSurface(filePath, diagnostic.line, diagnostic.column, projectId);
      if (pendingFixTimerRef.current !== null) {
        clearTimeout(pendingFixTimerRef.current);
      }
      // Defer slightly when switching tabs so CodeViewerSurface is mounted and subscribed.
      pendingFixTimerRef.current = setTimeout(() => {
        pendingFixTimerRef.current = null;
        actions.requestAiInlineFix(projectId, filePath, diagnostic);
      }, 0);
    },
    [actions, projectId],
  );

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-bottom-slot">
      <ProblemsDrawer
        embedded
        activeTab={referencesPanel.activeTab}
        onChangeTab={referencesPanel.setActiveTab}
        diagnostics={diagnostics}
        diagnosticsTruncated={truncated}
        currentFilePath={editorTabs.state.activePath ?? ''}
        referencesState={referencesPanel.referencesState}
        tabContentByPath={tabContentByPath}
        aiAssistedRuleIds={aiAssistedRuleIds}
        scanningWorkspace={scanningWorkspace}
        workspaceScanMeta={workspaceScanMeta}
        onScanOxlintWorkspace={handleScanOxlintWorkspace}
        onClearOxlintWorkspace={handleClearOxlintWorkspace}
        onSelectDiagnostic={handleSelectDiagnostic}
        onSelectReference={handleSelectReference}
        onSendDiagnosticsToAi={handleSendDiagnosticsToAi}
        onRequestAiInlineFix={handleRequestAiInlineFix}
        onOpenAstRules={() => setAstRulesOpen(true)}
      />
      {astRulesOpen && (
        <AstRulesModal projectId={projectId} onClose={() => setAstRulesOpen(false)} />
      )}
    </div>
  );
}
