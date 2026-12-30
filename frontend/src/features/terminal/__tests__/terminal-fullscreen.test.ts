/**
 * @file 验证终端全屏切换在快捷键与工具栏按钮路径下同步调用 onRequestExpand。
 * @implementation 通过 esbuild 编译 index.tsx 及其 view/terminal-panel-shortcuts 导出的 applyTerminalFullscreenToggle，校验展开态进入全屏会先触发 onRequestExpand、退出全屏不误调，并验证快捷键与顶栏按钮共用 toggleFullscreen。
 * @updated 2026-12-26T06:46:00-08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const indexPath = resolve(here, '../index.tsx');
const shortcutsPath = resolve(here, '../view/terminal-panel-shortcuts.ts');
const headerPath = resolve(here, '../view/terminal-header.tsx');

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
    tsconfig: resolve(here, '../../../../tsconfig.json'),
    plugins: [
      {
        name: 'stub-dependencies-except-index',
        setup(pluginBuild) {
          pluginBuild.onResolve({ filter: /.*/ }, (args) => {
            if (args.path === indexPath) {
              return { path: indexPath };
            }
            if (args.path === './view/terminal-panel-shortcuts') {
              return { path: shortcutsPath };
            }
            return { path: args.path, namespace: 'stub' };
          });
          pluginBuild.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents:
              'const noop = () => null; export default noop; export const Fragment = noop; export const jsx = noop; export const jsxs = noop; export const useCallback = noop; export const useEffect = noop; export const useMemo = noop; export const useRef = noop; export const useState = noop; export const useSyncExternalStore = noop; export const isTerminalActionReady = noop; export const usePanelActionHandlers = noop; export const formatShortcutBinding = noop; export const getShortcutBinding = noop; export const matchShortcut = noop; export const shortcutInputFromKeyboardEvent = noop; export const getRuntimeShortcutPreferences = noop; export const subscribeRuntimeShortcutPreferences = noop; export const isShortcutRecordingActive = noop; export const useUiTranslation = noop; export const useTerminalRunConsumer = noop; export const useTerminalWorkspace = noop; export const activateTerminalRuntime = noop; export const disposeTerminalClients = noop; export const forgetTerminalClient = noop; export const getTerminalClient = noop; export const reconcileTerminalClients = noop; export const TerminalClientSession = noop; export const readTerminalCopyOnSelect = noop; export const writeTerminalCopyOnSelect = noop; export const terminalUnavailableKeys = {}; export const TerminalFullscreenBar = noop; export const TerminalHeader = noop; export const TerminalSplitView = noop;',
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
  const indexSource = readFileSync(indexPath, 'utf8');
  const headerSource = readFileSync(headerPath, 'utf8');
  assert.match(indexSource, /event\.stopImmediatePropagation\(\);\s*toggleFullscreen\(\);/);
  assert.match(indexSource, /onToggleFullscreen=\{toggleFullscreen\}/);
  assert.match(headerSource, /onClick=\{onToggleFullscreen\}/);
});

test('terminal fullscreen window capture handler stops immediate propagation before lower-priority listeners', () => {
  const indexSource = readFileSync(indexPath, 'utf8');
  assert.match(indexSource, /window\.addEventListener\('keydown',\s*onCaptureKeyDown,\s*true\);/);
  assert.match(indexSource, /event\.preventDefault\(\);\s*event\.stopImmediatePropagation\(\);/);

  const target = new EventTarget();
  const calls: string[] = [];

  target.addEventListener(
    'keydown',
    (event) => {
      calls.push('terminal-fullscreen-capture');
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
  target.addEventListener(
    'keydown',
    () => {
      calls.push('lower-priority-capture');
    },
    true,
  );
  target.addEventListener('keydown', () => {
    calls.push('bubble');
  });

  const event = new Event('keydown', { cancelable: true, bubbles: true });
  target.dispatchEvent(event);

  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(calls, ['terminal-fullscreen-capture']);
});
