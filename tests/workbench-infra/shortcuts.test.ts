/**
 * @file 验证快捷键匹配、继承规则和独立设置的持久化。
 * @implementation 使用平台键盘事件、真实 HTTP 和临时 SQLite，验证快捷偏好、请求保护、精确路由匹配及重启和损坏恢复。
 * @updated 2026-12-29T08:42:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { z } from 'zod';
import { createApp } from '../../server/app.js';
import { desktopPairingHeader } from '../../shared/desktop/host.js';
import { desktopShortcutRegistrationSchema } from '../../shared/desktop/shortcuts.js';
import {
  defaultBindings,
  defaultEditorBindingsMac,
  defaultEditorBindingsOther,
} from '../../shared/shortcuts/defaults.js';
import { bindingMask, shortcutPlatforms } from '../../shared/shortcuts/types.js';
import {
  formatShortcutBinding,
  getNavigationKey,
  getShortcutBinding,
  matchShortcut,
  resolveShortcutBindings,
  shortcutBindingSchema,
  shortcutInputFromKeyboardEvent,
  shortcutPreferencesSchema,
  type ShortcutKeyInput,
  type ShortcutBinding,
  type ShortcutPreferences,
} from '../../shared/shortcuts.js';

const defaults = {
  version: 1,
  enabled: true,
  singleKeyLeaderEnabled: true,
  bindings: {},
  navigation: {},
  editorBindings: {},
  editorKeymapMode: 'default',
} as const;
const root = fileURLToPath(new URL('../../', import.meta.url));
const endpoint = '/api/settings/shortcuts';

test('matches the physical key with exact platform modifiers and ignores composing events', () => {
  const binding = { code: 'Semicolon', modifiers: ['Mod'] } as const;
  const press: ShortcutKeyInput = {
    code: 'Semicolon',
    key: 'ö',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
  };
  const shortcut = { ...binding, modifiers: [...binding.modifiers] };
  assert.equal(matchShortcut(press, shortcut, 'other'), true);
  assert.equal(matchShortcut(press, shortcut, 'mac'), false);
  assert.equal(matchShortcut({ ...press, ctrlKey: false, metaKey: true }, shortcut, 'mac'), true);
  assert.equal(formatShortcutBinding(shortcut, 'other'), 'Ctrl+;');
  assert.equal(formatShortcutBinding(shortcut, 'mac'), '⌘;');
  for (const change of [
    { code: 'Quote' },
    { key: 'Process' },
    { key: 'Dead' },
    { keyCode: 229 },
    { repeat: true },
    { isComposing: true },
    { altGraph: true },
    { shiftKey: true },
    { altKey: true },
    { metaKey: true },
    { defaultPrevented: true },
  ]) {
    assert.equal(matchShortcut({ ...press, ...change }, shortcut, 'other'), false);
  }
  const input = shortcutInputFromKeyboardEvent({
    ...press,
    repeat: false,
    isComposing: false,
    keyCode: 0,
    defaultPrevented: false,
    getModifierState: (key) => key === 'AltGraph',
  });
  assert.equal(input.altGraph, true);
  assert.equal(matchShortcut(input, shortcut, 'other'), false);
});

test('inherits omitted bindings, supports explicit unbinding, and disables all entry points', () => {
  const overrides = shortcutPreferencesSchema.parse({
    ...defaults,
    bindings: { 'sessions.switch': null },
    navigation: { 'shortcuts.settings': null, 'future.action': 'w' },
  });
  assert.deepEqual(getShortcutBinding(overrides, 'shortcuts.navigator'), {
    code: 'Semicolon',
    modifiers: ['Mod', 'Shift'],
  });
  assert.equal(getShortcutBinding(overrides, 'sessions.switch'), null);
  assert.equal(getShortcutBinding(overrides, 'panels.git'), null);
  assert.equal(getNavigationKey(overrides, 'sessions.switch'), 'S');
  assert.equal(getNavigationKey(overrides, 'shortcuts.settings'), null);
  assert.equal(getNavigationKey(overrides, 'future.action'), 'W');
  assert.equal(getNavigationKey(overrides, 'tickets.create'), 'N');
  assert.equal(getNavigationKey(overrides, 'tickets.search'), 'F');
  assert.deepEqual(
    resolveShortcutBindings(overrides).map(({ commandId }) => commandId),
    [
      'shortcuts.navigator',
      'rail.quickJump',
      'quickActions.open',
      'view.chat',
      'view.tickets',
      'terminal.fullscreen',
      'panel.toggleFullscreen',
      'panel.close',
    ],
  );
  const disabled = { ...overrides, enabled: false };
  assert.equal(getShortcutBinding(disabled, 'shortcuts.navigator'), null);
  assert.equal(getNavigationKey(disabled, 'sessions.switch'), null);
  assert.deepEqual(resolveShortcutBindings(disabled), []);
});

test('panel and rail quick-jump default shortcuts are valid and have zero conflicts with global or editor defaults', () => {
  for (const id of ['rail.quickJump', 'panel.toggleFullscreen', 'panel.close'] as const) {
    const binding = defaultBindings[id];
    assert.ok(binding, `Missing default binding for ${id}`);
    assert.equal(
      shortcutBindingSchema.safeParse(binding).success,
      true,
      `${id} failed schema validation`,
    );
    for (const platform of shortcutPlatforms) {
      const sig = `${binding.code}:${bindingMask(binding.modifiers, platform)}`;
      const editorDefaults =
        platform === 'mac' ? defaultEditorBindingsMac : defaultEditorBindingsOther;
      for (const [otherId, otherBinding] of Object.entries({
        ...defaultBindings,
        ...editorDefaults,
      })) {
        if (otherId === id) continue;
        const otherSig = `${otherBinding.code}:${bindingMask(otherBinding.modifiers, platform)}`;
        assert.notEqual(sig, otherSig, `${id} conflicts with ${otherId} on ${platform}`);
      }
    }
  }
});

test('rejects duplicate effective shortcuts and protects existing keyboard commands', () => {
  for (const binding of [
    { code: 'KeyH', modifiers: [] },
    { code: 'ControlLeft', modifiers: ['Mod'] },
    { code: 'Semicolon', modifiers: ['Control', 'Alt'] },
    { code: 'Semicolon', modifiers: ['Mod', 'Alt'] },
    { code: 'Semicolon', modifiers: ['Mod', 'Control'] },
    { code: 'Semicolon', modifiers: ['Shift', 'Shift'] },
    { code: 'KeyQ', modifiers: ['Alt', 'Shift'] },
    { code: 'Enter', modifiers: ['Control'] },
    { code: 'Enter', modifiers: ['Meta'] },
    { code: 'Enter', modifiers: ['Alt'] },
    { code: 'KeyW', modifiers: ['Mod'] },
    { code: 'KeyQ', modifiers: ['Mod'] },
    { code: 'KeyI', modifiers: ['Meta', 'Alt'] },
    { code: 'KeyA', modifiers: ['Control', 'Shift'] },
    { code: 'NumpadAdd', modifiers: ['Control'] },
    { code: 'KeyD', modifiers: ['Alt'] },
    { code: 'Comma', modifiers: ['Mod'] },
    { code: 'Tab', modifiers: ['Alt'] },
  ]) {
    assert.equal(shortcutBindingSchema.safeParse(binding).success, false, JSON.stringify(binding));
  }
  const withConflicts = {
    ...defaults,
    bindings: { 'future.action': { code: 'Semicolon', modifiers: ['Control'] } },
    navigation: { 'future.action': 'g' },
  };
  const result = shortcutPreferencesSchema.safeParse(withConflicts);
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues.map((issue) => issue.path).sort(), [
    ['bindings', 'future.action'],
    ['navigation', 'future.action'],
  ]);
  assert.deepEqual(result.error.issues.map((issue) => issue.message).sort(), [
    'DUPLICATE_BINDING',
    'DUPLICATE_NAVIGATION',
  ]);
  assert.equal(
    shortcutPreferencesSchema.safeParse({
      ...withConflicts,
      bindings: { ...withConflicts.bindings, 'sessions.switch': null },
      navigation: { ...withConflicts.navigation, 'panels.git': null },
    }).success,
    true,
  );
  for (const settings of [
    { extra: true },
    { version: 2 },
    { navigation: { 'future.action': 'xy' } },
  ]) {
    assert.equal(shortcutPreferencesSchema.safeParse({ ...defaults, ...settings }).success, false);
  }
  const oversized = Object.fromEntries(
    Array.from({ length: 129 }, (_, i) => [`future.item${i}`, null]),
  );
  assert.equal(
    shortcutPreferencesSchema.safeParse({ ...defaults, bindings: oversized }).success,
    false,
  );
});

test('preserves terminal control bytes, browser navigation, and text selection in native registration', () => {
  const reserved: ShortcutBinding[] = [
    ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (letter): ShortcutBinding => ({
      code: `Key${letter}`,
      modifiers: ['Control'],
    })),
    ...['BracketLeft', 'BracketRight', 'Backslash'].map((code): ShortcutBinding => ({
      code,
      modifiers: ['Control'],
    })),
    { code: 'BracketLeft', modifiers: ['Meta'] },
    { code: 'BracketRight', modifiers: ['Meta'] },
    { code: 'BracketRight', modifiers: ['Mod'] },
    { code: 'Home', modifiers: ['Control', 'Shift'] },
    { code: 'End', modifiers: ['Control', 'Shift'] },
    { code: 'KeyO', modifiers: ['Control', 'Shift'] },
    { code: 'KeyB', modifiers: ['Meta', 'Alt'] },
    { code: 'KeyT', modifiers: ['Alt', 'Shift'] },
    { code: 'KeyN', modifiers: ['Alt'] },
    { code: 'Digit8', modifiers: ['Alt'] },
    { code: 'Backquote', modifiers: ['Alt'] },
    { code: 'Numpad5', modifiers: ['Alt'] },
  ];
  const registration = (binding: ShortcutBinding) => ({
    revision: 'test-1',
    bindings: [{ commandId: 'future.action', binding }],
  });
  for (const binding of reserved) {
    assert.equal(shortcutBindingSchema.safeParse(binding).success, false, JSON.stringify(binding));
    assert.equal(desktopShortcutRegistrationSchema.safeParse(registration(binding)).success, false);
  }
  for (const modifiers of [['Mod'], ['Mod', 'Shift']] as const) {
    const binding = { code: 'Semicolon', modifiers: [...modifiers] };
    assert.equal(desktopShortcutRegistrationSchema.safeParse(registration(binding)).success, true);
  }
});

test('shortcut settings retain shared request guards and exact route matching', async () => {
  const data = await mkdtemp(join(tmpdir(), 'atelier-shortcuts-http-'));
  const desktopPairing = 'shortcut-settings-http-fixture';
  const app = await createApp({ root, data, desktopPairing });
  try {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    const pairingHeaders = { [desktopPairingHeader]: desktopPairing };
    const bootstrap = await fetch(origin + '/api/bootstrap', { headers: pairingHeaders });
    assert.equal(bootstrap.status, 200);
    const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await bootstrap.json());
    const headers = {
      ...pairingHeaders,
      'content-type': 'application/json',
      'x-atelier-token': csrfToken,
    };
    const saved = { ...defaults, enabled: false };
    const patch = { method: 'PATCH', body: JSON.stringify(saved) };
    const failure = async (path: string, init: RequestInit, status: number, code: string) => {
      const response = await fetch(origin + path, init);
      const value: unknown = await response.json();
      assert.equal(response.status, status, JSON.stringify(value));
      assert.equal(
        z.object({ error: z.object({ code: z.string() }) }).parse(value).error.code,
        code,
      );
    };

    await failure(endpoint, {}, 403, 'DESKTOP_PAIRING_REQUIRED');
    await failure(endpoint, { ...patch, headers: pairingHeaders }, 403, 'TOKEN_REQUIRED');
    await failure(
      endpoint,
      { ...patch, headers: { 'content-type': 'application/json', 'x-atelier-token': csrfToken } },
      403,
      'DESKTOP_PAIRING_REQUIRED',
    );
    await failure(
      endpoint,
      { ...patch, headers: { ...headers, origin: 'https://untrusted.invalid' } },
      403,
      'ORIGIN_DENIED',
    );
    const initial = await fetch(origin + endpoint, { headers });
    assert.equal(initial.status, 200);
    assert.deepEqual(await initial.json(), defaults);

    await failure(endpoint + '/other', { headers }, 404, 'NOT_FOUND');
    await failure(endpoint, { ...patch, headers, method: 'POST' }, 404, 'NOT_FOUND');
    await failure(
      endpoint,
      { ...patch, headers, body: JSON.stringify({ ...saved, version: 2 }) },
      400,
      'INVALID_INPUT',
    );
    assert.deepEqual(app.store.shortcutPreferences.read(), defaults);

    const updated = await fetch(origin + endpoint, { ...patch, headers });
    assert.equal(updated.status, 200);
    assert.deepEqual(await updated.json(), saved);
    const read = await fetch(origin + endpoint, { headers });
    assert.equal(read.status, 200);
    assert.deepEqual(await read.json(), saved);
    assert.deepEqual(app.store.shortcutPreferences.read(), saved);
  } finally {
    await app.close();
    await rm(data, { recursive: true, force: true });
  }
});

test('saves shortcuts independently across runtime restarts and recovers corrupt settings', async () => {
  const data = await mkdtemp(join(tmpdir(), 'atelier-shortcuts-'));
  let app = await createApp({ root, data });
  async function connect() {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    const { csrfToken } = z
      .object({ csrfToken: z.string() })
      .parse(await fetch(origin + '/api/bootstrap').then((response) => response.json()));
    return async (method = 'GET', body?: unknown, expected = 200) => {
      const response = await fetch(origin + endpoint, {
        method,
        headers: { 'content-type': 'application/json', 'x-atelier-token': csrfToken },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const value: unknown = await response.json();
      assert.equal(response.status, expected, JSON.stringify(value));
      return value;
    };
  }
  try {
    const layout = app.store.workspaceLayout.read();
    const modelPreferences = app.store.gitMultiCommitPreferences.read();
    let request = await connect();
    assert.deepEqual(await request(), defaults);
    const saved: ShortcutPreferences = {
      ...defaults,
      enabled: false,
      bindings: {
        'sessions.switch': null,
        'future.action': { code: 'KeyY', modifiers: ['Alt', 'Shift'] },
      },
      navigation: { 'panels.git': 'W', 'composer.focus': null },
    };
    assert.deepEqual(await request('PATCH', saved), saved);
    await request('PATCH', { ...saved, navigation: { 'future.action': 'J' } }, 400);
    assert.deepEqual(await request(), saved);
    await app.close();
    app = await createApp({ root, data });
    request = await connect();
    assert.deepEqual(await request(), saved);
    assert.deepEqual(app.store.workspaceLayout.read(), layout);
    assert.deepEqual(app.store.gitMultiCommitPreferences.read(), modelPreferences);
    app.store.db
      .prepare('UPDATE settings SET value=? WHERE key=?')
      .run('{broken', 'shortcut-preferences-v1');
    assert.deepEqual(await request(), defaults);
  } finally {
    await app.close();
    await rm(data, { recursive: true, force: true });
  }
});

test('validates editorBindings and editorKeymapMode with backward compatibility and conflict checks', async () => {
  const mod = (await import('../../shared/shortcuts.js')) as Record<string, unknown>;
  assert.ok(mod.editorShortcutBindingSchema, 'editorShortcutBindingSchema must be exported');
  assert.equal(typeof mod.getEditorShortcutBinding, 'function');
  assert.equal(typeof mod.matchEditorShortcutBinding, 'function');
  assert.ok(Array.isArray(mod.EDITOR_SHORTCUT_COMMAND_IDS));

  const editorSchema = mod.editorShortcutBindingSchema as {
    safeParse: (v: unknown) => { success: boolean };
  };
  // Editor-valid bindings including bare F8, Shift+F8, Alt+Z, Mod+L, Ctrl+-
  assert.equal(editorSchema.safeParse({ code: 'F8', modifiers: [] }).success, true);
  assert.equal(editorSchema.safeParse({ code: 'F8', modifiers: ['Shift'] }).success, true);
  assert.equal(editorSchema.safeParse({ code: 'KeyZ', modifiers: ['Alt'] }).success, true);
  assert.equal(editorSchema.safeParse({ code: 'KeyL', modifiers: ['Mod'] }).success, true);
  assert.equal(editorSchema.safeParse({ code: 'Minus', modifiers: ['Control'] }).success, true);

  // Unsafe core editing keys must be rejected
  assert.equal(editorSchema.safeParse({ code: 'KeyC', modifiers: ['Mod'] }).success, false);
  assert.equal(editorSchema.safeParse({ code: 'KeyV', modifiers: ['Mod'] }).success, false);
  assert.equal(editorSchema.safeParse({ code: 'KeyZ', modifiers: ['Mod'] }).success, false);
  assert.equal(editorSchema.safeParse({ code: 'KeyA', modifiers: [] }).success, false);
  assert.equal(editorSchema.safeParse({ code: 'Escape', modifiers: [] }).success, false);

  // Legacy v1 payload without editorBindings / editorKeymapMode still parses cleanly
  const legacyParsed = shortcutPreferencesSchema.parse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
  }) as Record<string, unknown>;
  assert.deepEqual(legacyParsed.editorBindings, {});
  assert.equal(legacyParsed.editorKeymapMode, 'default');

  // Duplicate editor bindings must fail validation
  const dupEditor = shortcutPreferencesSchema.safeParse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
    editorKeymapMode: 'vim',
    editorBindings: {
      'editor.toggleWordWrap': { code: 'KeyY', modifiers: ['Alt'] },
      'editor.revealInExplorer': { code: 'KeyY', modifiers: ['Alt'] },
    },
  });
  assert.equal(dupEditor.success, false);

  // Conflict with active global binding (Mod+Shift+K is quickActions.open) must fail
  const globalConflict = shortcutPreferencesSchema.safeParse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
    editorKeymapMode: 'default',
    editorBindings: {
      'editor.toggleWordWrap': { code: 'KeyK', modifiers: ['Mod', 'Shift'] },
    },
  });
  assert.equal(globalConflict.success, false);

  // Valid custom editor binding & null disable
  const validCustom = shortcutPreferencesSchema.parse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
    editorKeymapMode: 'vim',
    editorBindings: {
      'editor.toggleWordWrap': { code: 'KeyU', modifiers: ['Alt', 'Shift'] },
      'editor.copyRelativePath': null,
    },
  });
  const getEditorShortcutBinding = mod.getEditorShortcutBinding as (
    prefs: ShortcutPreferences,
    id: string,
    platform: 'mac' | 'other',
  ) => { code: string; modifiers: string[] } | null;
  assert.deepEqual(getEditorShortcutBinding(validCustom, 'editor.toggleWordWrap', 'mac'), {
    code: 'KeyU',
    modifiers: ['Alt', 'Shift'],
  });
  assert.equal(getEditorShortcutBinding(validCustom, 'editor.copyRelativePath', 'mac'), null);
  // Platform-specific default for navigateBack
  assert.deepEqual(getEditorShortcutBinding(validCustom, 'editor.navigateBack', 'mac'), {
    code: 'Minus',
    modifiers: ['Control'],
  });
  assert.deepEqual(getEditorShortcutBinding(validCustom, 'editor.navigateBack', 'other'), {
    code: 'ArrowLeft',
    modifiers: ['Alt'],
  });
});

test('rejects rebinding a global shortcut onto an unoverridden default editor shortcut', () => {
  const result = shortcutPreferencesSchema.safeParse({
    version: 1,
    enabled: true,
    bindings: {
      'workbench.toggleSidebar': { code: 'KeyF', modifiers: ['Mod', 'Shift'] },
    },
    navigation: {},
    editorBindings: {},
    editorKeymapMode: 'default',
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(
      result.error.issues.some(
        (issue) =>
          issue.message === 'DUPLICATE_BINDING' &&
          issue.path[0] === 'bindings' &&
          issue.path[1] === 'workbench.toggleSidebar',
      ),
    );
  }
});

test('validates editorVimOptions with backward-compatible defaults and partial overrides', async () => {
  const mod = (await import('../../shared/shortcuts.js')) as Record<string, unknown>;
  assert.equal(typeof mod.resolveEditorVimOptions, 'function');
  const resolveEditorVimOptions = mod.resolveEditorVimOptions as (
    options?: Record<string, unknown>,
  ) => {
    relativeLineNumbers: boolean;
    commentOperator: boolean;
    systemClipboard: boolean;
    tabNavigation: boolean;
    escapeClearsSearch: boolean;
    insertEscapeSequence: 'off' | 'jk' | 'jj';
  };

  // Backward compatibility: omitting editorVimOptions succeeds and resolves all defaults
  const legacy = shortcutPreferencesSchema.parse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
  });
  assert.deepEqual(resolveEditorVimOptions(legacy.editorVimOptions), {
    relativeLineNumbers: true,
    commentOperator: true,
    systemClipboard: true,
    tabNavigation: true,
    escapeClearsSearch: true,
    insertEscapeSequence: 'off',
  });

  // Partial override merges cleanly with defaults
  const partial = shortcutPreferencesSchema.parse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
    editorKeymapMode: 'vim',
    editorVimOptions: {
      relativeLineNumbers: false,
      insertEscapeSequence: 'jk',
    },
  });
  assert.deepEqual(resolveEditorVimOptions(partial.editorVimOptions), {
    relativeLineNumbers: false,
    commentOperator: true,
    systemClipboard: true,
    tabNavigation: true,
    escapeClearsSearch: true,
    insertEscapeSequence: 'jk',
  });

  // Rejects unknown option keys and invalid escape sequence values
  assert.equal(
    shortcutPreferencesSchema.safeParse({
      version: 1,
      enabled: true,
      bindings: {},
      navigation: {},
      editorVimOptions: { insertEscapeSequence: 'xx' },
    }).success,
    false,
  );
  assert.equal(
    shortcutPreferencesSchema.safeParse({
      version: 1,
      enabled: true,
      bindings: {},
      navigation: {},
      editorVimOptions: { unknownFlag: true },
    }).success,
    false,
  );
});

test('singleKeyLeaderEnabled defaults to true for legacy payloads and persists explicit false', () => {
  const legacyParsed = shortcutPreferencesSchema.parse({
    version: 1,
    enabled: true,
    bindings: {},
    navigation: {},
  });
  assert.equal(legacyParsed.singleKeyLeaderEnabled, true);

  const disabledLeader = shortcutPreferencesSchema.parse({
    version: 1,
    enabled: true,
    singleKeyLeaderEnabled: false,
    bindings: {},
    navigation: {},
  });
  assert.equal(disabledLeader.singleKeyLeaderEnabled, false);
});

test('singleKeyLeaderEnabled false persists via HTTP PATCH across restart and rejects partial PATCH', async () => {
  const data = await mkdtemp(join(tmpdir(), 'atelier-leader-persist-'));
  let app = await createApp({ root, data });
  async function connect() {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    const { csrfToken } = z
      .object({ csrfToken: z.string() })
      .parse(await fetch(origin + '/api/bootstrap').then((response) => response.json()));
    return async (method = 'GET', body?: unknown, expected = 200) => {
      const response = await fetch(origin + endpoint, {
        method,
        headers: { 'content-type': 'application/json', 'x-atelier-token': csrfToken },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const value: unknown = await response.json();
      assert.equal(response.status, expected, JSON.stringify(value));
      return value;
    };
  }
  try {
    let request = await connect();
    const patched = (await request('PATCH', {
      version: 1,
      enabled: true,
      singleKeyLeaderEnabled: false,
      bindings: {},
      navigation: {},
    })) as ShortcutPreferences;
    assert.equal(patched.singleKeyLeaderEnabled, false);

    // Partial PATCH without required full-document fields must be rejected
    await request('PATCH', { singleKeyLeaderEnabled: true }, 400);

    await app.close();
    app = await createApp({ root, data });
    request = await connect();
    const loaded = (await request()) as ShortcutPreferences;
    assert.equal(loaded.singleKeyLeaderEnabled, false);
  } finally {
    await app.close();
    await rm(data, { recursive: true, force: true });
  }
});
