/**
 * @file 管理项目浏览器的原生标签、控制权、视图布局与下载接入。
 * @implementation 注入浏览器网页、滚动裁剪容器、IPC 与下载适配器。
 * @updated 2027-01-02T13:55:57+08:00
 */
import { BrowserWindow, ipcMain, shell, View, WebContentsView } from 'electron';
import { createBrowserControllerCore, type BrowserHost } from './controller-core.mjs';
import { createBrowserDownloads } from './downloads.mjs';

export type { BrowserHost } from './controller-core.mjs';

export function createBrowserController(host: BrowserHost) {
  return createBrowserControllerCore(host, {
    BrowserWindow,
    View,
    WebContentsView,
    ipcMain,
    shell,
    createDownloads: createBrowserDownloads,
  });
}
