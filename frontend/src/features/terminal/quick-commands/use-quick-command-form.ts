/**
 * @file 快捷命令管理弹窗的表单状态、校验与提交 Hook。
 * @implementation 封装新建/编辑初始化、参数行维护、sanitizeQuickCommand 校验、upsert 提交、恢复内置命令与 AI/编辑器联动操作。
 * @updated 2026-12-26T06:41:00-08:00
 */
import { useEffect, useState } from 'react';
import {
  QUICK_COMMAND_PARAM_NAME_PATTERN,
  sanitizeQuickCommand,
  type QuickCommandMode,
  type QuickCommandParam,
  type ScriptInterpreter,
  type TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { workbenchPluginBridge } from '@/app/plugins/host-sdk/workbench-bridge';
import { useUiTranslation } from '@/i18n';
import { useRestoreBuiltinQuickCommands } from '@/use-query/terminal/use-restore-builtin-quick-commands';
import { useUpsertQuickCommand } from '@/use-query/terminal/use-upsert-quick-command';
import { makeParamKey, type EditableParamRow } from './param-rows-editor';

export interface UseQuickCommandFormOptions {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projectId: string | null;
  readonly editingItem: TerminalQuickCommandWithBody | null;
  readonly onSaved?: () => void;
}

export function useQuickCommandForm({
  open,
  onOpenChange,
  projectId,
  editingItem,
  onSaved,
}: UseQuickCommandFormOptions) {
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

  return {
    scope,
    setScope,
    kind,
    setKind,
    label,
    setLabel,
    description,
    setDescription,
    command,
    setCommand,
    interpreter,
    setInterpreter,
    scriptPath,
    setScriptPath,
    scriptBody,
    setScriptBody,
    cwd,
    setCwd,
    defaultMode,
    setDefaultMode,
    aiCallable,
    setAiCallable,
    confirmBeforeRun,
    setConfirmBeforeRun,
    params,
    errorText,
    saving: upsert.isPending,
    restoring: restoreBuiltins.isPending,
    handleAddParam,
    handleUpdateParam,
    handleRemoveParam,
    handleAskAi,
    handleOpenInEditor,
    handleSubmit,
    handleRestoreBuiltins,
  };
}
