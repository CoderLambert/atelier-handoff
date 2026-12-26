/**
 * @file 终端面板顶栏（标签页/分屏组切换、新建与 Profile 菜单、分屏/清屏/复制/快捷命令/SSH/全屏操作栏）。
 * @implementation 保持标签滚轮横向滚动与按钮无障碍标签，组合子菜单与插件工具栏插槽。
 * @updated 2026-12-26T06:44:00-08:00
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
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={isSelected}
          title={`${t('tab', { number: index + 1 })} · ${t(terminalStateKeys[terminal.state])}`}
          onClick={() => onChoose(terminal)}
        >
          <TerminalSquare data-icon="inline-start" aria-hidden="true" />
          {terminal.title || terminal.shellName || t('tab', { number: index + 1 })}
          {terminal.state !== 'running' && (
            <span className="terminal-tab-state">{t(terminalStateKeys[terminal.state])}</span>
          )}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t('closeTab', { number: index + 1 })}
          title={t('closeTab', { number: index + 1 })}
          disabled={busy}
          onClick={() => onCloseTerminal(terminal)}
        >
          <X aria-hidden="true" />
        </Button>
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
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('new')}
              title={t('new')}
              disabled={!canCreateNow}
              onClick={() => onRunAction('new')}
            >
              <Plus aria-hidden="true" />
            </Button>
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
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('splitRight')}
              title={t('splitRight')}
              disabled={!canSplitNow}
              onClick={() => onSplitTerminal('horizontal')}
            >
              <Columns2 className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('splitDown')}
              title={t('splitDown')}
              disabled={!canSplitNow}
              onClick={() => onSplitTerminal('vertical')}
            >
              <Rows2 className="size-3.5" aria-hidden="true" />
            </Button>
          </>
        )}
        {client && (
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('clear')}
              title={t('clear')}
              onClick={() => onRunAction('clear')}
            >
              <Eraser aria-hidden="true" />
            </Button>
            <TerminalConnectionStatus
              key={`${selected?.runtimeId}:${selected?.terminalId}`}
              client={client}
            />
          </>
        )}
        <Button
          type="button"
          size="icon-sm"
          variant={copyOnSelect ? 'secondary' : 'ghost'}
          aria-pressed={copyOnSelect}
          aria-label={copyOnSelect ? t('copyOnSelectOn') : t('copyOnSelectOff')}
          title={copyOnSelect ? t('copyOnSelectOn') : t('copyOnSelectOff')}
          onClick={onToggleCopyOnSelect}
        >
          <CopyCheck className="size-3.5" aria-hidden="true" />
        </Button>
        <QuickCommandsMenu
          sessionId={sessionId}
          projectId={projectId}
          client={client}
          shellName={selected?.shellName}
          canCreateNewTab={canCreateNow}
        />
        <SshHostsMenu sessionId={sessionId} projectId={projectId} disabled={!canCreateNow} />
        <LazyPluginSlotHost slotId="terminal-toolbar" projectId={projectId} />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={fullscreenLabel}
          title={fullscreenLabel}
          onClick={onToggleFullscreen}
        >
          {fullscreen ? (
            <Minimize2 className="size-3.5" aria-hidden="true" />
          ) : (
            <Maximize2 className="size-3.5" aria-hidden="true" />
          )}
        </Button>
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
