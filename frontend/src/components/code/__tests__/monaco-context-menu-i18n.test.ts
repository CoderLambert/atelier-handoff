/**
 * @file 验证 Monaco 右键菜单内置命令与子菜单按系统语言统一 i18n 映射与动态切换。
 * @implementation 使用内存桩 MenuRegistry 验证 zh-CN / en-US 双向切换、LocalizedString 与字符串标题兼容、子菜单翻译及词典完整性。
 * @updated 2026-12-23T17:31:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { plugins } from '@shared/i18n/catalogs/plugins';
import {
  localizeMonacoMenuRegistry,
  MONACO_CONTEXT_MENU_COMMAND_KEYS,
  MONACO_CONTEXT_SUBMENU_KEYS,
  type MonacoMenuRegistryLike,
} from '../monaco-context-menu-i18n';

test('all Monaco context menu command and submenu keys exist in plugins i18n catalog', () => {
  for (const key of Object.values(MONACO_CONTEXT_MENU_COMMAND_KEYS)) {
    const entry = plugins[key];
    assert.ok(entry, `missing plugins entry for ${key}`);
    assert.ok(entry[0].trim().length > 0, `empty zh label for ${key}`);
    assert.ok(entry[1].trim().length > 0, `empty en label for ${key}`);
  }
  for (const key of Object.values(MONACO_CONTEXT_SUBMENU_KEYS)) {
    const entry = plugins[key];
    assert.ok(entry, `missing plugins entry for ${key}`);
    assert.ok(entry[0].trim().length > 0, `empty zh label for ${key}`);
    assert.ok(entry[1].trim().length > 0, `empty en label for ${key}`);
  }
});

test('localizeMonacoMenuRegistry translates built-in commands and submenus bidirectionally between zh-CN and en-US', () => {
  const editorContextId = { id: 'EditorContext' };
  const editorPeekId = { id: 'EditorContextPeek' };
  const editorCopyId = { id: 'EditorContextCopy' };
  const editorShareId = { id: 'EditorContextShare' };

  const revealDefCmd = {
    id: 'editor.action.revealDefinition',
    title: { value: 'Go to Definition', original: 'Go to Definition' },
  };
  const renameCmd = {
    id: 'editor.action.rename',
    title: 'Rename Symbol',
  };
  const cutCmd = {
    id: 'editor.action.clipboardCutAction',
    title: { value: 'Cut', original: 'Cut' },
  };
  const paletteCmd = {
    id: 'editor.action.quickCommand',
    title: { value: 'Command Palette', original: 'Command Palette' },
  };
  const customThirdPartyCmd = {
    id: 'thirdParty.customAction',
    title: 'Keep Me',
  };
  const peekDefCmd = {
    id: 'editor.action.peekDefinition',
    title: { value: 'Peek Definition', original: 'Peek Definition' },
  };

  const peekSubmenuItem = {
    submenu: editorPeekId,
    title: { value: 'Peek', original: 'Peek' },
  };

  const commands = new Map<
    string,
    { id: string; title: string | { value: string; original: string } }
  >([
    [revealDefCmd.id, { ...revealDefCmd, title: { ...revealDefCmd.title } }],
    [renameCmd.id, { ...renameCmd }],
    [cutCmd.id, { ...cutCmd, title: { ...cutCmd.title } }],
    [paletteCmd.id, { ...paletteCmd, title: { ...paletteCmd.title } }],
    [peekDefCmd.id, { ...peekDefCmd, title: { ...peekDefCmd.title } }],
  ]);

  const menus = new Map<unknown, unknown[]>([
    [
      editorContextId,
      [
        { command: revealDefCmd },
        { command: renameCmd },
        { command: cutCmd },
        { command: paletteCmd },
        { command: customThirdPartyCmd },
        peekSubmenuItem,
      ],
    ],
    [editorPeekId, [{ command: peekDefCmd }]],
    [editorCopyId, []],
    [editorShareId, []],
  ]);

  const registry: MonacoMenuRegistryLike = {
    getMenuItems: (menuId) => (menus.get(menuId) ?? []) as never[],
    getCommand: (id) => commands.get(id) as never,
  };

  const menuIds = {
    EditorContext: editorContextId,
    EditorContextPeek: editorPeekId,
    EditorContextCopy: editorCopyId,
    EditorContextShare: editorShareId,
  };

  const translateZh = (key: keyof typeof plugins) => plugins[key][0];
  const translateEn = (key: keyof typeof plugins) => plugins[key][1];

  // Switch to zh-CN
  localizeMonacoMenuRegistry(registry, menuIds, translateZh);

  assert.deepEqual(revealDefCmd.title, { value: '转到定义', original: 'Go to Definition' });
  assert.equal(renameCmd.title, '重命名符号');
  assert.deepEqual(cutCmd.title, { value: '剪切', original: 'Cut' });
  assert.deepEqual(paletteCmd.title, { value: '命令面板', original: 'Command Palette' });
  assert.deepEqual(peekSubmenuItem.title, { value: '速览', original: 'Peek' });
  assert.deepEqual(peekDefCmd.title, { value: '速览定义', original: 'Peek Definition' });
  assert.equal(customThirdPartyCmd.title, 'Keep Me');
  assert.deepEqual(commands.get('editor.action.revealDefinition')?.title, {
    value: '转到定义',
    original: 'Go to Definition',
  });

  // Switch back to en-US
  localizeMonacoMenuRegistry(registry, menuIds, translateEn);

  assert.deepEqual(revealDefCmd.title, { value: 'Go to Definition', original: 'Go to Definition' });
  assert.equal(renameCmd.title, 'Rename Symbol');
  assert.deepEqual(cutCmd.title, { value: 'Cut', original: 'Cut' });
  assert.deepEqual(paletteCmd.title, { value: 'Command Palette', original: 'Command Palette' });
  assert.deepEqual(peekSubmenuItem.title, { value: 'Peek', original: 'Peek' });
  assert.deepEqual(peekDefCmd.title, { value: 'Peek Definition', original: 'Peek Definition' });
});
