/**
 * @file 终端面板顶栏（标签页/分屏组切换、新建与 Profile 菜单、分屏/清屏/复制/快捷命令/SSH/全屏操作栏）。
 * @implementation 保持标签滚轮横向滚动与按钮无障碍标签，组合子菜单与插件工具栏插槽。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Fragment, type WheelEvent } from 'react';
import {
  Columns2,
  CopyCheck,
  Eraser,
  Maximize2,
  Minimize2,
  Plus,
  Rows2,
  TerminalSquare,
  X,
} from 'lucide-react';
import type { TerminalRecord } from '@shared/terminal';
import type { TerminalProfile } from '@shared/terminal/profiles';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import { LazyPluginSlotHost } from '@/app/plugins/slots/lazy-plugin-slot-host';
import { useUiTranslation } from '@/i18n';
import type { PanelInstance, PanelViewProps, SessionPanelTarget } from '@/panel-sdk';
import type { ResolvedTerminalGroup } from '../hooks/use-terminal-workspace';
import { TerminalProfileMenu } from '../profile-menu';
import { QuickCommandsMenu } from '../quick-commands-menu';
import { SshHostsMenu } from '../ssh-hosts-menu';
import type { TerminalClientSession } from '../terminal-client';
import { terminalStateKeys } from '../terminal-errors';
import type { TerminalSplitOrientation } from '../terminal-ui-state';
import { TerminalConnectionStatus } from '../terminal-viewport';
import { AppTooltip } from '@components/ui/tooltip';

export interface TerminalHeaderProps {
  readonly panelLayout: PanelViewProps<PanelInstance<'atelier.terminal', SessionPanelTarget>>;
  readonly showCollapseButton?: boolean;
  readonly sessionId: string;
  readonly projectId: string;
  readonly records: readonly TerminalRecord[];
  readonly recordIndexById: ReadonlyMap<string, number>;
  readonly groups: readonly ResolvedTerminalGroup[];
  readonly activeGroup?: ResolvedTerminalGroup;
  readonly selected?: TerminalRecord;
  readonly client?: TerminalClientSession;
  readonly profiles: readonly TerminalProfile[];
  readonly defaultProfileId?: string;
  readonly busy: boolean;
  readonly canCreateNow: boolean;
  readonly canSplitNow: boolean;
  readonly copyOnSelect: boolean;
  readonly fullscreen: boolean;
  readonly fullscreenShortcutLabel: string | null;
  readonly onChoose: (terminal: TerminalRecord) => void;
  readonly onCloseTerminal: (terminal: TerminalRecord) => void;
  readonly onNewTerminal: (profileId?: string) => void;
  readonly onSetDefaultProfile: (profileId: string) => void;
  readonly onRunAction: (action: 'new' | 'clear') => void;
  readonly onSplitTerminal: (orientation: TerminalSplitOrientation) => void;
  readonly onToggleCopyOnSelect: () => void;
  readonly onToggleFullscreen: () => void;
}

export function TerminalHeader({
  panelLayout,
  showCollapseButton,
  sessionId,
  projectId,
  records,
  recordIndexById,
  groups,
  activeGroup,
  selected,
  client,
  profiles,
  defaultProfileId,
  busy,
  canCreateNow,
  canSplitNow,
  copyOnSelect,
  fullscreen,
  fullscreenShortcutLabel,
  onChoose,
  onCloseTerminal,
  onNewTerminal,
  onSetDefaultProfile,
  onRunAction,
  onSplitTerminal,
  onToggleCopyOnSelect,
  onToggleFullscreen,
}: TerminalHeaderProps) {
  const { t } = useUiTranslation('terminal');

  const handleTabsWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  };

  const renderTerminalTab = (terminal: TerminalRecord) => {
    const index = recordIndexById.get(terminal.terminalId) ?? 0;
    const isSelected = selected?.terminalId === terminal.terminalId;
    return (
      <span
        key={terminal.terminalId}
        className="terminal-tab"
        data-selected={isSelected || undefined}
      >
        <AppTooltip
          content={`${t('tab', { number: index + 1 })} · ${t(terminalStateKeys[terminal.state])}`}
        >
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={isSelected}
            onClick={() => onChoose(terminal)}
          >
            <TerminalSquare data-icon="inline-start" aria-hidden="true" />
            {terminal.title || terminal.shellName || t('tab', { number: index + 1 })}
            {terminal.state !== 'running' && (
              <span className="terminal-tab-state">{t(terminalStateKeys[terminal.state])}</span>
            )}
          </Button>
        </AppTooltip>
        <AppTooltip content={t('closeTab', { number: index + 1 })}>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t('closeTab', { number: index + 1 })}
            disabled={busy}
            onClick={() => onCloseTerminal(terminal)}
          >
            <X aria-hidden="true" />
          </Button>
        </AppTooltip>
      </span>
    );
  };

  const fullscreenLabel = fullscreen
    ? fullscreenShortcutLabel
      ? t('fullscreenExit', { shortcut: fullscreenShortcutLabel })
      : t('fullscreenExitNoShortcut')
    : fullscreenShortcutLabel
      ? t('fullscreenEnter', { shortcut: fullscreenShortcutLabel })
      : t('fullscreenEnterNoShortcut');

  return (
    <header className="terminal-heading">
      <div className="terminal-heading-content">
        {records.length > 0 ? (
          <div
            className="terminal-tabs"
            role="group"
            aria-label={t('tabs')}
            onWheel={handleTabsWheel}
          >
            {groups.map((group) => {
              if (group.records.length <= 1) {
                const only = group.records[0];
                return only ? renderTerminalTab(only) : null;
              }
              const isActiveGroup = activeGroup?.id === group.id;
              return (
                <div
                  key={group.id}
                  className="terminal-tab-group"
                  role="group"
                  aria-label={t('splitGroup')}
                  data-active-group={isActiveGroup || undefined}
                >
                  {group.records.map((terminal, idx) => (
                    <Fragment key={terminal.terminalId}>
                      {idx > 0 && <span className="terminal-tab-group-sep" aria-hidden="true" />}
                      {renderTerminalTab(terminal)}
                    </Fragment>
                  ))}
                </div>
              );
            })}
            <AppTooltip content={t('new')}>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('new')}
                disabled={!canCreateNow}
                onClick={() => onRunAction('new')}
              >
                <Plus aria-hidden="true" />
              </Button>
            </AppTooltip>
            <TerminalProfileMenu
              profiles={profiles}
              defaultProfileId={defaultProfileId}
              disabled={!canCreateNow}
              onCreateWithProfile={(profileId) => onNewTerminal(profileId)}
              onSetDefaultProfile={onSetDefaultProfile}
            />
          </div>
        ) : (
          <h2>
            <TerminalSquare aria-hidden="true" />
            {t('title')}
          </h2>
        )}
      </div>
      <div className="terminal-actions">
        {selected && (
          <>
            <AppTooltip content={t('splitRight')}>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('splitRight')}
                disabled={!canSplitNow}
                onClick={() => onSplitTerminal('horizontal')}
              >
                <Columns2 className="size-3.5" aria-hidden="true" />
              </Button>
            </AppTooltip>
            <AppTooltip content={t('splitDown')}>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('splitDown')}
                disabled={!canSplitNow}
                onClick={() => onSplitTerminal('vertical')}
              >
                <Rows2 className="size-3.5" aria-hidden="true" />
              </Button>
            </AppTooltip>
          </>
        )}
        {client && (
          <>
            <AppTooltip content={t('clear')}>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('clear')}
                onClick={() => onRunAction('clear')}
              >
                <Eraser aria-hidden="true" />
              </Button>
            </AppTooltip>
            <TerminalConnectionStatus
              key={`${selected?.runtimeId}:${selected?.terminalId}`}
              client={client}
            />
          </>
        )}
        <AppTooltip content={copyOnSelect ? t('copyOnSelectOn') : t('copyOnSelectOff')}>
          <Button
            type="button"
            size="icon-sm"
            variant={copyOnSelect ? 'secondary' : 'ghost'}
            aria-pressed={copyOnSelect}
            aria-label={copyOnSelect ? t('copyOnSelectOn') : t('copyOnSelectOff')}
            onClick={onToggleCopyOnSelect}
          >
            <CopyCheck className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
        <QuickCommandsMenu
          sessionId={sessionId}
          projectId={projectId}
          client={client}
          shellName={selected?.shellName}
          canCreateNewTab={canCreateNow}
        />
        <SshHostsMenu sessionId={sessionId} projectId={projectId} disabled={!canCreateNow} />
        <LazyPluginSlotHost slotId="terminal-toolbar" projectId={projectId} />
        <AppTooltip content={fullscreenLabel}>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={fullscreenLabel}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
          </Button>
        </AppTooltip>
        {showCollapseButton !== false && (
          <PanelLayoutButtons
            layout={{ ...panelLayout, expandable: false }}
            expandLabel={t('expand')}
            dockLabel={t('dock')}
            collapseLabel={t('hide')}
          />
        )}
      </div>
    </header>
  );
}
