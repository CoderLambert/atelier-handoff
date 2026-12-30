/**
 * @file examples/plugins/git-release-pilot/src/client/index.tsx
 * @implementation Git Release Pilot 客户端入口：注入样式并注册工作台侧边栏、状态栏、主面板与命令。
 * @updated 2026-12-29T22:45:00-08:00
 */

import type { ComponentType } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostDiffBlockProps,
  AtelierHostCheckboxProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { createPendingDiffStore, parseOpenDiffArgs } from './diff-request-store';
import { COMMIT_TYPES, getErrorMessage, gitStatusBadge, PLUGIN_ID, STYLE_SELECTOR } from './format';
import { GitSidebarSlot } from './GitSidebarSlot';
import { ReleaseStatusSlot } from './ReleaseStatusSlot';
import baseStylesText from './styles.css';
import composerStylesText from './styles/composer.css';
import reducedMotionStylesText from './styles/reduced-motion.css';
import surfaceStylesText from './styles/surface.css';
import { ReleasePilotSurface } from './surface/ReleasePilotSurface';
import { clearPluginHostTooltip, setPluginHostTooltip } from './host-tooltip';

const stylesText = [
  baseStylesText,
  surfaceStylesText,
  composerStylesText,
  reducedMotionStylesText,
].join('\n\n');

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  let styleEl = document.head.querySelector<HTMLStyleElement>(STYLE_SELECTOR);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute('data-atelier-plugin', PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector(STYLE_SELECTOR);
    if (existing) existing.remove();
  };
}

let activeCleanup: (() => void) | null = null;

export function activate(sdk: AtelierHostSDK): () => void {
  setPluginHostTooltip(sdk);
  activeCleanup?.();
  const disposeStyles = injectStyles();
  const pendingDiffStore = createPendingDiffStore();
  const disposeAll = () => {
    pendingDiffStore.clear();
    disposeStyles();
    if (activeCleanup === disposeAll) {
      activeCleanup = null;
    }
  };
  activeCleanup = disposeAll;

  const DiffBlock = sdk.ui.components.DiffBlock as ComponentType<AtelierHostDiffBlockProps>;
  const Button = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const Badge = sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>;
  const Input = sdk.ui.components.Input as ComponentType<AtelierHostInputProps>;
  const Checkbox = sdk.ui.components.Checkbox as ComponentType<AtelierHostCheckboxProps>;

  const openPilotSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'release-pilot',
      resourceKey: 'release-pilot',
      title: 'Git Release Pilot',
    });
  };

  const openDiffSurface = (filePath?: string, targetProjectId?: string | null) => {
    const cleanPath = typeof filePath === 'string' ? filePath.trim() : '';
    pendingDiffStore.publish(cleanPath, targetProjectId ?? null);
    sdk.ui.openSurface({
      surfaceId: 'release-pilot',
      resourceKey: 'release-pilot',
      title: 'Git Release Pilot',
      params: cleanPath ? { path: cleanPath, tab: 'composer' } : { tab: 'composer' },
    });
    return { opened: true, path: cleanPath || null };
  };

  sdk.ui.registerSlot({
    id: 'git-changes',
    slot: 'ide-sidebar',
    title: 'Source Control',
    label: 'Git',
    icon: 'git-branch',
    order: 30,
    keepAlive: true,
    projectScoped: true,
    render: ({ projectId }: PluginSlotRenderProps) => (
      <GitSidebarSlot
        pluginId={PLUGIN_ID}
        projectId={projectId}
        sdk={sdk}
        Button={Button}
        Input={Input}
        Checkbox={Checkbox}
        commitTypes={COMMIT_TYPES}
        getStatusBadge={gitStatusBadge}
        getErrorMessage={getErrorMessage}
        onOpenDiff={(path, targetProjectId) => {
          openDiffSurface(path, targetProjectId);
        }}
        onOpenStudio={openPilotSurface}
      />
    ),
  });

  sdk.ui.registerSlot({
    id: 'release-status',
    slot: 'status-bar',
    title: 'Git Release Pilot',
    order: 35,
    render: (props: PluginSlotRenderProps) => (
      <ReleaseStatusSlot {...props} sdk={sdk} onOpenPilot={openPilotSurface} />
    ),
  });

  sdk.ui.registerSurface({
    id: 'release-pilot',
    title: 'Git Release Pilot',
    singleton: true,
    hostGroup: 'ide-main',
    render: (props: PluginSurfaceRenderProps) => (
      <ReleasePilotSurface
        {...props}
        sdk={sdk}
        pendingDiffStore={pendingDiffStore}
        DiffBlock={DiffBlock}
        Button={Button}
        Badge={Badge}
        Input={Input}
        Checkbox={Checkbox}
      />
    ),
  });

  sdk.ui.registerCommand({
    id: 'open-pilot',
    title: 'Git Release Pilot: Open Commit & Release Studio',
    titleZh: 'Git 发布助手：打开提交与发布台',
    description: 'Review changes, craft commits, and manage releases',
    descriptionZh: '查看变更、生成提交说明并管理版本发布',
    run: () => openPilotSurface(),
  });

  sdk.ui.registerCommand({
    id: 'open-diff',
    title: 'Git Release Pilot: Open File Diff',
    titleZh: 'Git 发布助手：打开文件差异',
    description: 'Inspect file changes inside Git Release Pilot',
    descriptionZh: '在提交与发布台中查看文件变更差异',
    run: (args?: unknown) => {
      const { path, projectId: targetProjectId } = parseOpenDiffArgs(args);
      return openDiffSurface(path, targetProjectId);
    },
  });

  return disposeAll;
}

export function deactivate(): void {
  clearPluginHostTooltip();
  activeCleanup?.();
  activeCleanup = null;
}
