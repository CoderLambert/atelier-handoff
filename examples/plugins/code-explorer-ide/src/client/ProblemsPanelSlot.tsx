/**
 * @file 宿主工作台底部面板（ide-bottom-panel）的 Problems & References 槽位视图。
 * @implementation 消费项目级共享诊断、多标签编辑器内容与引用结果 Store，以 embedded 模式复用 ProblemsDrawer，零外部冗余边框与自绘关闭壳。
 * @updated 2026-12-20T20:28:00-08:00
 */
import { useCallback, useMemo } from 'react';
import type { LspDiagnostic, LspLocation, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { ProblemsDrawer } from './ProblemsDrawer';
import { PLUGIN_ID, type CodeExplorerActions } from './types';

export interface ProblemsPanelSlotProps extends PluginSlotRenderProps {
  readonly actions: CodeExplorerActions;
}

export function ProblemsPanelSlot({ projectId, actions }: ProblemsPanelSlotProps) {
  const { diagnostics, truncated } = actions.useProjectDiagnostics(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const referencesPanel = actions.useReferencesPanel(projectId);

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
        onSelectDiagnostic={handleSelectDiagnostic}
        onSelectReference={handleSelectReference}
      />
    </div>
  );
}
