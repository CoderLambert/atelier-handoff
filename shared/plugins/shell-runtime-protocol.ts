/**
 * @file 定义外部插件沙箱 iframe 的通用 Plugin Shell Runtime 通信协议与校验契约。
 * @implementation 使用独立于业务 Bridge 的专用 MessageChannel（atelier:shell-runtime-init）传递快捷键透传、焦点归还与沙箱内 Hint 指令，避免干扰插件自身业务消息端口。
 * @updated 2026-12-29T08:44:00-08:00
 */
import { z } from 'zod';

export const ATELIER_SHELL_RUNTIME_PROTOCOL_VERSION = 1 as const;
export const ATELIER_SHELL_RUNTIME_INIT_TYPE = 'atelier:shell-runtime-init' as const;

export const shellRuntimeShortcutActionSchema = z.enum([
  'leader-root',
  'leader-go',
  'quick-jump',
  'focus-composer',
  'global-search',
]);

export type ShellRuntimeShortcutAction = z.infer<typeof shellRuntimeShortcutActionSchema>;

export const shellRuntimeClientMessageSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('shortcut.trigger'),
    action: shellRuntimeShortcutActionSchema,
  }),
  z.strictObject({
    kind: z.literal('hint.state'),
    active: z.boolean(),
  }),
]);

export type ShellRuntimeClientMessage = z.infer<typeof shellRuntimeClientMessageSchema>;

export interface ShellRuntimePreferences {
  readonly enabled: boolean;
  readonly singleKeyLeaderEnabled: boolean;
}

export interface ShellRuntimeInitMessage {
  readonly type: typeof ATELIER_SHELL_RUNTIME_INIT_TYPE;
  readonly protocolVersion: typeof ATELIER_SHELL_RUNTIME_PROTOCOL_VERSION;
  readonly preferences: ShellRuntimePreferences;
  readonly cssVars: Record<string, string>;
  readonly labels: {
    readonly hudTitle: string;
    readonly hudPlaceholder: string;
    readonly hudNoMatch: string;
  };
}

export type ShellRuntimeHostMessage =
  | {
      readonly kind: 'hint.open';
    }
  | {
      readonly kind: 'hint.close';
    }
  | {
      readonly kind: 'preferences.sync';
      readonly preferences: ShellRuntimePreferences;
    }
  | {
      readonly kind: 'theme.sync';
      readonly cssVars: Record<string, string>;
    }
  | {
      readonly kind: 'labels.sync';
      readonly labels: ShellRuntimeInitMessage['labels'];
    };
