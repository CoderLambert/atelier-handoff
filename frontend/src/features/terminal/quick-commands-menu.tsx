/**
 * @file 在终端工具栏提供快捷命令（Quick Commands）下拉面板。
 * @implementation 复用 @components/ui/popover、input、button；支持全局默认命令与 localStorage 自定义命令管理，以及「当前终端执行 / 新标签执行 / 仅填入不回车」三种模式。
 * @updated 2026-12-24T15:52:00+08:00
 */
import { useMemo, useState } from 'react';
import { CornerDownLeft, Play, Plus, SquarePlus, Trash2, Zap } from 'lucide-react';
import { z } from 'zod';
import {
  DEFAULT_QUICK_COMMANDS,
  filterQuickCommands,
  mergeQuickCommands,
  sanitizeQuickCommand,
  terminalQuickCommandSchema,
  type QuickCommandMode,
  type TerminalQuickCommand,
} from '@shared/terminal/quick-commands';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { workbenchTerminalRunBus } from '@/app/plugins/host-sdk/terminal-run-bus';
import { useUiTranslation } from '@/i18n';
import type { TerminalClientSession } from './terminal-client';

const STORAGE_KEY = 'atelier.terminal-quick-commands.v1';
const customListSchema = z.array(terminalQuickCommandSchema).max(64);

function loadCustomCommands(): TerminalQuickCommand[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = customListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function saveCustomCommands(commands: readonly TerminalQuickCommand[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(commands));
  } catch {
    /* Ignore storage quota or private mode failures. */
  }
}

export interface QuickCommandsMenuProps {
  readonly sessionId: string;
  readonly projectId: string;
  readonly client?: TerminalClientSession;
  readonly canCreateNewTab: boolean;
}

export function QuickCommandsMenu({
  sessionId,
  projectId,
  client,
  canCreateNewTab,
}: QuickCommandsMenuProps) {
  const { t } = useUiTranslation('terminal');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customCommands, setCustomCommands] = useState<TerminalQuickCommand[]>(() =>
    loadCustomCommands(),
  );
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newCommand, setNewCommand] = useState('');
  const [formError, setFormError] = useState<string>();

  const merged = useMemo(
    () => mergeQuickCommands(DEFAULT_QUICK_COMMANDS, customCommands),
    [customCommands],
  );
  const filtered = useMemo(() => filterQuickCommands(merged, query), [merged, query]);

  const execute = (item: TerminalQuickCommand, mode: QuickCommandMode) => {
    setOpen(false);
    if (mode === 'insert') {
      if (client?.writeInput(item.command)) {
        client.focus();
      }
      return;
    }
    if (mode === 'run' && client?.writeInput(`${item.command}\r`)) {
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
        command: item.command,
        title: item.label,
        reuseByTitle: false,
        focus: true,
      },
    });
  };

  const handleAdd = () => {
    let command: string;
    try {
      command = sanitizeQuickCommand(newCommand);
    } catch {
      setFormError(t('quickCommands.invalid'));
      return;
    }
    const label = newLabel.trim() || command.slice(0, 32);
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `custom:${crypto.randomUUID()}`
        : `custom:${Date.now()}`;
    const next: TerminalQuickCommand[] = [
      { id, label: label.slice(0, 64), command, scope: 'custom' as const, defaultMode: 'run' as const },
      ...customCommands,
    ].slice(0, 64);
    setCustomCommands(next);
    saveCustomCommands(next);
    setNewLabel('');
    setNewCommand('');
    setFormError(undefined);
    setAdding(false);
  };

  const handleRemove = (id: string) => {
    const next = customCommands.filter((item) => item.id !== id);
    setCustomCommands(next);
    saveCustomCommands(next);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
      <PopoverContent align="end" className="w-80 p-2">
        <div className="mb-2 flex items-center gap-1.5">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('quickCommands.searchPlaceholder')}
            aria-label={t('quickCommands.searchPlaceholder')}
            className="h-8 text-xs"
          />
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('quickCommands.add')}
            title={t('quickCommands.add')}
            onClick={() => {
              setAdding((prev) => !prev);
              setFormError(undefined);
            }}
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
        </div>

        {adding && (
          <div className="mb-2 flex flex-col gap-1.5 rounded border p-2">
            <Input
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
              placeholder={t('quickCommands.labelPlaceholder')}
              aria-label={t('quickCommands.labelPlaceholder')}
              className="h-7 text-xs"
            />
            <Input
              value={newCommand}
              onChange={(event) => setNewCommand(event.target.value)}
              placeholder={t('quickCommands.commandPlaceholder')}
              aria-label={t('quickCommands.commandPlaceholder')}
              className="h-7 font-mono text-xs"
            />
            {formError && <p className="text-[11px] text-destructive">{formError}</p>}
            <div className="flex justify-end gap-1">
              <Button type="button" size="xs" variant="ghost" onClick={() => setAdding(false)}>
                {t('cancel')}
              </Button>
              <Button type="button" size="xs" onClick={handleAdd}>
                {t('quickCommands.save')}
              </Button>
            </div>
          </div>
        )}

        <div className="max-h-64 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">{t('quickCommands.noMatches')}</p>
          ) : (
            <div
              className="flex flex-col gap-0.5"
              role="list"
              aria-label={t('quickCommands.listLabel')}
            >
              {filtered.map((item) => (
                <div
                  key={item.id}
                  role="listitem"
                  className="group flex items-center gap-1 rounded-sm px-2 py-1.5 hover:bg-accent"
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left focus-visible:outline-none"
                    onClick={() => execute(item, item.defaultMode ?? 'run')}
                  >
                    <span className="block truncate text-xs font-medium">{item.label}</span>
                    <span className="block truncate font-mono text-[11px] text-muted-foreground">
                      {item.command}
                    </span>
                  </button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    title={t('quickCommands.runNow')}
                    aria-label={t('quickCommands.runNow')}
                    onClick={() => execute(item, 'run')}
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
                    onClick={() => execute(item, 'insert')}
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
                    onClick={() => execute(item, 'new-tab')}
                  >
                    <SquarePlus className="size-3" aria-hidden="true" />
                  </Button>
                  {item.scope === 'custom' && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      title={t('quickCommands.remove')}
                      aria-label={t('quickCommands.remove')}
                      onClick={() => handleRemove(item.id)}
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
