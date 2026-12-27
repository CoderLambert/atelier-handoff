/**
 * @file 同步 Monaco 编辑器右键菜单内置项与子菜单的 i18n 文案，使其与当前系统界面语言保持一致。
 * @implementation 通过 Monaco MenuRegistry 动态更新 EditorContext / EditorContextPeek / EditorContextCopy / EditorContextShare 中的内置命令及子菜单标题，并监听 uiI18n 的 languageChanged 事件以支持运行时无缝切换中英文。
 * @updated 2026-12-23T17:33:00-08:00
 */
import { MenuId, MenuRegistry } from 'monaco-editor/platform/actions/common/actions';
import { translateDynamic, uiI18n } from '@/i18n';
import type { plugins } from '@shared/i18n/catalogs/plugins';

export type PluginsCatalogKey = keyof typeof plugins;

export interface MonacoLocalizedTitle {
  value: string;
  original: string;
}

export type MonacoMenuTitle = string | MonacoLocalizedTitle;

export interface MonacoMenuCommandLike {
  readonly id: string;
  title: MonacoMenuTitle;
}

export interface MonacoMenuItemLike {
  readonly command?: MonacoMenuCommandLike;
  readonly submenu?: unknown;
  title?: MonacoMenuTitle;
}

export interface MonacoMenuRegistryLike {
  getMenuItems(menuId: unknown): readonly MonacoMenuItemLike[];
  getCommand?(id: string): MonacoMenuCommandLike | undefined;
}

export interface MonacoContextMenuIdsLike {
  readonly EditorContext: unknown;
  readonly EditorContextPeek: unknown;
  readonly EditorContextCopy: unknown;
  readonly EditorContextShare: unknown;
}

export const MONACO_CONTEXT_MENU_COMMAND_KEYS: Readonly<Record<string, PluginsCatalogKey>> = {
  'editor.action.revealDefinition': 'code.contextMenu.goToDefinition',
  'editor.action.revealDefinitionAside': 'code.contextMenu.openDefinitionToSide',
  'editor.action.revealDeclaration': 'code.contextMenu.goToDeclaration',
  'editor.action.goToTypeDefinition': 'code.contextMenu.goToTypeDefinition',
  'editor.action.goToImplementation': 'code.contextMenu.goToImplementations',
  'editor.action.goToReferences': 'code.contextMenu.goToReferences',
  'editor.action.quickOutline': 'code.contextMenu.goToSymbol',
  'editor.action.peekDefinition': 'code.contextMenu.peekDefinition',
  'editor.action.peekDeclaration': 'code.contextMenu.peekDeclaration',
  'editor.action.peekTypeDefinition': 'code.contextMenu.peekTypeDefinition',
  'editor.action.peekImplementation': 'code.contextMenu.peekImplementations',
  'editor.action.referenceSearch.trigger': 'code.contextMenu.peekReferences',
  'editor.action.rename': 'code.contextMenu.renameSymbol',
  'editor.action.changeAll': 'code.contextMenu.changeAllOccurrences',
  'editor.action.formatDocument': 'code.contextMenu.formatDocument',
  'editor.action.formatSelection': 'code.contextMenu.formatSelection',
  'editor.action.quickFix': 'code.quickFix',
  'editor.action.refactor': 'code.contextMenu.refactor',
  'editor.action.sourceAction': 'code.contextMenu.sourceAction',
  'editor.action.organizeImports': 'code.contextMenu.organizeImports',
  'editor.action.openLink': 'code.contextMenu.openLink',
  'editor.action.clipboardCutAction': 'code.contextMenu.cut',
  'editor.action.clipboardCopyAction': 'code.contextMenu.copy',
  'editor.action.clipboardPasteAction': 'code.contextMenu.paste',
  'editor.action.clipboardCopyWithSyntaxHighlightingAction':
    'code.contextMenu.copyWithSyntaxHighlighting',
  'editor.action.quickCommand': 'code.contextMenu.commandPalette',
};

export const MONACO_CONTEXT_SUBMENU_KEYS: Readonly<Record<string, PluginsCatalogKey>> = {
  EditorContextPeek: 'code.contextMenu.peek',
  EditorContextCopy: 'code.contextMenu.copyAs',
  EditorContextShare: 'code.contextMenu.share',
};

function applyLocalizedTitle(
  current: MonacoMenuTitle | undefined,
  nextLabel: string,
): MonacoMenuTitle {
  if (current && typeof current === 'object' && 'value' in current) {
    current.value = nextLabel;
    return current;
  }
  return nextLabel;
}

export function localizeMonacoMenuRegistry(
  registry: MonacoMenuRegistryLike,
  menuIds: MonacoContextMenuIdsLike,
  translate: (key: PluginsCatalogKey) => string,
): void {
  const submenuLookup = new Map<unknown, PluginsCatalogKey>([
    [menuIds.EditorContextPeek, 'code.contextMenu.peek'],
    [menuIds.EditorContextCopy, 'code.contextMenu.copyAs'],
    [menuIds.EditorContextShare, 'code.contextMenu.share'],
  ]);

  const targetMenus = [
    menuIds.EditorContext,
    menuIds.EditorContextPeek,
    menuIds.EditorContextCopy,
    menuIds.EditorContextShare,
  ];

  const updatedCommandIds = new Set<string>();

  for (const menuId of targetMenus) {
    const items = registry.getMenuItems(menuId);
    for (const item of items) {
      if (item.command?.id) {
        const key = MONACO_CONTEXT_MENU_COMMAND_KEYS[item.command.id];
        if (key) {
          const label = translate(key);
          item.command.title = applyLocalizedTitle(item.command.title, label);
          updatedCommandIds.add(item.command.id);
        }
        continue;
      }
      if (item.submenu !== undefined) {
        const submenuKey = submenuLookup.get(item.submenu);
        if (submenuKey) {
          item.title = applyLocalizedTitle(item.title, translate(submenuKey));
        }
      }
    }
  }

  if (typeof registry.getCommand === 'function') {
    for (const commandId of updatedCommandIds) {
      const key = MONACO_CONTEXT_MENU_COMMAND_KEYS[commandId];
      if (!key) continue;
      const cmd = registry.getCommand(commandId);
      if (cmd) {
        cmd.title = applyLocalizedTitle(cmd.title, translate(key));
      }
    }
  }
}

let installed = false;

export function syncMonacoContextMenuLocale(): void {
  localizeMonacoMenuRegistry(MenuRegistry, MenuId, (key) => translateDynamic('plugins', key));
}

export function installMonacoContextMenuI18n(): void {
  syncMonacoContextMenuLocale();
  if (installed) return;
  installed = true;
  uiI18n.on('languageChanged', syncMonacoContextMenuLocale);
}
