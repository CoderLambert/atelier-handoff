/**
 * @file 定义递归分屏编辑器组树、共享文件缓冲区与持久化结构类型。
 * @implementation 集中声明 EditorGroupsState 与 PersistedEditorGroupsV2 契约，供 tree/tab-actions/buffer-actions/persistence 共享。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { EditorTabRevealTarget, RecentlyClosedTabEntry } from '../editor-tabs-store.js';

export type SplitOrientation = 'horizontal' | 'vertical';

export const MAX_EDITOR_GROUPS = 8;
export const DEFAULT_GROUP_ID = 'group-1';

interface BinaryFileDraft {
  readonly version: string;
  readonly pluginId: string;
  readonly saved: string;
  readonly draft: string;
  readonly viewerId: string;
  readonly readOnly: boolean;
  readonly pending: boolean;
  readonly flushOwner?: symbol;
  readonly flush?: () => Promise<boolean>;
}

export interface SharedFileBuffer {
  readonly binary?: BinaryFileDraft;
  readonly path: string;
  readonly savedContent: string;
  readonly draftContent: string;
  readonly mtimeMs?: number;
  readonly fileSize: number;
  readonly loaded: boolean;
  readonly isDirty: boolean;
  readonly externalChange?: 'modified' | 'deleted';
}

export interface EditorGroupLeaf {
  readonly kind: 'leaf';
  readonly id: string;
  readonly tabs: readonly string[];
  readonly activePath: string | null;
  readonly revealByPath?: Readonly<Record<string, EditorTabRevealTarget>>;
}

export interface EditorGroupBranch {
  readonly kind: 'branch';
  readonly id: string;
  readonly orientation: SplitOrientation;
  readonly sizes: readonly number[];
  readonly children: readonly EditorGroupNode[];
}

export type EditorGroupNode = EditorGroupLeaf | EditorGroupBranch;

export interface EditorGroupsState {
  readonly root: EditorGroupNode;
  readonly activeGroupId: string;
  readonly buffers: Readonly<Record<string, SharedFileBuffer>>;
  readonly recentlyClosed?: readonly RecentlyClosedTabEntry[];
  readonly nextGroupSeq: number;
  readonly nextBranchSeq: number;
}

export interface PersistedGroupLeaf {
  readonly kind: 'leaf';
  readonly id: string;
  readonly tabs: readonly string[];
  readonly activePath: string | null;
}

export interface PersistedGroupBranch {
  readonly kind: 'branch';
  readonly id: string;
  readonly orientation: SplitOrientation;
  readonly sizes: readonly number[];
  readonly children: readonly PersistedGroupNode[];
}

export type PersistedGroupNode = PersistedGroupLeaf | PersistedGroupBranch;

export interface PersistedEditorGroupsV2 {
  readonly version: 2;
  readonly root: PersistedGroupNode;
  readonly activeGroupId: string;
}
