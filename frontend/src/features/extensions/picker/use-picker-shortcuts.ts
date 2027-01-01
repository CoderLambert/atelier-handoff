/**
 * @file 汇总聊天输入框可用的斜杠快捷入口。
 * @implementation 根据启动方式、业务能力与触发词过滤宿主和插件快捷操作。
 * @updated 2026-12-31T22:58:00+08:00
 */
import { Bot, ClipboardList, Folder, Minimize2, Paperclip, Settings2 } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import type { CompletionTrigger } from './model';
import type { ExtensionPickerProps, PickerShortcutItem } from './types';

export function usePickerShortcuts({
  trigger,
  launched,
  allowRoles,
  onUpload,
  uploadUnavailableHint,
  onContext,
  onSkills,
  onPlan,
  onCompact,
  planDisabled,
  extraShortcuts,
}: Pick<
  ExtensionPickerProps,
  | 'onUpload'
  | 'uploadUnavailableHint'
  | 'onContext'
  | 'onSkills'
  | 'onPlan'
  | 'onCompact'
  | 'planDisabled'
  | 'extraShortcuts'
> & {
  trigger: CompletionTrigger | null;
  launched: boolean;
  allowRoles: boolean;
}): PickerShortcutItem[] {
  const { t } = useUiTranslation('extensions');
  const { t: chat } = useUiTranslation('chat');
  return trigger
    ? [
        ...(onUpload || (launched && uploadUnavailableHint)
          ? [
              {
                id: 'file',
                name: chat('composer.upload'),
                description: uploadUnavailableHint ?? chat('composer.uploadHint'),
                icon: Paperclip,
                choose: onUpload,
                disabled: !onUpload,
              },
            ]
          : []),
        ...(onContext
          ? [
              {
                id: 'context',
                name: chat('context.title'),
                description: chat('composer.contextHint'),
                icon: Folder,
                choose: onContext,
                disabled: false,
              },
            ]
          : []),
        ...(onSkills
          ? [
              {
                id: 'session-skills',
                name: t('inheritance.sessionTitle'),
                description: t('inheritance.sessionDescription'),
                icon: Settings2,
                choose: onSkills,
                disabled: false,
              },
            ]
          : []),
        ...(onPlan
          ? [
              {
                id: 'plan',
                name: chat('commands.planShort'),
                description: chat('commands.planShortHelp'),
                icon: ClipboardList,
                choose: onPlan,
                disabled: planDisabled,
              },
            ]
          : []),
        ...(onCompact
          ? [
              {
                id: 'compact',
                name: chat('commands.compactShort'),
                description: chat('commands.compactShortHelp'),
                icon: Minimize2,
                choose: onCompact,
                disabled: planDisabled,
              },
            ]
          : []),
        ...(allowRoles
          ? [
              {
                id: 'agents',
                name: t('picker.agents'),
                description: t('picker.agentsHelp'),
                icon: Bot,
              },
            ]
          : []),
        ...(extraShortcuts ?? []).filter((shortcut) => !allowRoles || shortcut.id !== 'agents'),
      ].filter(({ id: shortcutId, name, description }) =>
        allowRoles && trigger.query === 'agents'
          ? shortcutId === 'agents'
          : `${shortcutId} ${name} ${description}`.toLocaleLowerCase().includes(trigger.query),
      )
    : [];
}
