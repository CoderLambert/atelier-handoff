/**
 * @file 终端工作区类型定义、默认 Profile 持久化与分屏树解析工具。
 * @implementation 集中管理 TerminalLaunchIntent/TerminalScope/ResolvedTerminalGroup 类型及基于服务端存活列表的分屏树裁剪逻辑。
 * @updated 2026-12-26T06:40:00-08:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import type { TerminalRecord } from '@shared/terminal';
import {
  flattenTerminalSplitNode,
  type TerminalSessionLayout,
  type TerminalSplitNode,
  type TerminalSplitOrientation,
} from '../terminal-ui-state';

export interface TerminalLaunchIntent {
  terminalId: string;
  runtimeId: string;
  sessionId: string;
  projectId: string;
  expectedWorkspaceId: string | null;
  profileId?: string;
}

export interface TerminalScope {
  sessionId: string;
  projectId: string;
  expectedWorkspaceId: string | null;
  canCreate: boolean;
  visible?: boolean;
  autoCreateWhenEmpty?: boolean;
}

export interface ResolvedTerminalGroup {
  readonly id: string;
  readonly orientation: TerminalSplitOrientation;
  readonly root: TerminalSplitNode;
  readonly records: readonly TerminalRecord[];
}

export interface SplitTarget {
  readonly anchorTerminalId: string;
  readonly orientation: TerminalSplitOrientation;
}

export interface FailedCreateAttempt {
  readonly intent: TerminalLaunchIntent;
  readonly splitTarget?: SplitTarget;
}

export function readStoredDefaultProfileId(): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(STORAGE_KEYS.terminalDefaultProfile)
      : null;
  } catch {
    return null;
  }
}

export function writeStoredDefaultProfileId(profileId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.terminalDefaultProfile, profileId);
    }
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function pruneLiveSplitNode(
  node: TerminalSplitNode,
  recordById: ReadonlyMap<string, TerminalRecord>,
  seen: Set<string>,
): TerminalSplitNode | null {
  if (node.type === 'leaf') {
    if (!recordById.has(node.terminalId) || seen.has(node.terminalId)) return null;
    seen.add(node.terminalId);
    return node;
  }
  const nextChildren: TerminalSplitNode[] = [];
  for (const child of node.children) {
    const pruned = pruneLiveSplitNode(child, recordById, seen);
    if (pruned) nextChildren.push(pruned);
  }
  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0] ?? null;
  return { ...node, children: nextChildren };
}

export function resolveTerminalGroups(
  records: readonly TerminalRecord[],
  recordById: ReadonlyMap<string, TerminalRecord>,
  sessionLayout: TerminalSessionLayout | undefined,
): readonly ResolvedTerminalGroup[] {
  if (records.length === 0) return [];
  if (!sessionLayout) {
    return records.map((record) => ({
      id: `tg:${record.terminalId}`,
      orientation: 'horizontal' as const,
      root: { type: 'leaf' as const, terminalId: record.terminalId },
      records: [record],
    }));
  }
  const seen = new Set<string>();
  const resolved: ResolvedTerminalGroup[] = [];
  for (const group of sessionLayout.groups) {
    const prunedRoot = pruneLiveSplitNode(group.root, recordById, seen);
    if (!prunedRoot) continue;
    const orderedIds = flattenTerminalSplitNode(prunedRoot);
    const groupRecords: TerminalRecord[] = [];
    for (const id of orderedIds) {
      const found = recordById.get(id);
      if (found) groupRecords.push(found);
    }
    if (groupRecords.length > 0) {
      resolved.push({
        id: group.id,
        orientation: prunedRoot.type === 'branch' ? prunedRoot.orientation : 'horizontal',
        root: prunedRoot,
        records: groupRecords,
      });
    }
  }
  for (const record of records) {
    if (!seen.has(record.terminalId)) {
      seen.add(record.terminalId);
      resolved.push({
        id: `tg:${record.terminalId}`,
        orientation: 'horizontal',
        root: { type: 'leaf', terminalId: record.terminalId },
        records: [record],
      });
    }
  }
  return resolved;
}
