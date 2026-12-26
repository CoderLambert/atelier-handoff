/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/types.ts
 * @implementation FileTreeSidebar 内部状态类型与常量（侧边栏页签、行内编辑、右键菜单、确认弹层与对比弹窗）。
 * @updated 2026-12-26
 */

import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import type { CodeExplorerActions } from '../types';

export type SidebarTab = 'files' | 'pinned';

export type InlineEditState =
  | {
      readonly mode: 'create-file' | 'create-dir';
      readonly parentDir: string;
    }
  | {
      readonly mode: 'rename';
      readonly targetPath: string;
      readonly isDirectory: boolean;
      readonly originalName: string;
    };

export interface ContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly targetPath: string;
  readonly isDirectory: boolean;
  readonly isRoot?: boolean;
}

export type PendingConfirmState =
  | {
      readonly kind: 'delete';
      readonly targetPath: string;
      readonly isDirectory: boolean;
      readonly dirtyPaths: readonly string[];
    }
  | {
      readonly kind: 'delete-batch';
      readonly targets: readonly { readonly path: string; readonly isDirectory: boolean }[];
      readonly dirtyPaths: readonly string[];
    }
  | {
      readonly kind: 'rename-dirty';
      readonly fromPath: string;
      readonly toPath: string;
      readonly isDirectory: boolean;
      readonly dirtyPaths: readonly string[];
    };

export interface CompareModalState {
  readonly leftPath: string;
  readonly rightPath: string;
  readonly loading: boolean;
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
  readonly identical: boolean;
  readonly error: string;
}

export const MAX_DROPPED_FILE_BYTES = 2 * 1024 * 1024;
export const TREE_DRAG_MIME = 'application/x-atelier-tree-paths';

export interface FileTreeSidebarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}
