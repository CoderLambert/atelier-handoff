/**
 * @file 宿主工作台底部面板（ide-bottom-panel）的 Problems & References 槽位视图。
 * @implementation 消费项目级共享诊断、多标签编辑器内容与引用结果 Store，以 embedded 模式复用 ProblemsDrawer，并按需挂载 AstRulesModal 与触发 ai-assisted 行内 AI 修复。
 * @updated 2026-12-27T11:12:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LspDiagnostic, LspLocation, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { AstRulesModal } from './ast-rules/AstRulesModal';
import { ProblemsDrawer } from './ProblemsDrawer';
import { fetchAstRulesCatalog } from './runtime/ast-fix-client';
import { PLUGIN_ID, type CodeExplorerActions } from './types';

export interface ProblemsPanelSlotProps extends PluginSlotRenderProps {
  readonly actions: CodeExplorerActions;
}

export function ProblemsPanelSlot({ projectId, actions }: ProblemsPanelSlotProps) {
  const { diagnostics, truncated } = actions.useProjectDiagnostics(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const referencesPanel = actions.useReferencesPanel(projectId);
  const [astRulesOpen, setAstRulesOpen] = useState(false);
  const [aiAssistedRuleIds, setAiAssistedRuleIds] = useState<ReadonlySet<string> | null>(null);
  const pendingFixTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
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
        onSelectDiagnostic={handleSelectDiagnostic}
        onSelectReference={handleSelectReference}
        onRequestAiInlineFix={handleRequestAiInlineFix}
        onOpenAstRules={() => setAstRulesOpen(true)}
      />
      {astRulesOpen && (
        <AstRulesModal projectId={projectId} onClose={() => setAstRulesOpen(false)} />
      )}
    </div>
  );
}
