/**
 * @file 验证终端全屏切换在快捷键与工具栏按钮路径下同步调用 onRequestExpand。
 * @implementation 通过 esbuild 仅编译 index.tsx 导出的 applyTerminalFullscreenToggle，校验展开态进入全屏会先触发 onRequestExpand、退出全屏不误调，并验证快捷键与按钮共用 toggleFullscreen。
 * @updated 2026-12-25T09:15:00-08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const indexPath = resolve(here, 'index.tsx');

async function loadApplyTerminalFullscreenToggle(): Promise<
  (options: {
    readonly expanded: boolean;
    readonly fullscreen: boolean;
    readonly onRequestExpand: () => void;
    readonly setFullscreen: (updater: (prev: boolean) => boolean) => void;
    readonly focus?: () => void;
  }) => void
> {
  const result = await build({
    stdin: {
      contents: `export { applyTerminalFullscreenToggle } from ${JSON.stringify(indexPath)};`,
      resolveDir: here,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    treeShaking: true,
    tsconfig: resolve(here, '../../../tsconfig.json'),
    plugins: [
      {
        name: 'stub-dependencies-except-index',
        setup(pluginBuild) {
          pluginBuild.onResolve({ filter: /.*/ }, (args) => {
            if (args.path === indexPath) {
              return { path: indexPath };
            }
            return { path: args.path, namespace: 'stub' };
          });
          pluginBuild.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents:
              'const noop = () => null; export default noop; export const Fragment = noop; export const jsx = noop; export const jsxs = noop; export const useCallback = noop; export const useEffect = noop; export const useMemo = noop; export const useRef = noop; export const useState = noop; export const useSyncExternalStore = noop; export const Columns2 = noop; export const CopyCheck = noop; export const Eraser = noop; export const Maximize2 = noop; export const Minimize2 = noop; export const Plus = noop; export const Rows2 = noop; export const TerminalSquare = noop; export const X = noop; export const Group = noop; export const Panel = noop; export const Separator = noop; export const PanelLayoutButtons = noop; export const Button = noop; export const isTerminalActionReady = noop; export const usePanelActionHandlers = noop; export const LazyPluginSlotHost = noop; export const formatShortcutBinding = noop; export const getShortcutBinding = noop; export const matchShortcut = noop; export const shortcutInputFromKeyboardEvent = noop; export const getRuntimeShortcutPreferences = noop; export const subscribeRuntimeShortcutPreferences = noop; export const useUiTranslation = noop; export const useTerminalRunConsumer = noop; export const useTerminalWorkspace = noop; export const getTerminalClient = noop; export const readTerminalCopyOnSelect = noop; export const writeTerminalCopyOnSelect = noop; export const QuickCommandsMenu = noop; export const TerminalProfileMenu = noop; export const SshHostsMenu = noop; export const TerminalConnectionStatus = noop; export const TerminalViewport = noop; export const terminalErrorMessage = noop; export const terminalStateKeys = {}; export const terminalUnavailableKeys = {};',
            loader: 'js',
          }));
        },
      },
    ],
  });
  const code = result.outputFiles[0]?.text ?? '';
  const mod = (await import(
    `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`
  )) as {
    applyTerminalFullscreenToggle: (options: {
      readonly expanded: boolean;
      readonly fullscreen: boolean;
      readonly onRequestExpand: () => void;
      readonly setFullscreen: (updater: (prev: boolean) => boolean) => void;
      readonly focus?: () => void;
    }) => void;
  };
  return mod.applyTerminalFullscreenToggle;
}

test('applyTerminalFullscreenToggle calls onRequestExpand when entering fullscreen from expanded state', async () => {
  const applyTerminalFullscreenToggle = await loadApplyTerminalFullscreenToggle();
  let expandCalls = 0;
  let focusCalls = 0;
  let fullscreen = false;

  applyTerminalFullscreenToggle({
    expanded: true,
    fullscreen,
    onRequestExpand: () => {
      expandCalls += 1;
    },
    setFullscreen: (updater) => {
      fullscreen = updater(fullscreen);
    },
    focus: () => {
      focusCalls += 1;
    },
  });

  assert.equal(expandCalls, 1);
  assert.equal(fullscreen, true);
  assert.equal(focusCalls, 1);

  // Exiting fullscreen must NOT call onRequestExpand again
  applyTerminalFullscreenToggle({
    expanded: false,
    fullscreen,
    onRequestExpand: () => {
      expandCalls += 1;
    },
    setFullscreen: (updater) => {
      fullscreen = updater(fullscreen);
    },
    focus: () => {
      focusCalls += 1;
    },
  });

  assert.equal(expandCalls, 1);
  assert.equal(fullscreen, false);
  assert.equal(focusCalls, 2);

  // Verify both capture-phase shortcut and toolbar button invoke the shared toggleFullscreen callback
  const source = readFileSync(indexPath, 'utf8');
  assert.match(source, /event\.stopImmediatePropagation\(\);\s*toggleFullscreen\(\);/);
  assert.match(source, /onClick=\{toggleFullscreen\}/);
});
