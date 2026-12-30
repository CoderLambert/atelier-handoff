/**
 * @file Code Explorer IDE 工作区双引擎（文本 / AST 结构）全局搜索与安全替换视图（同时适配 ide-sidebar 与 ide-main 槽位）。
 * @implementation 薄协调层：复用 useWorkspaceSearchController、WorkspaceSearchForm、结果树与 AST 规则弹框，保持全部既有导出与交互行为不变。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { AstRulesModal } from './ast-rules/AstRulesModal';
import {
  AstEmptyPresetsView,
  SaveAsAstRuleButton,
  SearchEngineSwitch,
} from './search/AstSearchControls';
import { buildAstRuleDraftFromSearch } from './search/ast-search-helpers';
import { ReplaceAllConfirmBanner } from './search/ReplaceAllConfirmBanner';
import { SearchResultsTree } from './search/SearchResultsTree';
import { PLUGIN_ID, type CodeExplorerActions } from './types';
import { WorkspaceSearchForm } from './workspace-search/WorkspaceSearchForm';
import { useWorkspaceSearchController } from './workspace-search/useWorkspaceSearchController';

export interface WorkspaceSearchSurfaceProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly variant?: 'sidebar' | 'surface';
}

export function WorkspaceSearchSurface({
  projectId,
  sdk,
  actions,
  variant = 'surface',
}: WorkspaceSearchSurfaceProps) {
  const ctrl = useWorkspaceSearchController({ projectId, sdk, actions });
  const { t, searchPanel } = ctrl;

  return (
    <div
      data-plugin-id={PLUGIN_ID}
      className={variant === 'sidebar' ? 'ce-surface ce-surface--sidebar-search' : 'ce-surface'}
    >
      <SearchEngineSwitch engine={ctrl.engine} onChange={ctrl.handleSwitchEngine} />

      <WorkspaceSearchForm
        isAstEngine={ctrl.isAstEngine}
        query={ctrl.query}
        replaceQuery={ctrl.replaceQuery}
        showReplace={ctrl.showReplace}
        showFilters={ctrl.showFilters}
        astLanguage={ctrl.astLanguage}
        astLanguageAuto={ctrl.astLanguageAuto}
        astDeleteMatch={ctrl.astDeleteMatch}
        caseSensitive={ctrl.caseSensitive}
        wholeWord={ctrl.wholeWord}
        useRegex={ctrl.useRegex}
        includePattern={ctrl.includePattern}
        excludePattern={ctrl.excludePattern}
        hasActiveFilters={ctrl.hasActiveFilters}
        showRegexMisuseHint={ctrl.showRegexMisuseHint}
        loading={ctrl.loading}
        replacing={ctrl.replacing}
        isResultStale={ctrl.isResultStale}
        groupedCount={ctrl.grouped.length}
        activeMatchIndex={ctrl.activeMatchIndex}
        searchInputRef={ctrl.searchInputRef}
        replaceInputRef={ctrl.replaceInputRef}
        onSubmit={ctrl.runSearch}
        onToggleReplace={() => {
          searchPanel.setShowReplace(!ctrl.showReplace);
          ctrl.setPendingReplaceAll(null);
        }}
        onQueryChange={(val) => {
          ctrl.setActiveMatchIndex(-1);
          searchPanel.setQuery(val);
        }}
        onClearQuery={() => {
          ctrl.setActiveMatchIndex(-1);
          ctrl.setPendingReplaceAll(null);
          ctrl.setReplaceSummary('');
          searchPanel.setQuery('');
          ctrl.searchInputRef.current?.focus();
        }}
        onSearchKeyDown={(e) => ctrl.handleSearchKeyDown(e, true)}
        onReplaceQueryChange={(val) => {
          if (ctrl.astDeleteMatch) searchPanel.setAstDeleteMatch(false);
          searchPanel.setReplaceQuery(val);
        }}
        onClearReplaceQuery={() => {
          searchPanel.setReplaceQuery('');
          ctrl.replaceInputRef.current?.focus();
        }}
        onToggleAstDeleteMatch={() => searchPanel.setAstDeleteMatch(!ctrl.astDeleteMatch)}
        onRequestReplaceAll={ctrl.handleRequestReplaceAll}
        onSwitchToRegex={() =>
          ctrl.handleSwitchEngine('text', { carryQuery: ctrl.query, enableRegex: true })
        }
        onAstLanguageChange={(lang) => searchPanel.setAstLanguage(lang, false)}
        onToggleCase={() => searchPanel.setCaseSensitive(!ctrl.caseSensitive)}
        onToggleWholeWord={() => searchPanel.setWholeWord(!ctrl.wholeWord)}
        onToggleRegex={() => searchPanel.setUseRegex(!ctrl.useRegex)}
        onToggleFilters={() => searchPanel.setShowFilters(!ctrl.showFilters)}
        onApplyAstPreset={ctrl.handleApplyAstPreset}
        onIncludeChange={searchPanel.setIncludePattern}
        onExcludeChange={searchPanel.setExcludePattern}
      />

      {ctrl.pendingReplaceAll && (
        <ReplaceAllConfirmBanner
          pending={ctrl.pendingReplaceAll}
          replacing={ctrl.replacing}
          cancelRef={ctrl.confirmCancelRef}
          onCancel={() => ctrl.setPendingReplaceAll(null)}
          onConfirm={() => {
            if (!ctrl.pendingReplaceAll) return;
            void ctrl.performReplace({
              paths: ctrl.pendingReplaceAll.eligiblePaths,
              skipPaths: ctrl.pendingReplaceAll.dirtyPaths,
            });
          }}
        />
      )}

      {ctrl.error && (
        <div className="ce-error" role="alert">
          {ctrl.error}
        </div>
      )}

      {ctrl.replaceSummary && !ctrl.error && (
        <div className="ce-search-replace-status" role="status">
          {ctrl.replaceSummary}
        </div>
      )}

      {ctrl.isAstEngine && ctrl.result?.binaryUnavailable && (
        <div className="ce-ast-inline-hint" role="status">
          <span className="ce-ast-inline-hint-text">{t('search.astBinaryUnavailable')}</span>
        </div>
      )}

      <div className="ce-search-summary ce-search-summary--with-actions">
        <span>
          {ctrl.result
            ? `${t('search.summary', {
                matches: ctrl.totalMatches,
                files: ctrl.grouped.length,
                scanned: ctrl.result.scannedFiles || 0,
              })}${ctrl.result.truncated ? t('search.summaryCapped') : ''}${ctrl.isResultStale ? t('search.summaryStale') : ''}`
            : t('search.tip')}
        </span>
        {ctrl.isAstEngine && (
          <SaveAsAstRuleButton
            disabled={!ctrl.query.trim() || !projectId}
            onClick={() => ctrl.setAstRuleModalOpen(true)}
          />
        )}
      </div>

      {ctrl.isAstEngine && !ctrl.query.trim() && !ctrl.result && !ctrl.loading && !ctrl.error ? (
        <AstEmptyPresetsView
          language={ctrl.astLanguage}
          onApplyPreset={ctrl.handleApplyAstPreset}
        />
      ) : (
        <SearchResultsTree
          resultsRef={ctrl.resultsRef}
          grouped={ctrl.grouped}
          dirtyTabSet={ctrl.dirtyTabSet}
          flatMatchIndexByKey={ctrl.flatMatchIndexByKey}
          activeMatchIndex={ctrl.activeMatchIndex}
          showReplace={ctrl.showReplace}
          replaceQuery={ctrl.replaceQuery}
          caseSensitive={ctrl.caseSensitive}
          isAstEngine={ctrl.isAstEngine}
          replacing={ctrl.replacing}
          isResultStale={ctrl.isResultStale}
          onKeyDown={(e) => ctrl.handleSearchKeyDown(e, false)}
          onHoverMatch={ctrl.setActiveMatchIndex}
          onOpenMatch={(m, flatIdx) => {
            if (flatIdx >= 0) ctrl.setActiveMatchIndex(flatIdx);
            actions.openFileSurface(m.path, m.line, m.column, projectId);
          }}
          onReplaceFile={ctrl.handleReplaceSingleFile}
          onReplaceMatch={ctrl.handleReplaceSingleMatch}
        />
      )}

      {ctrl.astRuleModalOpen && (
        <AstRulesModal
          projectId={projectId}
          initialTab="builder"
          initialDraft={buildAstRuleDraftFromSearch({
            pattern: ctrl.query,
            replaceQuery: ctrl.replaceQuery,
            language: ctrl.astLanguage,
            deleteMatch: ctrl.astDeleteMatch,
            firstMatch: ctrl.firstMatchedItem,
          })}
          onClose={() => ctrl.setAstRuleModalOpen(false)}
        />
      )}
    </div>
  );
}
