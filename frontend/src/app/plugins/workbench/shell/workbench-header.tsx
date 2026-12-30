/**
 * @file WorkbenchShell 顶部工具栏组件。
 * @implementation 渲染「← 返回对话」上下文胶囊、侧栏开关、项目切换下拉菜单、ide-header-actions 插件槽位以及底栏/Agent 侧栏开关。
 * @updated 2026-12-26T06:58:00-08:00
 */
import type { ComponentType } from 'react';
import {
  ArrowLeft,
  Braces,
  ChevronDown,
  FolderOpen,
  PanelBottom,
  PanelLeft,
  PanelRight,
} from 'lucide-react';
import type { PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import type { RegisteredPluginSlotItem } from '@/app/plugins/host-sdk/slot-registry';
import { openSnippetStudio } from '@/app/editor-extensions/snippet-studio-store';
import { PluginErrorBoundary } from '@/app/plugins/slots/plugin-error-boundary';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
  type WorkbenchNavigationSnapshot,
} from '../workbench-navigation-store';

export interface WorkbenchProjectOption {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

export interface WorkbenchHeaderProps {
  readonly navState: WorkbenchNavigationSnapshot;
  readonly sessionTitle: string;
  readonly aiStatusLabel?: string;
  readonly projectId: string | null;
  readonly projectName?: string;
  readonly projects?: readonly WorkbenchProjectOption[];
  readonly onSelectProject?: (projectId: string) => void;
  readonly onReturnToChat: () => void;
  readonly headerActionItems: readonly RegisteredPluginSlotItem[];
  readonly hasAgentSidebar: boolean;
  readonly onDisablePlugin: (pluginId: string) => void;
}

export function WorkbenchHeader({
  navState,
  sessionTitle,
  aiStatusLabel,
  projectId,
  projectName,
  projects,
  onSelectProject,
  onReturnToChat,
  headerActionItems,
  hasAgentSidebar,
  onDisablePlugin,
}: WorkbenchHeaderProps) {
  const { t } = useUiTranslation('plugins');
  const { t: tWorkbench } = useUiTranslation('workbench');

  return (
    <header className="wb-header">
      <div className="wb-header-left">
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="wb-return-capsule"
          aria-label={t('workbench.returnToChatAria', { title: sessionTitle })}
          title={t('workbench.returnToChatAria', { title: sessionTitle })}
          onClick={onReturnToChat}
        >
          <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="wb-return-label">{t('workbench.returnToChat')}</span>
          <span className="wb-return-sep" aria-hidden="true">
            ·
          </span>
          <span className="wb-return-session">{sessionTitle}</span>
          {navState.backgroundAiState !== 'idle' ? (
            <span
              className="wb-ai-dot"
              data-ai-state={navState.backgroundAiState}
              role="status"
              aria-label={aiStatusLabel}
              title={aiStatusLabel}
            />
          ) : null}
          <kbd className="wb-kbd-hint" aria-hidden="true">
            {t('workbench.shortcutToggle')}
          </kbd>
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant={navState.sidebarOpen ? 'secondary' : 'ghost'}
          aria-label={t('workbench.toggleSidebar')}
          aria-pressed={navState.sidebarOpen}
          title={t('workbench.toggleSidebar')}
          onClick={() => workbenchNavigationStore.toggleSidebar()}
        >
          <PanelLeft className="size-3.5" aria-hidden="true" />
        </Button>
        {projectName ? (
          projects && projects.length > 1 && onSelectProject ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="wb-project-pill wb-project-pill--interactive"
                  title={`${projectName} — ${t('workbench.switchProject')}`}
                  aria-label={t('workbench.switchProjectMenu')}
                >
                  <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{projectName}</span>
                  <ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuRadioGroup
                  value={projectId ?? ''}
                  onValueChange={(nextProjectId) => {
                    if (nextProjectId && nextProjectId !== projectId) {
                      onSelectProject(nextProjectId);
                    }
                  }}
                >
                  {projects.map((item) => (
                    <DropdownMenuRadioItem
                      key={item.id}
                      value={item.id}
                      className="flex flex-col items-start gap-0.5 py-1.5"
                    >
                      <span className="max-w-full truncate font-medium">{item.name}</span>
                      <span className="max-w-full truncate text-2xs text-muted-foreground">
                        {item.path}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="wb-project-pill" title={projectName}>
              <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{projectName}</span>
            </span>
          )
        ) : null}
      </div>
      <div className="wb-header-right">
        {headerActionItems.length > 0 ? (
          <div className="wb-header-slot-items" data-plugin-slot="ide-header-actions">
            {headerActionItems.map((item) => {
              const key = buildSlotItemKey(item.pluginId, item.id);
              const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
              const mountKey = item.projectScoped ? `${key}:${projectId ?? 'global'}` : key;
              return (
                <PluginErrorBoundary
                  key={mountKey}
                  pluginId={item.pluginId}
                  compact={true}
                  onDisablePlugin={onDisablePlugin}
                >
                  <Contribution
                    pluginId={item.pluginId}
                    slotId="ide-header-actions"
                    contributionId={item.id}
                    projectId={projectId}
                  />
                </PluginErrorBoundary>
              );
            })}
          </div>
        ) : null}
        <AppTooltip content={tWorkbench('snippetStudio.openAction')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={tWorkbench('snippetStudio.openAction')}
            onClick={() => openSnippetStudio({ projectId })}
          >
            <Braces className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
        <Button
          type="button"
          size="icon-xs"
          variant={navState.bottomPanelOpen ? 'secondary' : 'ghost'}
          aria-label={t('workbench.toggleBottomPanel')}
          aria-pressed={navState.bottomPanelOpen}
          title={t('workbench.toggleBottomPanel')}
          onClick={() => workbenchNavigationStore.toggleBottomPanel()}
        >
          <PanelBottom className="size-3.5" aria-hidden="true" />
        </Button>
        {hasAgentSidebar ? (
          <Button
            type="button"
            size="icon-xs"
            variant={navState.agentSidebarOpen ? 'secondary' : 'ghost'}
            className="wb-header-agent-btn"
            aria-label={t('workbench.toggleAgentSidebar')}
            aria-pressed={navState.agentSidebarOpen}
            title={t('workbench.toggleAgentSidebar')}
            onClick={() => workbenchNavigationStore.toggleAgentSidebar()}
          >
            <PanelRight className="size-3.5" aria-hidden="true" />
            {!navState.agentSidebarOpen && navState.backgroundAiState !== 'idle' ? (
              <span
                className="wb-header-agent-dot wb-ai-dot"
                data-ai-state={navState.backgroundAiState}
                aria-hidden="true"
              />
            ) : null}
          </Button>
        ) : null}
      </div>
    </header>
  );
}
