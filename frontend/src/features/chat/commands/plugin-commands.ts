/**
 * @file 解析、补全并执行外部 Tier 2 插件贡献的动态斜杠命令（contributes.slashCommands）。
 * @implementation 从 composer.tsx 抽离动态命令管线：保留内置 /plan 与 /compact 不可覆盖语义，按 pluginId 字典序确定性解析；mode='prompt' 展开模板进入常规持久化对话流，mode='worker' 直接调用后端 Worker 并通过全局 Toast 展示瞬态结果而不写入会话消息表。
 * @updated 2026-12-17T23:59:00+08:00
 */
import { useCallback, useMemo, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import {
  BUILTIN_SLASH_COMMAND_NAMES,
  isPluginEnabled,
  type InstalledExternalPlugin,
  type PluginPreferences,
} from '@shared/plugins';
import { hostToastStore } from '@components/ui/toast-store';
import type { PickerShortcutItem } from '@features/extensions';
import type { ComposerEditorHandle } from '@/types/composer-editor';
import { callExternalPluginWorker } from '@/use-query/plugins/use-call-plugin-worker';
import { usePluginSettings } from '@/use-query/plugins/use-plugin-settings';
import type { DraftChange } from '../hooks/use-composer-attachments';

export interface ResolvedPluginSlashCommand {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly name: string;
  readonly description: string;
  readonly mode: 'prompt' | 'worker';
  readonly method?: string;
  readonly promptTemplate?: string;
}

export interface PluginSlashCommandMatch {
  readonly command: ResolvedPluginSlashCommand;
  readonly argument: string;
}

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function resolvePluginSlashCommands(
  settings:
    | {
        readonly preferences: PluginPreferences;
        readonly installed: readonly InstalledExternalPlugin[];
      }
    | undefined,
  projectId?: string | null,
): ResolvedPluginSlashCommand[] {
  if (!settings?.preferences.allowTrustedHostPlugins) return [];
  const sorted = [...settings.installed].sort((a, b) => compareCodePoint(a.id, b.id));
  const claimed = new Set<string>(BUILTIN_SLASH_COMMAND_NAMES);
  const commands: ResolvedPluginSlashCommand[] = [];

  for (const plugin of sorted) {
    if (plugin.trustLevel !== 'trusted-host') continue;
    if (!plugin.packageDigest || plugin.trustedApprovedDigest !== plugin.packageDigest) continue;
    if (
      !isPluginEnabled(
        { ...plugin.manifest, toggleable: true },
        settings.preferences,
        projectId ?? null,
      )
    ) {
      continue;
    }
    const declared = plugin.manifest.contributes.slashCommands;
    if (!declared?.length) continue;
    for (const cmd of declared) {
      if (claimed.has(cmd.name)) continue;
      if (cmd.mode === 'worker' && (!plugin.manifest.serverEntry || !cmd.method)) continue;
      if (cmd.mode === 'prompt' && !cmd.promptTemplate) continue;
      claimed.add(cmd.name);
      commands.push({
        pluginId: plugin.id,
        pluginName: plugin.manifest.name,
        name: cmd.name,
        description: cmd.description,
        mode: cmd.mode,
        method: cmd.method,
        promptTemplate: cmd.promptTemplate,
      });
    }
  }
  return commands;
}

export function matchPluginSlashCommand(
  text: string,
  commands: readonly ResolvedPluginSlashCommand[],
): PluginSlashCommandMatch | null {
  if (!commands.length) return null;
  const trimmed = text.trimStart();
  const match = /^\/([a-z][a-z0-9-]{1,31})(?=\s|$)/u.exec(trimmed);
  if (!match?.[1]) return null;
  const name = match[1];
  if (BUILTIN_SLASH_COMMAND_NAMES.has(name)) return null;
  const command = commands.find((item) => item.name === name);
  if (!command) return null;
  return {
    command,
    argument: trimmed.slice(match[0].length).trim(),
  };
}

export function expandPluginPromptCommand(
  command: Pick<ResolvedPluginSlashCommand, 'promptTemplate'>,
  argument: string,
): string {
  const template = (command.promptTemplate ?? '').trim();
  const cleanArg = argument.trim();
  if (!template) return cleanArg;
  const placeholder = /\{\{\s*(?:args|input)\s*\}\}/giu;
  if (placeholder.test(template)) {
    return template.replace(placeholder, cleanArg).trim();
  }
  return cleanArg ? `${template}\n\n${cleanArg}` : template;
}

function summarizeWorkerResult(
  command: ResolvedPluginSlashCommand,
  result: unknown,
): {
  message: string;
  detail?: string;
} {
  if (typeof result === 'string' && result.trim()) {
    return { message: `/${command.name}: ${result.trim().slice(0, 140)}` };
  }
  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim()) {
      const detail =
        typeof record.detail === 'string' && record.detail.trim()
          ? record.detail.trim()
          : undefined;
      return { message: record.message.trim().slice(0, 140), detail };
    }
    const serialized = JSON.stringify(result, null, 2);
    return {
      message: `/${command.name} (${command.pluginName})`,
      detail: serialized && serialized.length > 2 ? serialized.slice(0, 4000) : undefined,
    };
  }
  return { message: `/${command.name} (${command.pluginName})` };
}

export interface UsePluginSlashCommandsOptions {
  projectId?: string | null;
  sessionId?: string;
  disabled?: boolean;
  input: ComposerEditorHandle | null;
  onDraftChange: DraftChange;
  onSend: (insertIntoRunId?: string) => Promise<void>;
  onCancelEnhancement: () => void;
}

export function usePluginSlashCommands({
  projectId,
  sessionId,
  disabled = false,
  input,
  onDraftChange,
  onSend,
  onCancelEnhancement,
}: UsePluginSlashCommandsOptions) {
  const settingsQuery = usePluginSettings();
  const pendingRef = useRef(false);

  const commands = useMemo(
    () => (disabled ? [] : resolvePluginSlashCommands(settingsQuery.data, projectId)),
    [disabled, projectId, settingsQuery.data],
  );

  const shortcuts: PickerShortcutItem[] = useMemo(
    () =>
      commands.map((cmd) => ({
        id: cmd.name,
        name: cmd.pluginName,
        description: cmd.description,
        icon: Sparkles,
        disabled,
        choose: () => {
          const nextText = `/${cmd.name} `;
          onCancelEnhancement();
          onDraftChange((previous) => ({
            ...previous,
            text: nextText,
            composerReferences: undefined,
          }));
          input?.setText(nextText, undefined, []);
          input?.focus();
        },
      })),
    [commands, disabled, input, onCancelEnhancement, onDraftChange],
  );

  const handleSubmit = useCallback(
    async (text: string, insertIntoRunId?: string): Promise<boolean> => {
      if (disabled || pendingRef.current) return false;
      const matched = matchPluginSlashCommand(text, commands);
      if (!matched) return false;

      const { command, argument } = matched;
      onCancelEnhancement();

      if (command.mode === 'prompt') {
        const expanded = expandPluginPromptCommand(command, argument);
        if (!expanded) return true;
        pendingRef.current = true;
        try {
          onDraftChange((previous) => ({
            ...previous,
            text: expanded,
            composerReferences: undefined,
          }));
          input?.setText(expanded, undefined, []);
          await onSend(insertIntoRunId);
        } finally {
          pendingRef.current = false;
        }
        return true;
      }

      if (!command.method) return true;
      pendingRef.current = true;
      try {
        onDraftChange((previous) => ({
          ...previous,
          text: '',
          composerReferences: undefined,
        }));
        input?.setText('', undefined, []);
        const result = await callExternalPluginWorker(
          command.pluginId,
          command.method,
          {
            command: command.name,
            argument,
            sessionId: sessionId ?? null,
            projectId: projectId ?? null,
          },
          projectId ?? null,
        );
        const summary = summarizeWorkerResult(command, result);
        hostToastStore.show({
          message: summary.message,
          tone: 'success',
          sourcePluginId: command.pluginId,
          detail: summary.detail,
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        hostToastStore.show({
          message: `/${command.name}: ${detail.slice(0, 140)}`,
          tone: 'error',
          sourcePluginId: command.pluginId,
          detail,
        });
      } finally {
        pendingRef.current = false;
      }
      return true;
    },
    [commands, disabled, input, onCancelEnhancement, onDraftChange, onSend, projectId, sessionId],
  );

  return { commands, shortcuts, handleSubmit };
}
