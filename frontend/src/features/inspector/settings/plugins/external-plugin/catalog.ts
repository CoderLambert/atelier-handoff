/**
 * @file 外部插件官方示例目录与错误格式化工具。
 * @implementation 定义官方示例插件清单（OFFICIAL_PLUGIN_EXAMPLES）、已预览的本机 Orca 包识别和缺包本地化错误信息。
 * @updated 2027-01-01T02:34:33+08:00
 */
import { orcaPackages } from '@shared/plugins/orca-catalog';
import type { ExternalPluginPreviewResponse, PluginTrustLevel } from '@shared/plugins';
import { ApiError } from '@/api/client';
import { translateDynamic, translateError } from '@/i18n';

export function findLocalOrcaPackage(preview?: ExternalPluginPreviewResponse) {
  if (preview?.source.kind !== 'local') return undefined;
  return orcaPackages.find((entry) => entry.id === preview.manifest.id);
}

export function formatExternalPluginError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.code === 'ORCA_PACKAGE_NOT_FOUND') {
    return translateDynamic('plugins', 'external.orca.missing');
  }
  if (error instanceof ApiError && error.message.trim()) {
    return error.message;
  }
  return translateError(error, fallback);
}

export type OfficialExampleTitleKey =
  | 'external.example.todoKanban.title'
  | 'external.example.codeExplorerIde.title'
  | 'external.example.agentGuard.title'
  | 'external.example.projectMemory.title'
  | 'external.example.taskRunner.title'
  | 'external.example.gitReleasePilot.title'
  | 'external.example.notifyHub.title';

export type OfficialExampleDescriptionKey =
  | 'external.example.todoKanban.description'
  | 'external.example.codeExplorerIde.description'
  | 'external.example.agentGuard.description'
  | 'external.example.projectMemory.description'
  | 'external.example.taskRunner.description'
  | 'external.example.gitReleasePilot.description'
  | 'external.example.notifyHub.description';

export interface OfficialPluginExample {
  readonly id: string;
  readonly source: string;
  readonly trustLevel: PluginTrustLevel;
  readonly titleKey: OfficialExampleTitleKey;
  readonly descriptionKey: OfficialExampleDescriptionKey;
}

const OFFICIAL_REPO_BASE =
  'https://github.com/CoderLambert/atelier-handoff/tree/main/examples/plugins';

export const OFFICIAL_PLUGIN_EXAMPLES: readonly OfficialPluginExample[] = [
  {
    id: 'community.todo-kanban',
    source: `${OFFICIAL_REPO_BASE}/todo-kanban`,
    trustLevel: 'sandboxed',
    titleKey: 'external.example.todoKanban.title',
    descriptionKey: 'external.example.todoKanban.description',
  },
  {
    id: 'community.code-explorer-ide',
    source: `${OFFICIAL_REPO_BASE}/code-explorer-ide`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.codeExplorerIde.title',
    descriptionKey: 'external.example.codeExplorerIde.description',
  },
  {
    id: 'community.agent-guard',
    source: `${OFFICIAL_REPO_BASE}/agent-guard`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.agentGuard.title',
    descriptionKey: 'external.example.agentGuard.description',
  },
  {
    id: 'community.project-memory',
    source: `${OFFICIAL_REPO_BASE}/project-memory`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.projectMemory.title',
    descriptionKey: 'external.example.projectMemory.description',
  },
  {
    id: 'community.task-runner',
    source: `${OFFICIAL_REPO_BASE}/task-runner`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.taskRunner.title',
    descriptionKey: 'external.example.taskRunner.description',
  },
  {
    id: 'community.git-release-pilot',
    source: `${OFFICIAL_REPO_BASE}/git-release-pilot`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.gitReleasePilot.title',
    descriptionKey: 'external.example.gitReleasePilot.description',
  },
  {
    id: 'community.notify-hub',
    source: `${OFFICIAL_REPO_BASE}/notify-hub`,
    trustLevel: 'trusted-host',
    titleKey: 'external.example.notifyHub.title',
    descriptionKey: 'external.example.notifyHub.description',
  },
];
