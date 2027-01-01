/**
 * @file 本机 Orca 适配包及其可用能力目录。
 * @implementation 以每项能力声明 Atelier 权限与两个调用入口，由安装目录、构建及受信分发器共用。
 * @updated 2027-01-01T03:05:03+08:00
 */
import type { ExternalPluginPermission } from './types.js';

export const scriptSettings = { defaultPackageManager: 'npm', frequentlyRunCount: 5 } as const;
const gitSettings = { openChangesDiffInTab: false } as const;
export const orcaCapabilities = {
  agentTools: { permissions: ['backend-worker', 'mcp-tools'], host: [], bridge: [] },
  sceneFiles: { permissions: ['workspace-fs:read', 'workspace-fs:write'], host: [], bridge: [] },
  document: {
    permissions: ['storage'],
    bridge: ['drawing.load', 'drawing.save', 'drawing.flush'],
    host: [],
  },
  storage: { permissions: ['storage'], bridge: [], host: ['storage.get', 'storage.set'] },
  settings: { permissions: [], bridge: [], host: ['settings.get'] },
  workspace: {
    permissions: ['backend-worker', 'workspace-events'],
    bridge: [],
    host: ['workspace.readContext'],
  },
  git: {
    permissions: ['backend-worker', 'git:read'],
    bridge: ['repo.resolve', 'git.status', 'git.log', 'git.diff', 'git.commitDiff'],
    host: [],
  },
  scripts: {
    permissions: ['backend-worker', 'workspace-fs:read', 'terminal'],
    bridge: [
      'scripts.scan',
      'runner.state',
      'script.run',
      'script.stop',
      'script.pin',
      'usage.clear',
    ],
    host: [],
  },
} as const satisfies Record<
  string,
  {
    permissions: readonly ExternalPluginPermission[];
    host: readonly string[];
    bridge: readonly string[];
  }
>;
export const orcaPackages = [
  {
    id: 'orca.excalidraw',
    directory: 'draw',
    kind: 'document',
    format: 'editor-assets',
    settings: null,
    capabilities: ['document', 'storage', 'sceneFiles', 'agentTools'],
    name: 'Excalidraw',
    zh: '白板',
    version: '2.7.0',
    icon: 'layers',
    order: 140,
    description: 'Draw and reopen an Excalidraw board in the active project.',
  },
  {
    id: 'orca.workspace-scripts',
    directory: 'scripts',
    kind: 'panel',
    format: 'typescript-panel',
    settings: scriptSettings,
    capabilities: ['workspace', 'scripts', 'settings', 'agentTools'],
    name: 'Workspace Scripts',
    zh: '项目脚本',
    version: '0.1.0',
    icon: 'terminal-square',
    order: 141,
    description:
      'Discover package.json scripts and run confirmed commands in the project terminal.',
  },
  {
    id: 'orca.git-control',
    directory: 'git',
    kind: 'panel',
    format: 'inline-panel',
    settings: gitSettings,
    capabilities: ['workspace', 'git', 'settings', 'agentTools'],
    name: 'Git Control',
    zh: 'Git 控制台',
    version: '0.29.5',
    icon: 'git-branch',
    order: 142,
    description: 'Inspect Git status, differences and history in the active project.',
  },
] as const satisfies readonly {
  id: string;
  directory: string;
  kind: 'document' | 'panel';
  format: string;
  settings: Readonly<Record<string, unknown>> | null;
  capabilities: readonly (keyof typeof orcaCapabilities)[];
  name: string;
  zh: string;
  version: string;
  icon: string;
  order: number;
  description: string;
}[];

export function orcaLocalSource(directory: (typeof orcaPackages)[number]['directory']): string {
  return `local:orca/${directory}`;
}
