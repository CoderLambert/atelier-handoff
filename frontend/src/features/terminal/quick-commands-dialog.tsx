/**
 * @file 提供终端快捷命令与脚本库的创建/编辑管理弹窗。
 * @implementation 100% 复用 @components/ui/* 原语（Dialog、Select、Switch、Input、Textarea、Button、Badge）与键盘可达的分段单选组（零原生 select/radio），支持单行命令与多行脚本、参数定义、AI 调用开关与项目零信任确认提示。
 * @updated 2026-12-25T20:28:00+08:00
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FileCode2, Plus, RotateCcw, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import {
  QUICK_COMMAND_PARAM_NAME_PATTERN,
  sanitizeQuickCommand,
  type QuickCommandMode,
  type QuickCommandParam,
  type ScriptInterpreter,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import { workbenchPluginBridge } from '@/app/plugins/host-sdk/workbench-bridge';
import { useUiTranslation } from '@/i18n';
import { useRestoreBuiltinQuickCommands } from '@/use-query/terminal/use-restore-builtin-quick-commands';
import { useUpsertQuickCommand } from '@/use-query/terminal/use-upsert-quick-command';

interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

function SegmentedRadioGroup<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
}: {
  readonly ariaLabel: string;
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly onChange: (next: T) => void;
}) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabledIndices = options
      .map((opt, idx) => (opt.disabled ? -1 : idx))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length <= 1) return;
    const pos = enabledIndices.indexOf(index);
    if (pos < 0) return;

    let targetIdx: number | undefined;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      targetIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      targetIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      targetIdx = enabledIndices[0];
    } else if (event.key === 'End') {
      targetIdx = enabledIndices[enabledIndices.length - 1];
    }
    if (targetIdx === undefined) return;
    event.preventDefault();
    const targetOption = options[targetIdx];
    if (targetOption) {
      onChange(targetOption.value);
      buttonRefs.current[targetIdx]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex w-full rounded-md border border-border bg-muted/40 p-0.5"
    >
      {options.map((option, idx) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, idx)}
            className={`flex flex-1 flex-col items-center justify-center rounded-sm px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none ${
              selected
                ? 'bg-card font-medium text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>{option.label}</span>
            {option.hint && (
              <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {option.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const INTERPRETER_OPTIONS: readonly ScriptInterpreter[] = ['bash', 'sh', 'python3', 'node'];

interface EditableParamRow {
  readonly key: string;
  name: string;
  label: string;
  defaultValue: string;
  required: boolean;
}

export interface QuickCommandsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projectId: string | null;
  readonly editingItem: TerminalQuickCommandWithBody | null;
  readonly onSaved?: () => void;
}

function makeParamKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function QuickCommandsDialog({
  open,
  onOpenChange,
  projectId,
  editingItem,
  onSaved,
}: QuickCommandsDialogProps) {
  const { t } = useUiTranslation('terminal');
  const upsert = useUpsertQuickCommand(projectId);
  const restoreBuiltins = useRestoreBuiltinQuickCommands(projectId);

  const [scope, setScope] = useState<'project' | 'global'>(projectId ? 'project' : 'global');
  const [kind, setKind] = useState<'command' | 'script'>('command');
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [command, setCommand] = useState('');
  const [interpreter, setInterpreter] = useState<ScriptInterpreter>('bash');
  const [scriptPath, setScriptPath] = useState('');
  const [scriptBody, setScriptBody] = useState('');
  const [cwd, setCwd] = useState('');
  const [defaultMode, setDefaultMode] = useState<QuickCommandMode>('run');
  const [aiCallable, setAiCallable] = useState(true);
  const [confirmBeforeRun, setConfirmBeforeRun] = useState(false);
  const [params, setParams] = useState<EditableParamRow[]>([]);
  const [errorText, setErrorText] = useState<string>();

  useEffect(() => {
    if (!open) return;
    setErrorText(undefined);
    if (editingItem) {
      setScope(
        editingItem.scope === 'project'
          ? 'project'
          : editingItem.scope === 'global'
            ? 'global'
            : projectId
              ? 'project'
              : 'global',
      );
      setKind(editingItem.kind);
      setLabel(editingItem.label);
      setDescription(editingItem.description ?? '');
      setCommand(editingItem.command ?? '');
      setInterpreter(editingItem.interpreter ?? 'bash');
      setScriptPath(editingItem.scriptPath ?? '');
      setScriptBody(editingItem.scriptBody ?? '');
      setCwd(editingItem.cwd ?? '');
      setDefaultMode(editingItem.defaultMode ?? 'run');
      setAiCallable(editingItem.aiCallable !== false);
      setConfirmBeforeRun(Boolean(editingItem.confirmBeforeRun));
      setParams(
        (editingItem.params ?? []).map((p) => ({
          key: makeParamKey(),
          name: p.name,
          label: p.label,
          defaultValue: p.default ?? '',
          required: Boolean(p.required),
        })),
      );
    } else {
      setScope(projectId ? 'project' : 'global');
      setKind('command');
      setLabel('');
      setDescription('');
      setCommand('');
      setInterpreter('bash');
      setScriptPath('');
      setScriptBody('');
      setCwd('');
      setDefaultMode('run');
      setAiCallable(true);
      setConfirmBeforeRun(false);
      setParams([]);
    }
  }, [open, editingItem, projectId]);

  const handleAddParam = () => {
    setParams((prev) => [
      ...prev,
      { key: makeParamKey(), name: '', label: '', defaultValue: '', required: true },
    ]);
  };

  const handleUpdateParam = (key: string, patch: Partial<Omit<EditableParamRow, 'key'>>) => {
    setParams((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const handleRemoveParam = (key: string) => {
    setParams((prev) => prev.filter((row) => row.key !== key));
  };

  const handleAskAi = () => {
    const promptText = editingItem
      ? t('quickCommands.aiOptimizePrompt', {
          label: editingItem.label,
          id: editingItem.id,
          scope: editingItem.scope,
          source: editingItem.scriptPath ?? editingItem.command ?? '',
        })
      : t('quickCommands.aiGeneratePrompt');
    const contextPaths =
      editingItem?.scope === 'project' && editingItem.scriptPath
        ? [`.atelier/commands/${editingItem.scriptPath}`]
        : undefined;
    void workbenchPluginBridge.insertToComposer({
      text: promptText,
      ...(contextPaths ? { contextPaths } : {}),
      mode: 'append',
      focus: true,
    });
    onOpenChange(false);
  };

  const handleOpenInEditor = () => {
    if (!editingItem?.scriptPath || editingItem.scope !== 'project') return;
    void workbenchPluginBridge.openFilePreview({
      path: `.atelier/commands/${editingItem.scriptPath}`,
    });
    onOpenChange(false);
  };

  const handleSubmit = async () => {
    setErrorText(undefined);
    const cleanedParams: QuickCommandParam[] = [];
    for (const row of params) {
      const name = row.name.trim();
      if (!name) continue;
      if (!QUICK_COMMAND_PARAM_NAME_PATTERN.test(name)) {
        setErrorText(t('quickCommands.saveFailed'));
        return;
      }
      cleanedParams.push({
        name,
        label: row.label.trim() || name,
        ...(row.defaultValue.trim() ? { default: row.defaultValue.trim() } : {}),
        required: row.required,
      });
    }

    if (kind === 'command') {
      let cleanCmd: string;
      try {
        cleanCmd = sanitizeQuickCommand(command);
      } catch {
        setErrorText(t('quickCommands.invalid'));
        return;
      }
      const finalLabel = label.trim() || cleanCmd.slice(0, 32);
      try {
        await upsert.mutateAsync({
          scope,
          ...(editingItem ? { id: editingItem.id } : {}),
          label: finalLabel.slice(0, 64),
          ...(description.trim() ? { description: description.trim() } : {}),
          kind: 'command',
          command: cleanCmd,
          ...(cwd.trim() ? { cwd: cwd.trim() } : {}),
          ...(cleanedParams.length > 0 ? { params: cleanedParams } : {}),
          defaultMode,
          aiCallable,
          confirmBeforeRun,
        });
        onSaved?.();
        onOpenChange(false);
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : t('quickCommands.saveFailed'));
      }
      return;
    }

    if (!scriptBody.trim()) {
      setErrorText(t('quickCommands.scriptBodyRequired'));
      return;
    }
    const finalLabel = label.trim() || scriptPath.trim() || t('quickCommands.kindScript');
    try {
      await upsert.mutateAsync({
        scope,
        ...(editingItem ? { id: editingItem.id } : {}),
        label: finalLabel.slice(0, 64),
        ...(description.trim() ? { description: description.trim() } : {}),
        kind: 'script',
        interpreter,
        ...(scriptPath.trim() ? { scriptPath: scriptPath.trim() } : {}),
        scriptBody,
        ...(cwd.trim() ? { cwd: cwd.trim() } : {}),
        ...(cleanedParams.length > 0 ? { params: cleanedParams } : {}),
        defaultMode,
        aiCallable,
        confirmBeforeRun,
      });
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : t('quickCommands.saveFailed'));
    }
  };

  const handleRestoreBuiltins = async () => {
    try {
      await restoreBuiltins.mutateAsync();
      onSaved?.();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : t('quickCommands.saveFailed'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-full max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle>
              {editingItem ? t('quickCommands.editTitle') : t('quickCommands.createTitle')}
            </DialogTitle>
            <div className="flex items-center gap-1.5">
              {editingItem?.scope === 'project' && editingItem.scriptPath && (
                <Button type="button" size="xs" variant="outline" onClick={handleOpenInEditor}>
                  <FileCode2 className="size-3.5" aria-hidden="true" />
                  <span>{t('quickCommands.openInEditor')}</span>
                </Button>
              )}
              <Button type="button" size="xs" variant="secondary" onClick={handleAskAi}>
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>{t('quickCommands.aiGenerate')}</span>
              </Button>
            </div>
          </div>
          <DialogDescription>{t('quickCommands.dialogDescription')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3.5 py-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.scopeLabel')}
              </span>
              <SegmentedRadioGroup
                ariaLabel={t('quickCommands.scopeLabel')}
                value={scope}
                onChange={setScope}
                options={[
                  {
                    value: 'project',
                    label: t('quickCommands.scopeProject'),
                    hint: t('quickCommands.scopeProjectHint'),
                    disabled: !projectId,
                  },
                  {
                    value: 'global',
                    label: t('quickCommands.scopeGlobal'),
                    hint: t('quickCommands.scopeGlobalHint'),
                  },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.kindLabel')}
              </span>
              <SegmentedRadioGroup
                ariaLabel={t('quickCommands.kindLabel')}
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'command', label: t('quickCommands.kindCommand') },
                  { value: 'script', label: t('quickCommands.kindScript') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.nameLabel')}
              </span>
              <Input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t('quickCommands.labelPlaceholder')}
                className="h-8 text-xs"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.defaultModeLabel')}
              </span>
              <Select
                value={defaultMode}
                onValueChange={(next) => setDefaultMode(next as QuickCommandMode)}
              >
                <SelectTrigger size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="run">{t('quickCommands.runNow')}</SelectItem>
                  <SelectItem value="insert">{t('quickCommands.insertOnly')}</SelectItem>
                  <SelectItem value="new-tab">{t('quickCommands.runInNewTab')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-foreground">
              {t('quickCommands.descriptionLabel')}
            </span>
            <Input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t('quickCommands.descriptionPlaceholder')}
              className="h-8 text-xs"
            />
          </label>

          {kind === 'command' ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.commandLabel')}
              </span>
              <Input
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder={t('quickCommands.commandPlaceholder')}
                className="h-8 font-mono text-xs"
              />
            </label>
          ) : (
            <div className="flex flex-col gap-2.5 rounded-md border border-border bg-muted/20 p-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-foreground">
                    {t('quickCommands.interpreterLabel')}
                  </span>
                  <Select
                    value={interpreter}
                    onValueChange={(next) => setInterpreter(next as ScriptInterpreter)}
                  >
                    <SelectTrigger size="sm" className="w-full font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INTERPRETER_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-foreground">
                    {t('quickCommands.scriptPathLabel')}
                  </span>
                  <Input
                    value={scriptPath}
                    onChange={(event) => setScriptPath(event.target.value)}
                    placeholder={t('quickCommands.scriptPathPlaceholder')}
                    className="h-8 font-mono text-xs"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-foreground">
                  {t('quickCommands.scriptBodyLabel')}
                </span>
                <Textarea
                  value={scriptBody}
                  onChange={(event) => setScriptBody(event.target.value)}
                  placeholder={t('quickCommands.scriptBodyPlaceholder')}
                  rows={6}
                  className="min-h-32 font-mono text-xs"
                />
              </label>
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-foreground">
              {t('quickCommands.cwdLabel')}
            </span>
            <Input
              value={cwd}
              onChange={(event) => setCwd(event.target.value)}
              placeholder={t('quickCommands.cwdPlaceholder')}
              className="h-8 font-mono text-xs"
            />
          </label>

          <div className="flex flex-col gap-2 rounded-md border border-border p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.paramsTitle')}
              </span>
              <Button type="button" size="xs" variant="outline" onClick={handleAddParam}>
                <Plus className="size-3" aria-hidden="true" />
                <span>{t('quickCommands.paramAdd')}</span>
              </Button>
            </div>

            {params.length > 0 && (
              <div className="flex flex-col gap-2">
                {params.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-12 items-center gap-1.5 rounded-sm bg-muted/30 p-1.5"
                  >
                    <Input
                      value={row.name}
                      onChange={(event) => handleUpdateParam(row.key, { name: event.target.value })}
                      placeholder={t('quickCommands.paramNamePlaceholder')}
                      className="col-span-3 h-7 font-mono text-xs"
                    />
                    <Input
                      value={row.label}
                      onChange={(event) =>
                        handleUpdateParam(row.key, { label: event.target.value })
                      }
                      placeholder={t('quickCommands.paramLabelPlaceholder')}
                      className="col-span-3 h-7 text-xs"
                    />
                    <Input
                      value={row.defaultValue}
                      onChange={(event) =>
                        handleUpdateParam(row.key, { defaultValue: event.target.value })
                      }
                      placeholder={t('quickCommands.paramDefaultPlaceholder')}
                      className="col-span-3 h-7 font-mono text-xs"
                    />
                    <label className="col-span-2 flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
                      <span>{t('quickCommands.paramRequired')}</span>
                      <Switch
                        checked={row.required}
                        onCheckedChange={(checked) =>
                          handleUpdateParam(row.key, { required: checked })
                        }
                      />
                    </label>
                    <div className="col-span-1 flex justify-end">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t('quickCommands.paramRemove')}
                        title={t('quickCommands.paramRemove')}
                        onClick={() => handleRemoveParam(row.key)}
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2.5 rounded-md border border-border p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground">
                  {t('quickCommands.aiCallableLabel')}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t('quickCommands.aiCallableHint')}
                </p>
              </div>
              <Switch checked={aiCallable} onCheckedChange={setAiCallable} />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-medium text-foreground">
                    {t('quickCommands.confirmBeforeRunLabel')}
                  </p>
                  {scope === 'project' && (
                    <Badge variant="warning" className="gap-1">
                      <ShieldAlert className="size-3" aria-hidden="true" />
                      <span>{t('quickCommands.confirmBadge')}</span>
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {scope === 'project'
                    ? t('quickCommands.confirmProjectForced')
                    : t('quickCommands.confirmBeforeRunHint')}
                </p>
              </div>
              <Switch
                checked={scope === 'project' ? true : confirmBeforeRun}
                disabled={scope === 'project'}
                onCheckedChange={setConfirmBeforeRun}
              />
            </div>
          </div>

          {errorText && (
            <p role="alert" className="text-xs text-destructive">
              {errorText}
            </p>
          )}
        </div>

        <DialogFooter className="flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={restoreBuiltins.isPending}
            onClick={() => void handleRestoreBuiltins()}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{t('quickCommands.restoreBuiltins')}</span>
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={upsert.isPending}
              onClick={() => void handleSubmit()}
            >
              {upsert.isPending ? t('quickCommands.saving') : t('quickCommands.save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
