/**
 * @file 为 macOS 桌面应用安装最小原生应用菜单以保障系统快捷键与剪贴板行为。
 * @implementation 注册 Atelier、Edit、View、Window 菜单角色，确保 Cmd+C/V/X/A/Z/Q/H 在渲染层和内嵌浏览器中正常工作。
 * @updated 2026-12-04T20:05:00+08:00
 */
import { Menu, type MenuItemConstructorOptions } from 'electron';

export function buildMacOsAppMenuTemplate(appName = 'Atelier'): MenuItemConstructorOptions[] {
  return [
    {
      label: appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'close' }],
    },
  ];
}

export function installPlatformApplicationMenu(appName = 'Atelier'): void {
  if (process.platform !== 'darwin') return;
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMacOsAppMenuTemplate(appName)));
}
