/**
 * @file 在终端工具栏提供快捷命令与脚本库（Quick Commands & Scripts）下拉面板。
 * @implementation 编排 Popover、参数填写、分组列表、编辑弹窗与二次确认弹窗，将具体视图委托给 quick-commands/ 子组件。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import {
  detectShellKindFromName,
  filterQuickCommands,
  type QuickCommandMode,
  type QuickCommandScope,
  type TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { workbenchPluginBridge } from '@/app/plugins/host-sdk/workbench-bridge';
import { workbenchTerminalRunBus } from '@/app/plugins/host-sdk/terminal-run-bus';
import { useUiTranslation } from '@/i18n';
import { useDeleteQuickCommand } from '@/use-query/terminal/use-delete-quick-command';
import { usePrepareQuickCommandRun } from '@/use-query/terminal/use-prepare-quick-command-run';
import { useMigrateQuickCommands } from '@/use-query/terminal/use-migrate-quick-commands';
import { useQuickCommands } from '@/use-query/terminal/use-quick-commands';
import { QuickCommandsDialog } from './quick-commands-dialog';
import {
  GROUP_ORDER,
  QuickCommandListView,
  type ScopeFilter,
} from './quick-commands/command-list-view';
import {
  QuickCommandConfirmDialog,
  type PendingConfirm,
} from './quick-commands/confirm-run-dialog';
import {
  QuickCommandParamFillForm,
  type FillingParamsState,
} from './quick-commands/param-fill-form';
import type { TerminalClientSession } from './terminal-client';
import { AppTooltip } from '@components/ui/tooltip';

export interface QuickCommandsMenuProps {
  readonly sessionId: string;
  readonly projectId: string;
  readonly client?: TerminalClientSession;
  readonly shellName?: string;
  readonly canCreateNewTab: boolean;
}

export function QuickCommandsMenu({
  sessionId,
  projectId,
  client,
  shellName,
  canCreateNewTab,
}: QuickCommandsMenuProps) {
  const { t } = useUiTranslation('terminal');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TerminalQuickCommandWithBody | null>(null);
  const [fillingParams, setFillingParams] = useState<FillingParamsState | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [runError, setRunError] = useState<string>();

  useMigrateQuickCommands(projectId || null, open || dialogOpen);
  const listQuery = useQuickCommands(projectId || null, open || dialogOpen);
  const deleteMutation = useDeleteQuickCommand(projectId || null);
  const prepareMutation = usePrepareQuickCommandRun(projectId || null);

  const visibleCommands = useMemo(
    () => (listQuery.data?.commands ?? []).filter((item) => !item.hidden),
    [listQuery.data?.commands],
  );

  const filtered = useMemo(
    () =>
      filterQuickCommands(visibleCommands, query, scopeFilter === 'all' ? undefined : scopeFilter),
    [visibleCommands, query, scopeFilter],
  );

  const grouped = useMemo(() => {
    const groups: Array<{ scope: QuickCommandScope; items: TerminalQuickCommandWithBody[] }> = [];
    for (const scope of GROUP_ORDER) {
      const items = filtered.filter((item) => item.scope === scope);
      if (items.length > 0) groups.push({ scope, items });
    }
    return groups;
  }, [filtered]);

  const scopeLabel = (scope: ScopeFilter): string => {
    if (scope === 'project') return t('quickCommands.scopeProject');
    if (scope === 'global') return t('quickCommands.scopeGlobal');
    if (scope === 'builtin') return t('quickCommands.scopeBuiltin');
    return t('quickCommands.scopeAll');
  };

  const dispatchCommandLine = (label: string, commandLine: string, mode: QuickCommandMode) => {
    setOpen(false);
    setFillingParams(null);
    if (mode === 'insert') {
      if (client?.writeInput(commandLine)) {
        client.focus();
      }
      return;
    }
    if (mode === 'run' && client?.writeInput(`${commandLine}\r`)) {
      client.focus();
      return;
    }
    if (!canCreateNewTab) return;
    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    void workbenchTerminalRunBus.enqueue({
      requestId,
      pluginId: 'atelier.terminal',
      sessionId,
      projectId,
      request: {
        command: commandLine,
        title: label,
        reuseByTitle: false,
        focus: true,
      },
    });
  };

  const prepareAndRun = async (
    item: TerminalQuickCommandWithBody,
    mode: QuickCommandMode,
    params?: Record<string, string>,
  ) => {
    setRunError(undefined);
    try {
      const prepared = await prepareMutation.mutateAsync({
        id: item.id,
        ...(params ? { params } : {}),
        shellKind: detectShellKindFromName(shellName),
      });
      if (prepared.requiresConfirm && mode !== 'insert') {
        setOpen(false);
        setFillingParams(null);
        setPendingConfirm({ prepared, mode });
        return;
      }
      dispatchCommandLine(prepared.label, prepared.commandLine, mode);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : t('quickCommands.loadFailed'));
    }
  };

  const handleTriggerItem = (item: TerminalQuickCommandWithBody, mode: QuickCommandMode) => {
    setRunError(undefined);
    if (item.params && item.params.length > 0) {
      const initialValues: Record<string, string> = {};
      for (const param of item.params) {
        initialValues[param.name] = param.default ?? '';
      }
      setFillingParams({ item, mode, values: initialValues });
      return;
    }
    void prepareAndRun(item, mode);
  };

  const handleSubmitParams = () => {
    if (!fillingParams) return;
    for (const param of fillingParams.item.params ?? []) {
      const value = fillingParams.values[param.name] ?? '';
      if (param.required && value.trim() === '') {
        setFillingParams({
          ...fillingParams,
          error: t('quickCommands.paramMissing', { label: param.label }),
        });
        return;
      }
    }
    void prepareAndRun(fillingParams.item, fillingParams.mode, fillingParams.values);
  };

  const handleAskAiGenerate = () => {
    void workbenchPluginBridge.insertToComposer({
      text: t('quickCommands.aiGeneratePrompt'),
      mode: 'append',
      focus: true,
    });
    setOpen(false);
  };

  const handleAskAiOptimize = (item: TerminalQuickCommandWithBody) => {
    const contextPaths =
      item.scope === 'project' && item.scriptPath
        ? [`.atelier/commands/${item.scriptPath}`]
        : undefined;
    void workbenchPluginBridge.insertToComposer({
      text: t('quickCommands.aiOptimizePrompt', {
        label: item.label,
        id: item.id,
        scope: item.scope,
        source: item.scriptPath ?? item.command ?? '',
      }),
      ...(contextPaths ? { contextPaths } : {}),
      mode: 'append',
      focus: true,
    });
    setOpen(false);
  };

  const handleOpenInEditor = (item: TerminalQuickCommandWithBody) => {
    if (item.scope !== 'project' || !item.scriptPath) return;
    void workbenchPluginBridge.openFilePreview({
      path: `.atelier/commands/${item.scriptPath}`,
    });
    setOpen(false);
  };

  const handleDeleteItem = (item: TerminalQuickCommandWithBody) => {
    setRunError(undefined);
    deleteMutation.mutate(
      { id: item.id, scope: item.scope },
      {
        onError: (err) =>
          setRunError(err instanceof Error ? err.message : t('quickCommands.loadFailed')),
      },
    );
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setFillingParams(null);
            setRunError(undefined);
          }
        }}
      >
        <PopoverTrigger asChild>
          <AppTooltip content={t('quickCommands.open')}>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t('quickCommands.open')}
            >
              <Zap className="size-3.5" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-96 p-2">
          {fillingParams ? (
            <QuickCommandParamFillForm
              state={fillingParams}
              pending={prepareMutation.isPending}
              onBack={() => setFillingParams(null)}
              onChangeValue={(paramName, value) =>
                setFillingParams({
                  ...fillingParams,
                  error: undefined,
                  values: { ...fillingParams.values, [paramName]: value },
                })
              }
              onSubmit={handleSubmitParams}
            />
          ) : (
            <QuickCommandListView
              query={query}
              onQueryChange={setQuery}
              scopeFilter={scopeFilter}
              onScopeFilterChange={setScopeFilter}
              scopeLabel={scopeLabel}
              grouped={grouped}
              filteredCount={filtered.length}
              isLoading={listQuery.isLoading}
              isError={listQuery.isError}
              runError={runError}
              hasClient={Boolean(client)}
              canCreateNewTab={canCreateNewTab}
              deleting={deleteMutation.isPending}
              onAskAiGenerate={handleAskAiGenerate}
              onOpenCreateDialog={() => {
                setEditingItem(null);
                setOpen(false);
                setDialogOpen(true);
              }}
              onTriggerItem={handleTriggerItem}
              onEditItem={(item) => {
                setEditingItem(item);
                setOpen(false);
                setDialogOpen(true);
              }}
              onAskAiOptimize={handleAskAiOptimize}
              onOpenInEditor={handleOpenInEditor}
              onDeleteItem={handleDeleteItem}
            />
          )}
        </PopoverContent>
      </Popover>

      <QuickCommandsDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId || null}
        editingItem={editingItem}
      />

      <QuickCommandConfirmDialog
        pendingConfirm={pendingConfirm}
        scopeLabel={scopeLabel}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={({ prepared, mode }) => {
          setPendingConfirm(null);
          dispatchCommandLine(prepared.label, prepared.commandLine, mode);
        }}
      />
    </>
  );
}
