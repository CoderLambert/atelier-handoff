/**
 * @file 封装外部插件沙箱 iframe 的 Plugin Shell Runtime 专用 MessageChannel 宿主会话。
 * @implementation 使用 atelier:shell-runtime-init 握手协议向 iframe 投递初始偏好、主题变量与本地化文案，严格校验回传消息并转发 shortcut.trigger 动作。
 * @updated 2026-12-29T08:45:00-08:00
 */
import {
  ATELIER_SHELL_RUNTIME_INIT_TYPE,
  ATELIER_SHELL_RUNTIME_PROTOCOL_VERSION,
  shellRuntimeClientMessageSchema,
  type ShellRuntimeHostMessage,
  type ShellRuntimeInitMessage,
  type ShellRuntimePreferences,
  type ShellRuntimeShortcutAction,
} from '@shared/plugins';

export interface ShellRuntimeSessionOptions {
  readonly initialPreferences: ShellRuntimePreferences;
  readonly initialCssVars: Record<string, string>;
  readonly initialLabels: ShellRuntimeInitMessage['labels'];
  readonly onShortcutTrigger: (action: ShellRuntimeShortcutAction) => void;
  readonly onHintStateChange?: (active: boolean) => void;
}

export interface ShellRuntimeSession {
  attach(targetWindow: Window): void;
  post(message: ShellRuntimeHostMessage): void;
  dispose(): void;
}

export function createShellRuntimeSession(
  options: ShellRuntimeSessionOptions,
): ShellRuntimeSession {
  let disposed = false;
  let port1: MessagePort | undefined;
  let latestPreferences = options.initialPreferences;
  let latestCssVars = options.initialCssVars;
  let latestLabels = options.initialLabels;

  function closePort() {
    if (!port1) return;
    port1.onmessage = null;
    port1.close();
    port1 = undefined;
  }

  function post(message: ShellRuntimeHostMessage) {
    if (message.kind === 'preferences.sync') {
      latestPreferences = message.preferences;
    } else if (message.kind === 'theme.sync') {
      latestCssVars = message.cssVars;
    } else if (message.kind === 'labels.sync') {
      latestLabels = message.labels;
    }
    if (disposed || !port1) return;
    try {
      port1.postMessage(message);
    } catch {
      // Ignore post errors if the iframe navigated away or detached mid-flight.
    }
  }

  function attach(targetWindow: Window) {
    if (disposed || typeof MessageChannel === 'undefined') return;
    closePort();

    const channel = new MessageChannel();
    port1 = channel.port1;
    port1.onmessage = (event: MessageEvent<unknown>) => {
      if (disposed) return;
      const parsed = shellRuntimeClientMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      if (parsed.data.kind === 'shortcut.trigger') {
        options.onShortcutTrigger(parsed.data.action);
      } else if (parsed.data.kind === 'hint.state') {
        options.onHintStateChange?.(parsed.data.active);
      }
    };
    port1.start();

    const initMessage: ShellRuntimeInitMessage = {
      type: ATELIER_SHELL_RUNTIME_INIT_TYPE,
      protocolVersion: ATELIER_SHELL_RUNTIME_PROTOCOL_VERSION,
      preferences: latestPreferences,
      cssVars: latestCssVars,
      labels: latestLabels,
    };

    try {
      if ('postMessage' in targetWindow && typeof targetWindow.postMessage === 'function') {
        targetWindow.postMessage(initMessage, '*', [channel.port2]);
      } else {
        closePort();
      }
    } catch {
      closePort();
    }
  }

  function dispose() {
    disposed = true;
    closePort();
  }

  return { attach, post, dispose };
}
