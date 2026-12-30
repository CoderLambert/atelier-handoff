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
import {
  openSnippetStudio,
  prefetchSnippetStudio,
} from '@/app/editor-extensions/snippet-studio-store';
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
        <AppTooltip
          content={t('workbench.returnToChatAria', { title: sessionTitle })}
          side="bottom"
        >
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="wb-return-capsule"
            aria-label={t('workbench.returnToChatAria', { title: sessionTitle })}

            onClick={onReturnToChat}
          >
            <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="wb-return-label">{t('workbench.returnToChat')}</span>
            <span className="wb-return-sep" aria-hidden="true">
              ·
            </span>
            <span className="wb-return-session">{sessionTitle}</span>
            {navState.backgroundAiState !== 'idle' ? (
              <AppTooltip content={aiStatusLabel} side="bottom">
                <span
                  className="wb-ai-dot"
                  data-ai-state={navState.backgroundAiState}
                  role="status"
                  aria-label={aiStatusLabel}
                />
              </AppTooltip>
            ) : null}
            <kbd className="wb-kbd-hint" aria-hidden="true">
              {t('workbench.shortcutToggle')}
            </kbd>
          </Button>
        </AppTooltip>
        <AppTooltip content={t('workbench.toggleSidebar')} side="bottom">
          <Button
            type="button"
            size="icon-xs"
            variant={navState.sidebarOpen ? 'secondary' : 'ghost'}
            aria-label={t('workbench.toggleSidebar')}
            aria-pressed={navState.sidebarOpen}

            onClick={() => workbenchNavigationStore.toggleSidebar()}
          >
            <PanelLeft className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
        {projectName ? (
          projects && projects.length > 1 && onSelectProject ? (
            <DropdownMenu>
              <AppTooltip
                content={`${projectName} — ${t('workbench.switchProject')}`}
                side="bottom"
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="wb-project-pill wb-project-pill--interactive"

                    aria-label={t('workbench.switchProjectMenu')}
                  >
                    <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{projectName}</span>
                    <ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
              </AppTooltip>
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
            <AppTooltip content={projectName} side="bottom">
              <span className="wb-project-pill">
                <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{projectName}</span>
              </span>
            </AppTooltip>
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
        <AppTooltip content={tWorkbench('snippetStudio.openAction')} side="bottom">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={tWorkbench('snippetStudio.openAction')}
            onMouseEnter={prefetchSnippetStudio}
            onFocus={prefetchSnippetStudio}
            onClick={() => openSnippetStudio({ projectId })}
          >
            <Braces className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
        <AppTooltip content={t('workbench.toggleBottomPanel')} side="bottom">
          <Button
            type="button"
            size="icon-xs"
            variant={navState.bottomPanelOpen ? 'secondary' : 'ghost'}
            aria-label={t('workbench.toggleBottomPanel')}
            aria-pressed={navState.bottomPanelOpen}

            onClick={() => workbenchNavigationStore.toggleBottomPanel()}
          >
            <PanelBottom className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
        {hasAgentSidebar ? (
          <AppTooltip content={t('workbench.toggleAgentSidebar')} side="bottom">
            <Button
              type="button"
              size="icon-xs"
              variant={navState.agentSidebarOpen ? 'secondary' : 'ghost'}
              className="wb-header-agent-btn"
              aria-label={t('workbench.toggleAgentSidebar')}
              aria-pressed={navState.agentSidebarOpen}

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
          </AppTooltip>
        ) : null}
      </div>
    </header>
  );
}
