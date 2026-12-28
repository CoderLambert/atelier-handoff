/**
 * @file 维护本地插件目录持久化、扫描项安装状态分类以及批量预览/授权汇总的纯逻辑工具。
 * @implementation 安全读写 localStorage 中的最近一次本地扫描路径，汇总多选插件的去重权限与 Tier 2 受信宿主风险，并构建与单条安装一致的安装请求载荷。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import {
  externalPluginPermissions,
  type ExternalPluginInstallRequest,
  type ExternalPluginPermission,
  type ExternalPluginPreviewResponse,
  type InstalledExternalPlugin,
  type ScannedLocalPlugin,
} from '@shared/plugins';

export const LAST_LOCAL_SCAN_DIR_STORAGE_KEY = STORAGE_KEYS.lastLocalPluginScanDir;

export function readLastLocalScanDir(storage?: Pick<Storage, 'getItem'>): string | undefined {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return undefined;
  try {
    const raw = target.getItem(LAST_LOCAL_SCAN_DIR_STORAGE_KEY);
    const trimmed = raw?.trim();
    return trimmed ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function writeLastLocalScanDir(dirPath: string, storage?: Pick<Storage, 'setItem'>): void {
  const trimmed = dirPath.trim();
  if (!trimmed) return;
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(LAST_LOCAL_SCAN_DIR_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof Error && error.name === 'AbortError';
}

export type ScannedPluginInstallState = 'not-installed' | 'installed' | 'updatable';

export function classifyScannedPluginStatus(
  item: Pick<ScannedLocalPlugin, 'version' | 'installedVersion'>,
): ScannedPluginInstallState {
  if (!item.installedVersion) return 'not-installed';
  if (item.installedVersion !== item.version) return 'updatable';
  return 'installed';
}

export function canDevReloadPreview(preview: ExternalPluginPreviewResponse): boolean {
  return Boolean(
    preview.trustLevel === 'trusted-host' &&
    preview.source.kind === 'local' &&
    preview.existingVersion &&
    !preview.requiresTrustedHostApproval &&
    !preview.trustEscalation,
  );
}

export function buildInstallRequestFromPreview(
  source: string,
  preview: ExternalPluginPreviewResponse,
): ExternalPluginInstallRequest {
  const isTrustedHost = preview.trustLevel === 'trusted-host';
  const devReload = canDevReloadPreview(preview);
  const needsTrustedHostConfirm = isTrustedHost && !devReload;
  return {
    source: source.trim(),
    expectedCommitSha: preview.source.kind === 'github' ? preview.source.commitSha : undefined,
    expectedDigest: preview.packageDigest,
    grantedPermissions: preview.manifest.permissions,
    confirmPermissions: true,
    ...(needsTrustedHostConfirm ? { confirmTrustedHost: true } : {}),
    ...(devReload ? { devReload: true } : {}),
  };
}

export type BatchItemStatus =
  | 'previewing'
  | 'ready'
  | 'preview-failed'
  | 'installing'
  | 'succeeded'
  | 'failed';

export interface BatchPluginEntry {
  readonly plugin: ScannedLocalPlugin;
  readonly status: BatchItemStatus;
  readonly preview?: ExternalPluginPreviewResponse;
  readonly error?: string;
  readonly installed?: InstalledExternalPlugin;
  readonly upgraded?: boolean;
}

export interface AggregatedBatchPermission {
  readonly permission: ExternalPluginPermission;
  readonly count: number;
  readonly isAddedInAny: boolean;
}

export interface BatchPreviewSummary {
  readonly readyEntries: readonly BatchPluginEntry[];
  readonly previewFailedEntries: readonly BatchPluginEntry[];
  readonly aggregatedPermissions: readonly AggregatedBatchPermission[];
  readonly trustedHostEntries: readonly BatchPluginEntry[];
  readonly trustedHostNeedsConfirmEntries: readonly BatchPluginEntry[];
  readonly trustedHostDevReloadEntries: readonly BatchPluginEntry[];
  readonly escalatingEntries: readonly BatchPluginEntry[];
  readonly policyBlockedEntries: readonly BatchPluginEntry[];
  readonly canStartInstall: boolean;
}

export function summarizeBatchPreview(
  entries: readonly BatchPluginEntry[],
  allowTrustedHostPlugins: boolean,
): BatchPreviewSummary {
  const readyEntries: BatchPluginEntry[] = [];
  const previewFailedEntries: BatchPluginEntry[] = [];
  const trustedHostEntries: BatchPluginEntry[] = [];
  const trustedHostNeedsConfirmEntries: BatchPluginEntry[] = [];
  const trustedHostDevReloadEntries: BatchPluginEntry[] = [];
  const escalatingEntries: BatchPluginEntry[] = [];
  const policyBlockedEntries: BatchPluginEntry[] = [];
  const permissionCounts = new Map<ExternalPluginPermission, { count: number; added: boolean }>();

  for (const entry of entries) {
    if (entry.status === 'preview-failed') {
      previewFailedEntries.push(entry);
      continue;
    }
    const { preview } = entry;
    if (!preview) continue;
    readyEntries.push(entry);

    for (const perm of preview.manifest.permissions) {
      const current = permissionCounts.get(perm) ?? { count: 0, added: false };
      const isAdded = Boolean(preview.existingVersion) && preview.addedPermissions.includes(perm);
      permissionCounts.set(perm, {
        count: current.count + 1,
        added: current.added || isAdded,
      });
    }

    if (preview.trustEscalation) {
      escalatingEntries.push(entry);
    }

    if (preview.trustLevel === 'trusted-host') {
      trustedHostEntries.push(entry);
      if (!allowTrustedHostPlugins) {
        policyBlockedEntries.push(entry);
      } else if (canDevReloadPreview(preview)) {
        trustedHostDevReloadEntries.push(entry);
      } else {
        trustedHostNeedsConfirmEntries.push(entry);
      }
    }
  }

  const aggregatedPermissions: AggregatedBatchPermission[] = [];
  for (const permission of externalPluginPermissions) {
    const info = permissionCounts.get(permission);
    if (info) {
      aggregatedPermissions.push({
        permission,
        count: info.count,
        isAddedInAny: info.added,
      });
    }
  }

  return {
    readyEntries,
    previewFailedEntries,
    aggregatedPermissions,
    trustedHostEntries,
    trustedHostNeedsConfirmEntries,
    trustedHostDevReloadEntries,
    escalatingEntries,
    policyBlockedEntries,
    canStartInstall: readyEntries.length > 0 && policyBlockedEntries.length === 0,
  };
}
