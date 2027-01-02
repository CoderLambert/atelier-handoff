/**
 * @file 验证共享层拆解后的边界回归与契约兼容性。
 * @implementation 覆盖 validateUiSpec（security/element/action 子模块）、shortcuts（defaults/validation/matching 子模块）、shared/types 薄入口以及四大 i18n 目录聚合导出。
 * @updated 2026-12-26T02:20:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogs, createUiI18n } from '#shared/i18n/index.js';
import {
  defaultEditorVimOptions,
  defaultShortcutPreferences,
  EDITOR_SHORTCUT_COMMAND_IDS,
  editorShortcutBindingSchema,
  formatShortcutBinding,
  getDefaultEditorBinding,
  getEditorShortcutBinding,
  getNavigationKey,
  getShortcutBinding,
  matchEditorShortcutBinding,
  matchShortcut,
  resolveEditorShortcutBindings,
  resolveEditorVimOptions,
  resolveShortcutBindings,
  shortcutBindingSchema,
  shortcutCommandIdSchema,
  shortcutInputFromKeyboardEvent,
  shortcutPreferencesSchema,
} from '#shared/shortcuts.js';
import {
  activeStatuses,
  artifactSchema,
  attachmentImageMime,
  emptyDraft,
  maxImageAttachmentBytes,
  runEventSchema,
  runStatuses,
} from '#shared/types.js';
import {
  asRenderableSpec,
  isSafeHttpUrl,
  isSafeProjectRelativePath,
  MAX_UI_ELEMENTS,
  MAX_UI_TREE_DEPTH,
  normalizeUiElement,
  parseRenderUiTitleFromInput,
  parseRenderUiToolOutput,
  validateUiSpec,
} from '#shared/ui-catalog/validate.js';
import { checkCatalog } from '../../scripts/checks/i18n.mjs';

test('validateUiSpec security sub-module rejects non-objects, circular JSON, excessive elements, and deep trees', () => {
  assert.equal(validateUiSpec(null).ok, false);
  assert.equal(validateUiSpec('not-an-object').ok, false);

  const circular: Record<string, unknown> = { root: 'r', elements: {} };
  circular.self = circular;
  const circularResult = validateUiSpec(circular);
  assert.equal(circularResult.ok, false);

  // Exceed MAX_UI_ELEMENTS
  const tooManyElements: Record<string, unknown> = {
    root: { type: 'Stack', props: { gap: 'sm' }, children: ['n1'] },
  };
  for (let i = 1; i <= MAX_UI_ELEMENTS; i++) {
    tooManyElements[`n${i}`] = { type: 'Text', props: { text: `item-${i}` } };
  }
  const countResult = validateUiSpec({ root: 'root', elements: tooManyElements });
  assert.equal(countResult.ok, false);
  assert.ok(countResult.issues.some((issue) => issue.path === 'elements'));

  // Exceed MAX_UI_TREE_DEPTH
  const deepElements: Record<string, unknown> = {};
  const depth = MAX_UI_TREE_DEPTH + 1;
  for (let i = 1; i <= depth; i++) {
    deepElements[`d${i}`] =
      i < depth
        ? { type: 'Stack', props: { gap: 'sm' }, children: [`d${i + 1}`] }
        : { type: 'Text', props: { text: 'leaf' } };
  }
  const deepResult = validateUiSpec({ root: 'd1', elements: deepElements });
  assert.equal(deepResult.ok, false);
  assert.ok(deepResult.issues.some((issue) => issue.message.includes('嵌套深度')));

  // Root with visible condition (top-level and nested in props)
  const rootVisibleResult = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Text', props: { text: 'hi' }, visible: { $state: '/show' } },
    },
  });
  assert.equal(rootVisibleResult.ok, false);
  assert.ok(rootVisibleResult.issues.some((issue) => issue.path === 'elements.root.visible'));

  const nestedVisibleResult = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Text', props: { text: 'hi', visible: { $state: '/show' } } },
    },
  });
  assert.equal(nestedVisibleResult.ok, false);
  assert.ok(nestedVisibleResult.issues.some((issue) => issue.path === 'elements.root.visible'));
});

test('validateUiSpec element & action sub-modules enforce event alias conflicts, watch caps, and pointer/path/URL safety', () => {
  // URL & relative path helpers
  assert.equal(isSafeHttpUrl('https://example.com/a?b=1'), true);
  assert.equal(isSafeHttpUrl('http://localhost:3000'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('file:///etc/passwd'), false);
  assert.equal(isSafeHttpUrl('not a url'), false);

  assert.equal(isSafeProjectRelativePath('src/index.ts'), true);
  assert.equal(isSafeProjectRelativePath('/etc/passwd'), false);
  assert.equal(isSafeProjectRelativePath('\\windows\\system32'), false);
  assert.equal(isSafeProjectRelativePath('C:\\secret.txt'), false);
  assert.equal(isSafeProjectRelativePath('../outside.ts'), false);
  assert.equal(isSafeProjectRelativePath('src/\0evil.ts'), false);
  assert.equal(isSafeProjectRelativePath('a'.repeat(501)), false);

  // Duplicate on in element and props + conflicting event aliases
  const duplicateOn = validateUiSpec({
    root: 'btn',
    elements: {
      btn: {
        type: 'Button',
        props: {
          label: 'Run',
          on: { press: { action: 'copy_text', params: { text: 'a' } } },
        },
        on: { press: { action: 'copy_text', params: { text: 'b' } } },
      },
    },
  });
  assert.equal(duplicateOn.ok, false);
  assert.ok(duplicateOn.issues.some((issue) => issue.path === 'elements.btn.on'));

  const aliasConflict = validateUiSpec({
    root: 'btn',
    elements: {
      btn: {
        type: 'Button',
        props: { label: 'Run' },
        on: {
          click: { action: 'copy_text', params: { text: 'a' } },
          press: { action: 'copy_text', params: { text: 'b' } },
        },
      },
    },
  });
  assert.equal(aliasConflict.ok, false);
  assert.ok(aliasConflict.issues.some((issue) => issue.message.includes('均映射到')));

  // Unsafe statePath in setState & watch path caps
  const unsafeState = validateUiSpec({
    root: 'btn',
    elements: {
      btn: {
        type: 'Button',
        props: { label: 'Mutate' },
        on: {
          press: { action: 'setState', params: { statePath: '/__proto__/polluted', value: true } },
        },
      },
    },
  });
  assert.equal(unsafeState.ok, false);
  assert.ok(
    unsafeState.issues.some((issue) => issue.path === 'elements.btn.on.press.params.statePath'),
  );

  const tooManyWatchPaths: Record<string, unknown> = {};
  for (let i = 0; i < 11; i++) {
    tooManyWatchPaths[`/field${i}`] = {
      action: 'setState',
      params: { statePath: `/out${i}`, value: i },
    };
  }
  const watchCapResult = validateUiSpec({
    root: 'card',
    elements: {
      card: {
        type: 'Text',
        props: { text: 'Watch' },
        watch: tooManyWatchPaths,
      },
    },
  });
  assert.equal(watchCapResult.ok, false);
  assert.ok(watchCapResult.issues.some((issue) => issue.message.includes('不能超过 10 条')));

  // normalizeUiElement & parseRenderUiToolOutput / parseRenderUiTitleFromInput
  const normalized = normalizeUiElement({
    type: 'Button',
    label: 'Go',
    props: { on: { click: { action: 'copy_text', params: { text: 'ok' } } } },
  });
  assert.deepEqual(normalized.on, {
    press: { action: 'copy_text', params: { text: 'ok' } },
  });
  assert.equal(parseRenderUiToolOutput('').ok, false);
  assert.equal(parseRenderUiToolOutput('{bad json').ok, false);
  assert.equal(parseRenderUiToolOutput('{"ok":false}').ok, false);
  assert.equal(parseRenderUiTitleFromInput('{"title":"  Summary  "}'), 'Summary');
  assert.equal(parseRenderUiTitleFromInput('{"title":"Partial Title","spec":'), 'Partial Title');
  assert.equal(parseRenderUiTitleFromInput('   '), undefined);

  const valid = validateUiSpec({
    root: 'root',
    elements: { root: { type: 'Text', props: { content: 'OK' } } },
  });
  assert.equal(valid.ok, true);
  assert.equal(asRenderableSpec(valid.spec), valid.spec);
});

test('shortcuts split modules preserve matching, formatting, conflict detection, and defaults', () => {
  // Platform-specific default editor bindings & defensive copy
  const macBack = getDefaultEditorBinding('editor.navigateBack', 'mac');
  const otherBack = getDefaultEditorBinding('editor.navigateBack', 'other');
  assert.deepEqual(macBack, { code: 'Minus', modifiers: ['Control'] });
  assert.deepEqual(otherBack, { code: 'ArrowLeft', modifiers: ['Alt'] });
  assert.equal(getDefaultEditorBinding('editor.nonexistent', 'mac'), null);

  // Format across platforms
  assert.equal(formatShortcutBinding({ code: 'KeyK', modifiers: ['Mod', 'Shift'] }, 'mac'), '⇧⌘K');
  assert.equal(
    formatShortcutBinding({ code: 'KeyK', modifiers: ['Mod', 'Shift'] }, 'other'),
    'Ctrl+Shift+K',
  );
  assert.equal(
    formatShortcutBinding({ code: 'Backquote', modifiers: ['Mod', 'Shift'] }, 'other'),
    'Ctrl+Shift+`',
  );
  assert.equal(formatShortcutBinding({ code: 'ArrowLeft', modifiers: ['Alt'] }, 'other'), 'Alt+←');

  // KeyboardEvent adapter & ignored states
  const input = shortcutInputFromKeyboardEvent({
    code: 'KeyK',
    key: 'K',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: true,
    repeat: false,
    isComposing: false,
    keyCode: 75,
    defaultPrevented: false,
    getModifierState: (name) => name === 'AltGraph',
  });
  assert.equal(input.altGraph, true);
  assert.equal(matchShortcut(input, { code: 'KeyK', modifiers: ['Mod', 'Shift'] }, 'other'), false);
  assert.equal(
    matchShortcut(
      { ...input, altGraph: false, defaultPrevented: true },
      { code: 'KeyK', modifiers: ['Mod', 'Shift'] },
      'other',
    ),
    false,
  );
  assert.equal(
    matchShortcut(
      { ...input, altGraph: false, key: 'Dead' },
      { code: 'KeyK', modifiers: ['Mod', 'Shift'] },
      'other',
    ),
    false,
  );
  assert.equal(
    matchShortcut(
      { ...input, altGraph: false },
      { code: 'KeyK', modifiers: ['Mod', 'Shift'] },
      'other',
    ),
    true,
  );

  // Validation rules
  assert.equal(
    shortcutBindingSchema.safeParse({ code: 'KeyK', modifiers: ['Mod', 'Meta'] }).success,
    false,
  );
  assert.equal(
    shortcutBindingSchema.safeParse({ code: 'KeyC', modifiers: ['Control'] }).success,
    false,
  );
  assert.equal(editorShortcutBindingSchema.safeParse({ code: 'F8', modifiers: [] }).success, true);
  assert.equal(
    editorShortcutBindingSchema.safeParse({ code: 'KeyA', modifiers: [] }).success,
    false,
  );
  assert.equal(
    editorShortcutBindingSchema.safeParse({ code: 'KeyC', modifiers: ['Mod'] }).success,
    false,
  );
  assert.equal(shortcutCommandIdSchema.safeParse('toString').success, false);
  assert.equal(shortcutCommandIdSchema.safeParse('editor.quickOpen').success, true);

  // Too many overrides
  const manyNav: Record<string, null> = {};
  for (let i = 0; i < 129; i++) manyNav[`cmd.id${i}`] = null;
  const tooManyResult = shortcutPreferencesSchema.safeParse({
    ...defaultShortcutPreferences,
    navigation: manyNav,
  });
  assert.equal(tooManyResult.success, false);

  // Resolution & disabled state
  const disabledPrefs = { ...defaultShortcutPreferences, enabled: false };
  assert.equal(getShortcutBinding(disabledPrefs, 'quickActions.open'), null);
  assert.equal(getNavigationKey(disabledPrefs, 'view.chat'), null);
  assert.equal(getEditorShortcutBinding(disabledPrefs, 'editor.quickOpen', 'mac'), null);
  assert.deepEqual(resolveShortcutBindings(disabledPrefs), []);

  const enabledEditorMap = resolveEditorShortcutBindings(defaultShortcutPreferences, 'mac');
  assert.equal(Object.keys(enabledEditorMap).length, EDITOR_SHORTCUT_COMMAND_IDS.length);
  assert.equal(
    matchEditorShortcutBinding(
      {
        code: 'F8',
        key: 'F8',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      },
      defaultShortcutPreferences,
      'editor.nextDiagnostic',
      'other',
    ),
    true,
  );
  assert.deepEqual(resolveEditorVimOptions({ relativeLineNumbers: false }), {
    ...defaultEditorVimOptions,
    relativeLineNumbers: false,
  });
});

test('shared/types barrel and split i18n catalogs remain 100% compatible', () => {
  assert.ok(runStatuses.includes('running'));
  assert.ok(activeStatuses.includes('queued'));
  assert.deepEqual(emptyDraft(), {
    text: '',
    contextPaths: [],
    attachmentIds: [],
    mode: 'readonly',
  });
  assert.equal(maxImageAttachmentBytes, 5 * 1024 * 1024);
  assert.equal(attachmentImageMime('photo.PNG'), 'image/png');
  assert.equal(attachmentImageMime('photo.jpeg'), 'image/jpeg');
  assert.equal(attachmentImageMime('doc.pdf'), undefined);
  assert.equal(
    artifactSchema.safeParse({
      id: 'a1',
      runId: 'r1',
      sessionId: 's1',
      projectId: 'p1',
      name: 'out.txt',
      mime: 'text/plain',
      size: 12,
      fingerprint: 'abc',
      availability: 'available',
      createdAt: '2026-12-26T00:00:00Z',
    }).success,
    true,
  );
  assert.equal(
    runEventSchema.safeParse({
      id: 1,
      runId: 'r1',
      sessionId: 's1',
      seq: 1,
      type: 'run.started',
      at: '2026-12-26T00:00:00Z',
      payload: {},
    }).success,
    true,
  );

  // Split i18n catalogs pass checkCatalog and retain context-specific keys (e.g. common.source)
  for (const ns of ['chat', 'extensions', 'git', 'inspector'] as const) {
    assert.deepEqual(checkCatalog(catalogs[ns]), [], `${ns} catalog must have zero i18n errors`);
  }
  assert.equal(Object.hasOwn(catalogs.common, 'source'), false);
  assert.equal(Object.hasOwn(catalogs.extensions, 'common.source'), true);
  assert.equal(Object.hasOwn(catalogs.inspector, 'common.source'), true);

  const i18nEn = createUiI18n('en');
  assert.equal(i18nEn.t('extensions:common.source'), catalogs.extensions['common.source'][1]);
  assert.equal(i18nEn.t('inspector:common.source'), catalogs.inspector['common.source'][1]);
});
