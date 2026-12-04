/**
 * @file 向渲染进程提供受限的桌面能力桥接。
 * @implementation 通过 Electron IPC 转发浏览器、快捷键、文件、界面设置、通知和 Git 操作，校验请求与响应并管理订阅。
 * @updated 2026-12-02T09:05:00-06:00
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  desktopShortcutChannels,
  desktopShortcutCommandSchema,
  desktopShortcutRegistrationSchema,
  desktopShortcutUpdateResultSchema,
  type DesktopShortcutsBridge,
} from '../shared/desktop-shortcuts.js';
import {
  desktopBrowserChannels,
  desktopBrowserCommandSchema,
  desktopBrowserDownloadPreviewSchema,
  desktopBrowserReadDownloadSchema,
  desktopBrowserLayoutSchema,
  desktopBrowserStateSchema,
  type DesktopBrowserBridge,
} from '../shared/desktop-browser.js';

const bridge: DesktopBrowserBridge = {
  layout(projectId, bounds) {
    const request = desktopBrowserLayoutSchema.parse({ projectId, bounds });
    ipcRenderer.send(desktopBrowserChannels.layout, request);
  },
  async command(projectId, action, value) {
    const request = desktopBrowserCommandSchema.parse({
      projectId,
      action,
      ...(action === 'select-tab' || action === 'close-tab'
        ? { tabId: value }
        : action === 'cancel-download' || action === 'reveal-download' || action === 'open-download'
          ? { downloadId: value }
          : action === 'navigate' || action === 'open-tab' || action === 'open-external'
            ? { url: value }
            : {}),
    });
    const response: unknown = await ipcRenderer.invoke(desktopBrowserChannels.command, request);
    if (response !== undefined) throw new Error('浏览器返回了无效响应。');
  },
  async readDownload(projectId, downloadId) {
    const request = desktopBrowserReadDownloadSchema.parse({ projectId, downloadId });
    const response: unknown = await ipcRenderer.invoke(
      desktopBrowserChannels.readDownload,
      request,
    );
    return desktopBrowserDownloadPreviewSchema.parse(response);
  },
  subscribe(callback) {
    if (typeof callback !== 'function') throw new TypeError('浏览器状态订阅需要回调函数。');
    const listener = (_event: IpcRendererEvent, value: unknown) => {
      const state = desktopBrowserStateSchema.safeParse(value);
      if (state.success) callback(state.data);
    };
    ipcRenderer.on(desktopBrowserChannels.state, listener);
    return () => {
      ipcRenderer.removeListener(desktopBrowserChannels.state, listener);
    };
  },
};

contextBridge.exposeInMainWorld('atelierDesktop', bridge);

import {
  desktopBrowserExtensionChannel,
  desktopBrowserExtensionRequestSchema,
  desktopBrowserExtensionStateSchema,
} from '../shared/desktop-browser-extension.js';

contextBridge.exposeInMainWorld('atelierBrowserExtensions', {
  async vimium(input: unknown) {
    const request = desktopBrowserExtensionRequestSchema.parse(input);
    const response: unknown = await ipcRenderer.invoke(desktopBrowserExtensionChannel, request);
    return desktopBrowserExtensionStateSchema.parse(response);
  },
});

const shortcuts: DesktopShortcutsBridge = {
  async update(registration) {
    const request = desktopShortcutRegistrationSchema.parse(registration);
    const response: unknown = await ipcRenderer.invoke(desktopShortcutChannels.update, request);
    desktopShortcutUpdateResultSchema.parse(response);
  },
  onCommand(callback) {
    if (typeof callback !== 'function')
      throw new TypeError('A shortcut command callback is required.');
    const listener = (_event: IpcRendererEvent, value: unknown) => {
      const command = desktopShortcutCommandSchema.safeParse(value);
      if (command.success) callback(command.data);
    };
    ipcRenderer.on(desktopShortcutChannels.command, listener);
    return () => ipcRenderer.removeListener(desktopShortcutChannels.command, listener);
  },
};
contextBridge.exposeInMainWorld('atelierShortcuts', shortcuts);

import {
  desktopArtifactIdSchema,
  desktopArtifactSaveSchema,
  desktopDirectoryResultSchema,
  desktopFileActionResultSchema,
  desktopGitFileSchema,
  desktopFilesChannels,
  type DesktopFilesBridge,
} from '../shared/desktop-files.js';

const files: DesktopFilesBridge = {
  async exportDiagnostics() {
    return desktopFileActionResultSchema.parse(
      await ipcRenderer.invoke(desktopFilesChannels.exportDiagnostics),
    );
  },
  async pickDirectory() {
    return desktopDirectoryResultSchema.parse(
      await ipcRenderer.invoke(desktopFilesChannels.pickDirectory),
    );
  },
  async saveArtifact(artifactId, name) {
    const request = desktopArtifactSaveSchema.parse({ id: artifactId, name });
    return desktopFileActionResultSchema.parse(
      await ipcRenderer.invoke(desktopFilesChannels.saveArtifact, request),
    );
  },
  async revealArtifact(artifactId) {
    const id = desktopArtifactIdSchema.parse(artifactId);
    return desktopFileActionResultSchema.parse(
      await ipcRenderer.invoke(desktopFilesChannels.revealArtifact, id),
    );
  },
  async revealGitFile(file) {
    return desktopFileActionResultSchema.parse(
      await ipcRenderer.invoke(
        desktopFilesChannels.revealGitFile,
        desktopGitFileSchema.parse(file),
      ),
    );
  },
};
contextBridge.exposeInMainWorld('atelierDesktopFiles', files);

import {
  desktopUiLanguageChannels,
  desktopUiLanguageGetSchema,
  desktopUiLanguageSetSchema,
  desktopUiLanguageResultSchema,
  type DesktopUiLanguageBridge,
} from '../shared/desktop-ui-language.js';

const uiLanguage: DesktopUiLanguageBridge = {
  async get() {
    const request = desktopUiLanguageGetSchema.parse(undefined);
    const response: unknown = await ipcRenderer.invoke(desktopUiLanguageChannels.get, request);
    return desktopUiLanguageResultSchema.parse(response);
  },
  async set(locale) {
    const request = desktopUiLanguageSetSchema.parse(locale);
    const response: unknown = await ipcRenderer.invoke(desktopUiLanguageChannels.set, request);
    return desktopUiLanguageResultSchema.parse(response);
  },
};
contextBridge.exposeInMainWorld('atelierUiLanguage', uiLanguage);

import {
  desktopUiThemeChannels,
  desktopUiThemeGetSchema,
  desktopUiThemeResultSchema,
  desktopUiThemeSetSchema,
  type DesktopUiThemeBridge,
} from '../shared/desktop-ui-theme.js';

const uiTheme: DesktopUiThemeBridge = {
  async get() {
    const request = desktopUiThemeGetSchema.parse(undefined);
    const response: unknown = await ipcRenderer.invoke(desktopUiThemeChannels.get, request);
    return desktopUiThemeResultSchema.parse(response);
  },
  async set(theme) {
    const request = desktopUiThemeSetSchema.parse(theme);
    const response: unknown = await ipcRenderer.invoke(desktopUiThemeChannels.set, request);
    return desktopUiThemeResultSchema.parse(response);
  },
};
contextBridge.exposeInMainWorld('atelierUiTheme', uiTheme);

import {
  desktopUiNotificationChannels,
  desktopUiNotificationGetSchema,
  desktopUiNotificationResultSchema,
  desktopSystemNotificationInputSchema,
  desktopSystemNotificationResultSchema,
  desktopUiNotificationSetSchema,
  desktopWindowFocusResultSchema,
  type DesktopUiNotificationsBridge,
} from '../shared/desktop-ui-notifications.js';

const uiNotifications: DesktopUiNotificationsBridge = {
  async get() {
    const request = desktopUiNotificationGetSchema.parse(undefined);
    const response: unknown = await ipcRenderer.invoke(desktopUiNotificationChannels.get, request);
    return desktopUiNotificationResultSchema.parse(response);
  },
  async set(notifications) {
    const request = desktopUiNotificationSetSchema.parse(notifications);
    const response: unknown = await ipcRenderer.invoke(desktopUiNotificationChannels.set, request);
    return desktopUiNotificationResultSchema.parse(response);
  },
  async focusWindow() {
    const response: unknown = await ipcRenderer.invoke(desktopUiNotificationChannels.focusWindow);
    return desktopWindowFocusResultSchema.parse(response);
  },
  async showSystemNotification(input) {
    const request = desktopSystemNotificationInputSchema.parse(input);
    const response: unknown = await ipcRenderer.invoke(
      desktopUiNotificationChannels.showSystemNotification,
      request,
    );
    return desktopSystemNotificationResultSchema.parse(response);
  },
};
contextBridge.exposeInMainWorld('atelierUiNotifications', uiNotifications);

import {
  desktopGitChannels,
  gitCommitStatsSchema,
  gitMergeResultSchema,
  gitOpResultSchema,
  gitRepoStatusSchema,
  gitStashItemSchema,
  type DesktopGitBridge,
} from '../shared/desktop-git.js';

const gitBridge: DesktopGitBridge = {
  async getStatus(cwd) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.status, { cwd });
    return gitRepoStatusSchema.parse(response);
  },
  async getCommitStats(cwd, hash) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.commitStats, {
      cwd,
      hash,
    });
    return gitCommitStatsSchema.parse(response);
  },
  async fetch(cwd, options) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.fetch, {
      cwd,
      ...options,
    });
    return gitOpResultSchema.parse(response);
  },
  async pull(cwd, options) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.pull, {
      cwd,
      ...options,
    });
    return gitOpResultSchema.parse(response);
  },
  async push(cwd, options) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.push, {
      cwd,
      ...options,
    });
    return gitOpResultSchema.parse(response);
  },
  async createBranch(cwd, name, startPoint) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.createBranch, {
      cwd,
      name,
      startPoint,
    });
    return gitOpResultSchema.parse(response);
  },
  async checkoutBranch(cwd, name, autoStash) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.checkoutBranch, {
      cwd,
      name,
      autoStash,
    });
    return gitOpResultSchema.parse(response);
  },
  async renameBranch(cwd, oldName, newName) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.renameBranch, {
      cwd,
      oldName,
      newName,
    });
    return gitOpResultSchema.parse(response);
  },
  async deleteBranch(cwd, name, force) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.deleteBranch, {
      cwd,
      name,
      force,
    });
    return gitOpResultSchema.parse(response);
  },
  async deleteRemoteBranch(request) {
    const response: unknown = await ipcRenderer.invoke(
      desktopGitChannels.deleteRemoteBranch,
      request,
    );
    return gitOpResultSchema.parse(response);
  },
  async mergeBranch(request) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.mergeBranch, request);
    return gitMergeResultSchema.parse(response);
  },
  async reset(cwd, hash, mode) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.reset, {
      cwd,
      hash,
      mode,
    });
    return gitOpResultSchema.parse(response);
  },
  async revert(cwd, hash) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.revert, { cwd, hash });
    return gitOpResultSchema.parse(response);
  },
  async cherryPick(cwd, hash) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.cherryPick, {
      cwd,
      hash,
    });
    return gitOpResultSchema.parse(response);
  },
  async commit(cwd, message, stageAll) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.commit, {
      cwd,
      message,
      stageAll,
    });
    return gitOpResultSchema.parse(response);
  },
  async amendCommit(cwd, message, stageAll) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.amendCommit, {
      cwd,
      message,
      stageAll,
    });
    return gitOpResultSchema.parse(response);
  },
  async stashList(cwd) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.stashList, { cwd });
    if (!Array.isArray(response)) return [];
    return response.map((item) => gitStashItemSchema.parse(item));
  },
  async stashPush(cwd, message) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.stashPush, {
      cwd,
      message,
    });
    return gitOpResultSchema.parse(response);
  },
  async stashPop(cwd, index) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.stashPop, {
      cwd,
      index,
    });
    return gitOpResultSchema.parse(response);
  },
  async stashApply(cwd, index) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.stashApply, {
      cwd,
      index,
    });
    return gitOpResultSchema.parse(response);
  },
  async stashDrop(cwd, index) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.stashDrop, {
      cwd,
      index,
    });
    return gitOpResultSchema.parse(response);
  },
  async continueOp(cwd) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.continueOp, { cwd });
    return gitOpResultSchema.parse(response);
  },
  async abortOp(cwd) {
    const response: unknown = await ipcRenderer.invoke(desktopGitChannels.abortOp, { cwd });
    return gitOpResultSchema.parse(response);
  },
};

contextBridge.exposeInMainWorld('atelierGit', gitBridge);

import {
  channelConfigUpdateSchema,
  channelIdSchema,
  channelPairingActionSchema,
  channelSessionMappingSchema,
  channelSessionTargetSchema,
  channelStateSnapshotSchema,
  channelStatusSchema,
  channelTestRequestSchema,
  channelTestResultSchema,
  channelToggleRequestSchema,
  desktopChannelsIpc,
  pendingPairingSchema,
  type DesktopChannelsBridge,
} from '../shared/channels.js';

const channelsBridge: DesktopChannelsBridge = {
  async getState(channel) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.getState,
      channelIdSchema.parse(channel),
    );
    return channelStateSnapshotSchema.parse(response);
  },
  async saveConfig(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.saveConfig,
      channelConfigUpdateSchema.parse(input),
    );
    return channelStateSnapshotSchema.parse(response);
  },
  async testConnection(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.testConnection,
      channelTestRequestSchema.parse(input),
    );
    return channelTestResultSchema.parse(response);
  },
  async toggle(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.toggle,
      channelToggleRequestSchema.parse(input),
    );
    return channelStateSnapshotSchema.parse(response);
  },
  async approvePairing(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.approvePairing,
      channelPairingActionSchema.parse(input),
    );
    return channelStateSnapshotSchema.parse(response);
  },
  async rejectPairing(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.rejectPairing,
      channelPairingActionSchema.parse(input),
    );
    return channelStateSnapshotSchema.parse(response);
  },
  async unbind(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.unbind,
      channelPairingActionSchema.parse(input),
    );
    return channelStateSnapshotSchema.parse(response);
  },
  async setSession(input) {
    const response: unknown = await ipcRenderer.invoke(
      desktopChannelsIpc.setSession,
      channelSessionTargetSchema.parse(input),
    );
    return channelSessionMappingSchema.parse(response);
  },
  onStatusChanged(callback) {
    if (typeof callback !== 'function') throw new TypeError('A status callback is required.');
    const listener = (_event: IpcRendererEvent, value: unknown) => {
      const parsed = channelStatusSchema.safeParse(value);
      if (parsed.success) callback(parsed.data);
    };
    ipcRenderer.on(desktopChannelsIpc.statusChanged, listener);
    return () => ipcRenderer.removeListener(desktopChannelsIpc.statusChanged, listener);
  },
  onPairingRequested(callback) {
    if (typeof callback !== 'function') throw new TypeError('A pairing callback is required.');
    const listener = (_event: IpcRendererEvent, value: unknown) => {
      const parsed = pendingPairingSchema.safeParse(value);
      if (parsed.success) callback(parsed.data);
    };
    ipcRenderer.on(desktopChannelsIpc.pairingRequested, listener);
    return () => ipcRenderer.removeListener(desktopChannelsIpc.pairingRequested, listener);
  },
};

contextBridge.exposeInMainWorld('atelierChannels', channelsBridge);

import {
  desktopClipboardChannels,
  desktopClipboardWriteSchema,
  type DesktopClipboardBridge,
} from '../shared/desktop-clipboard.js';

const clipboardBridge: DesktopClipboardBridge = {
  async writeText(text) {
    const request = desktopClipboardWriteSchema.parse({ text });
    await ipcRenderer.invoke(desktopClipboardChannels.writeText, request);
  },
};
contextBridge.exposeInMainWorld('atelierClipboard', clipboardBridge);

import { createDesktopRpcBridge } from '../shared/desktop-rpc/bridge.js';

contextBridge.exposeInMainWorld(
  'atelierRpc',
  createDesktopRpcBridge(
    (channel, input) => ipcRenderer.invoke(channel, input),
    (channel, listener) => {
      const wrapped = (_event: IpcRendererEvent, payload: unknown) => listener(payload);
      ipcRenderer.on(channel, wrapped);
      return () => ipcRenderer.removeListener(channel, wrapped);
    },
  ),
);
