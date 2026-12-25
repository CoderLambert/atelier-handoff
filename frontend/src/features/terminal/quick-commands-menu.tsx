/**
 * @file 在终端工具栏提供快捷命令与脚本库（Quick Commands & Scripts）下拉面板。
 * @implementation 复用 @components/ui/* 原语（Popover、Dialog、Input、Button、Badge），对接服务端双层文件系统存储与一键 AI 生成/优化，支持作用域筛选标签、悬停浮层操作栏、内联 {{param}} 参数填写与项目/破坏性命令执行前二次确认弹窗。
 * @updated 2026-12-25T20:35:00+08:00
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  CornerDownLeft,
  FileCode2,
  Pencil,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  SquarePlus,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  detectShellKindFromName,
  filterQuickCommands,
  type QuickCommandMode,
  type QuickCommandPrepareRunResponse,
  type QuickCommandScope,
  type TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { workbenchPluginBridge } from '@/app/plugins/host-sdk/workbench-bridge';
import { workbenchTerminalRunBus } from '@/app/plugins/host-sdk/terminal-run-bus';
import { useUiTranslation } from '@/i18n';
import { useDeleteQuickCommand } from '@/use-query/terminal/use-delete-quick-command';
import { usePrepareQuickCommandRun } from '@/use-query/terminal/use-prepare-quick-command-run';
import { useMigrateQuickCommands } from '@/use-query/terminal/use-migrate-quick-commands';
import { useQuickCommands } from '@/use-query/terminal/use-quick-commands';
import { QuickCommandsDialog } from './quick-commands-dialog';
import type { TerminalClientSession } from './terminal-client';

type ScopeFilter = 'all' | QuickCommandScope;

const SCOPE_FILTERS: readonly ScopeFilter[] = ['all', 'project', 'global', 'builtin'];
const GROUP_ORDER: readonly QuickCommandScope[] = ['project', 'global', 'builtin'];

export interface QuickCommandsMenuProps {
  readonly sessionId: string;
  readonly projectId: string;
  readonly client?: TerminalClientSession;
  readonly shellName?: string;
  readonly canCreateNewTab: boolean;
}

interface PendingConfirm {
  readonly prepared: QuickCommandPrepareRunResponse;
  readonly mode: QuickCommandMode;
}

interface FillingParamsState {
  readonly item: TerminalQuickCommandWithBody;
  readonly mode: QuickCommandMode;
  readonly values: Record<string, string>;
  readonly error?: string;
}

export function QuickCommandsMenu({
  sessionId,
  projectId,
  client,
  shellName,
  canCreateNewTab,
}: QuickCommandsMenuProps) {
  const scopeTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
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

  const handleScopeTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | undefined;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % SCOPE_FILTERS.length;
    else if (event.key === 'ArrowLeft')
      nextIdx = (idx - 1 + SCOPE_FILTERS.length) % SCOPE_FILTERS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = SCOPE_FILTERS.length - 1;
    if (nextIdx === undefined) return;
    event.preventDefault();
    const target = SCOPE_FILTERS[nextIdx];
    if (target) {
      setScopeFilter(target);
      scopeTabRefs.current[nextIdx]?.focus();
    }
  };

  const openCreateDialog = () => {
    setEditingItem(null);
    setOpen(false);
    setDialogOpen(true);
  };

  const openEditDialog = (item: TerminalQuickCommandWithBody) => {
    setEditingItem(item);
    setOpen(false);
    setDialogOpen(true);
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
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t('quickCommands.open')}
            title={t('quickCommands.open')}
          >
            <Zap className="size-3.5" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-96 p-2">
          {fillingParams ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('quickCommands.fillParamsBack')}
                  title={t('quickCommands.fillParamsBack')}
                  onClick={() => setFillingParams(null)}
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                </Button>
                <span className="min-w-0 flex-1 truncate text-xs font-medium">
                  {t('quickCommands.fillParamsTitle', { label: fillingParams.item.label })}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {(fillingParams.item.params ?? []).map((param) => (
                  <label key={param.name} className="flex flex-col gap-1">
                    <span className="flex items-center gap-1 text-xs text-foreground">
                      <span>{param.label}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {param.name}
                      </span>
                      {param.required && (
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                          {t('quickCommands.paramRequired')}
                        </Badge>
                      )}
                    </span>
                    <Input
                      value={fillingParams.values[param.name] ?? ''}
                      onChange={(event) =>
                        setFillingParams({
                          ...fillingParams,
                          error: undefined,
                          values: { ...fillingParams.values, [param.name]: event.target.value },
                        })
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          handleSubmitParams();
                        }
                      }}
                      placeholder={param.default ?? param.name}
                      className="h-7 font-mono text-xs"
                    />
                  </label>
                ))}
              </div>

              {fillingParams.error && (
                <p role="alert" className="text-[11px] text-destructive">
                  {fillingParams.error}
                </p>
              )}

              <div className="flex justify-end gap-1.5 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setFillingParams(null)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  disabled={prepareMutation.isPending}
                  onClick={handleSubmitParams}
                >
                  <Play className="size-3" aria-hidden="true" />
                  <span>{t('quickCommands.runNow')}</span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center gap-1.5">
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('quickCommands.searchPlaceholder')}
                  aria-label={t('quickCommands.searchPlaceholder')}
                  className="h-8 flex-1 text-xs"
                />
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  aria-label={t('quickCommands.aiGenerateTooltip')}
                  title={t('quickCommands.aiGenerateTooltip')}
                  onClick={handleAskAiGenerate}
                >
                  <Sparkles className="size-3" aria-hidden="true" />
                  <span>{t('quickCommands.aiGenerate')}</span>
                </Button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('quickCommands.create')}
                  title={t('quickCommands.create')}
                  onClick={openCreateDialog}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </Button>
              </div>

              <div
                role="tablist"
                aria-label={t('quickCommands.scopeLabel')}
                className="mb-2 flex items-center gap-1 rounded-md bg-muted/40 p-0.5"
              >
                {SCOPE_FILTERS.map((scope, idx) => {
                  const active = scopeFilter === scope;
                  return (
                    <button
                      key={scope}
                      ref={(el) => {
                        scopeTabRefs.current[idx] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setScopeFilter(scope)}
                      onKeyDown={(event) => handleScopeTabKeyDown(event, idx)}
                      className={`flex-1 rounded-sm px-2 py-1 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none ${
                        active
                          ? 'bg-card font-medium text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {scopeLabel(scope)}
                    </button>
                  );
                })}
              </div>

              {runError && (
                <p role="alert" className="mb-1.5 px-1 text-[11px] text-destructive">
                  {runError}
                </p>
              )}

              <div className="max-h-72 overflow-y-auto">
                {listQuery.isLoading ? (
                  <p className="px-2 py-4 text-xs text-muted-foreground">
                    {t('quickCommands.loading')}
                  </p>
                ) : listQuery.isError ? (
                  <p className="px-2 py-4 text-xs text-destructive">
                    {t('quickCommands.loadFailed')}
                  </p>
                ) : filtered.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-muted-foreground">
                    {t('quickCommands.noMatches')}
                  </p>
                ) : (
                  <div
                    className="flex flex-col gap-2"
                    role="list"
                    aria-label={t('quickCommands.listLabel')}
                  >
                    {grouped.map((group) => (
                      <div key={group.scope} className="flex flex-col gap-0.5">
                        {scopeFilter === 'all' && (
                          <div className="px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {scopeLabel(group.scope)}
                          </div>
                        )}
                        {group.items.map((item) => {
                          const requiresConfirm =
                            item.scope === 'project' || Boolean(item.confirmBeforeRun);
                          const paramCount = item.params?.length ?? 0;
                          return (
                            <div
                              key={`${item.scope}:${item.id}`}
                              role="listitem"
                              className="group relative flex items-center rounded-sm px-2 py-1.5 hover:bg-accent"
                            >
                              <button
                                type="button"
                                className="min-w-0 flex-1 text-left focus-visible:outline-none"
                                onClick={() => handleTriggerItem(item, item.defaultMode ?? 'run')}
                              >
                                <span className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-foreground">
                                    {item.label}
                                  </span>
                                  {item.kind === 'script' && (
                                    <Badge variant="info" className="px-1.5 py-0 text-[10px]">
                                      {t('quickCommands.scriptBadge')}
                                    </Badge>
                                  )}
                                  {paramCount > 0 && (
                                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                      {t('quickCommands.paramsBadge', { count: paramCount })}
                                    </Badge>
                                  )}
                                  {requiresConfirm && (
                                    <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                                      {t('quickCommands.confirmBadge')}
                                    </Badge>
                                  )}
                                </span>
                                <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                                  {item.kind === 'script'
                                    ? (item.scriptPath ?? item.interpreter ?? '')
                                    : (item.command ?? '')}
                                </span>
                              </button>

                              {/* Hover overlay action bar prevents squeezing title or badges */}
                              <div className="pointer-events-none absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-r-sm bg-gradient-to-l from-accent via-accent to-transparent pl-6 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 motion-reduce:transition-none">
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  title={t('quickCommands.runNow')}
                                  aria-label={t('quickCommands.runNow')}
                                  onClick={() => handleTriggerItem(item, 'run')}
                                >
                                  <Play className="size-3" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  title={t('quickCommands.insertOnly')}
                                  aria-label={t('quickCommands.insertOnly')}
                                  disabled={!client}
                                  onClick={() => handleTriggerItem(item, 'insert')}
                                >
                                  <CornerDownLeft className="size-3" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  title={t('quickCommands.runInNewTab')}
                                  aria-label={t('quickCommands.runInNewTab')}
                                  disabled={!canCreateNewTab}
                                  onClick={() => handleTriggerItem(item, 'new-tab')}
                                >
                                  <SquarePlus className="size-3" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  title={t('quickCommands.edit')}
                                  aria-label={t('quickCommands.edit')}
                                  onClick={() => openEditDialog(item)}
                                >
                                  <Pencil className="size-3" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  title={t('quickCommands.aiOptimize')}
                                  aria-label={t('quickCommands.aiOptimize')}
                                  onClick={() => handleAskAiOptimize(item)}
                                >
                                  <Sparkles className="size-3" aria-hidden="true" />
                                </Button>
                                {item.scope === 'project' && item.scriptPath && (
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost"
                                    title={t('quickCommands.openInEditor')}
                                    aria-label={t('quickCommands.openInEditor')}
                                    onClick={() => handleOpenInEditor(item)}
                                  >
                                    <FileCode2 className="size-3" aria-hidden="true" />
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  title={t('quickCommands.remove')}
                                  aria-label={t('quickCommands.remove')}
                                  disabled={deleteMutation.isPending}
                                  onClick={() => {
                                    setRunError(undefined);
                                    deleteMutation.mutate(
                                      {
                                        id: item.id,
                                        scope: item.scope,
                                      },
                                      {
                                        onError: (err) =>
                                          setRunError(
                                            err instanceof Error
                                              ? err.message
                                              : t('quickCommands.loadFailed'),
                                          ),
                                      },
                                    );
                                  }}
                                >
                                  <Trash2 className="size-3" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>

      <QuickCommandsDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId || null}
        editingItem={editingItem}
      />

      <Dialog
        open={Boolean(pendingConfirm)}
        onOpenChange={(next) => {
          if (!next) setPendingConfirm(null);
        }}
      >
        <DialogContent className="w-full max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
              <span>{t('quickCommands.confirmDialogTitle')}</span>
            </DialogTitle>
            <DialogDescription>{t('quickCommands.confirmDialogDescription')}</DialogDescription>
          </DialogHeader>

          {pendingConfirm && (
            <div className="flex flex-col gap-2 py-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-foreground">
                  {pendingConfirm.prepared.label}
                </span>
                <Badge variant="outline">{scopeLabel(pendingConfirm.prepared.scope)}</Badge>
                {pendingConfirm.prepared.kind === 'script' && (
                  <Badge variant="info">{t('quickCommands.scriptBadge')}</Badge>
                )}
              </div>
              <pre className="max-h-56 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs whitespace-pre-wrap text-foreground">
                {pendingConfirm.prepared.preview}
              </pre>
            </div>
          )}

          <DialogFooter>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPendingConfirm(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (!pendingConfirm) return;
                const { prepared, mode } = pendingConfirm;
                setPendingConfirm(null);
                dispatchCommandLine(prepared.label, prepared.commandLine, mode);
              }}
            >
              <Play className="size-3.5" aria-hidden="true" />
              <span>{t('quickCommands.confirmRun')}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
