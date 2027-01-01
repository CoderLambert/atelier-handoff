/**
 * @file xterm.js 实例挂载、插件加载（Fit/Unicode11/WebLinks/WebGL）与快捷键拦截初始化。
 * @implementation 按需创建并挂载 Terminal 实例到离屏容器，配置静态暗色主题与剪贴板监听，不引入空转 MutationObserver。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { subscribePluginThemes } from '@/theme/plugin-themes';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { terminalLimits } from '@shared/terminal';
import { shouldBypassTerminalKeyEvent } from '../terminal-shortcuts';
import {
  resolveTerminalContrastRatio,
  resolveTerminalTheme,
  TERMINAL_FONT_FAMILY,
} from '../terminal-theme';
import {
  bindTerminalClipboardDomListeners,
  handleTerminalClipboardKey,
  type TerminalClipboardHost,
} from './clipboard-controller';
import type { TerminalSessionState } from './session-types';

export interface MountXtermHost extends TerminalClipboardHost {
  state: TerminalSessionState;
  sendBinary(data: string): void;
  scheduleFit(immediate?: boolean): void;
  connect(): void;
}

export function mountXtermInstance(host: MountXtermHost): void {
  const { state } = host;
  const terminal = new Terminal({
    allowProposedApi: true,
    cols: state.snapshot.record.cols,
    rows: state.snapshot.record.rows,
    scrollback: terminalLimits.scrollback,
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize: 13,
    lineHeight: 1.0,
    letterSpacing: 0,
    fontWeight: 'normal',
    fontWeightBold: 'bold',
    cursorStyle: 'block',
    cursorBlink: false,
    disableStdin: true,
    minimumContrastRatio: resolveTerminalContrastRatio(state.container),
    theme: resolveTerminalTheme(state.container),
  });
  let unsubscribe: (() => void) | undefined;
  terminal.loadAddon({
    activate() {
      unsubscribe = subscribePluginThemes(() => {
        terminal.options.theme = resolveTerminalTheme(state.container);
      });
    },
    dispose() {
      unsubscribe?.();
    },
  });
  state.terminal = terminal;
  state.fitAddon = new FitAddon();
  terminal.loadAddon(state.fitAddon);

  const unicode11Addon = new Unicode11Addon();
  terminal.loadAddon(unicode11Addon);
  terminal.unicode.activeVersion = '11';

  const isMacPlatform = /Mac|iPhone|iPad/.test(navigator.platform);
  terminal.loadAddon(
    new WebLinksAddon((event, uri) => {
      if (!(isMacPlatform ? event.metaKey : event.ctrlKey)) return;
      if (!/^https?:\/\//i.test(uri)) return;
      event.preventDefault();
      window.open(uri, '_blank', 'noopener,noreferrer');
    }),
  );

  terminal.open(state.container);

  try {
    const webglAddon = new WebglAddon();
    webglAddon.onContextLoss(() => {
      webglAddon.dispose();
      if (state.webglAddon === webglAddon) state.webglAddon = undefined;
      state.container.dataset.renderer = 'dom';
    });
    terminal.loadAddon(webglAddon);
    state.webglAddon = webglAddon;
    state.container.dataset.renderer = 'webgl';
  } catch (error) {
    state.container.dataset.renderer = 'dom';
    console.warn('[terminal] WebGL renderer unavailable, falling back to DOM renderer:', error);
  }

  if (typeof document !== 'undefined' && document.fonts) {
    void document.fonts.ready.then(() => {
      if (state.snapshot.phase !== 'disposed' && state.view?.isConnected && state.terminal) {
        host.scheduleFit(true);
      }
    });
  }

  terminal.attachCustomKeyEventHandler((event) => {
    if (shouldBypassTerminalKeyEvent(event, isMacPlatform ? 'mac' : 'other')) {
      return false;
    }
    return handleTerminalClipboardKey(host, terminal, event, isMacPlatform);
  });

  bindTerminalClipboardDomListeners(host, terminal);
  terminal.onData((data) => host.sendInput(data));
  terminal.onBinary((data) => host.sendBinary(data));
  host.connect();
}
