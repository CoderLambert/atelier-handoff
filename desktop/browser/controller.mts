/**
 * @file 管理项目浏览器的原生标签、控制权、视图布局与下载接入。
 * @implementation 将 Electron 原生视图、IPC 与下载管理器注入纯核心控制器，按 tabId 隔离人工接管与后台自动化操作。
 * @updated 2026-12-23T00:00:00+08:00
 */
import { BrowserWindow, ipcMain, shell, WebContentsView } from 'electron';
import { createBrowserControllerCore, type BrowserHost } from './controller-core.mjs';
import { createBrowserDownloads } from './downloads.mjs';

export type { BrowserHost } from './controller-core.mjs';

export function createBrowserController(host: BrowserHost) {
  return createBrowserControllerCore(host, {
    BrowserWindow,
    WebContentsView,
    ipcMain,
    shell,
    createDownloads: createBrowserDownloads,
  });
}
