import type { ComponentType } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostCheckboxProps,
  AtelierHostSwitchProps,
  AtelierHostTextareaProps,
} from '@atelier/plugin-sdk';

export const PLUGIN_ID = 'community.project-memory' as const;

export type MemoryCategory = 'rule' | 'adr' | 'pitfall' | 'command' | 'note';
export type MemoryFilterCategory = 'all' | MemoryCategory;
export type StorageMode = 'fs' | 'memory';

export interface MemoryItem {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly category: MemoryCategory;
  readonly pinned: boolean;
  readonly tags: readonly string[];
  readonly updatedAt: string;
}

export interface MemoryState {
  readonly autoInject: boolean;
  readonly items: readonly MemoryItem[];
  readonly pinnedCount: number;
  readonly storageMode: StorageMode;
  readonly loading: boolean;
  readonly error: string;
}

export interface MemoryListResponse {
  readonly autoInject?: boolean;
  readonly items?: readonly MemoryItem[];
  readonly total?: number;
  readonly pinnedCount?: number;
  readonly storageMode?: StorageMode;
}

export interface MemoryUpsertPayload {
  readonly id?: string;
  readonly title: string;
  readonly content: string;
  readonly category: MemoryCategory;
  readonly pinned: boolean;
  readonly tags: string | readonly string[];
}

export interface MemoryExportResponse {
  readonly ok?: boolean;
  readonly written?: boolean;
  readonly path?: string;
  readonly count?: number;
  readonly bytes?: number;
  readonly error?: string;
}

export interface HostUiComponents {
  readonly Button: ComponentType<AtelierHostButtonProps>;
  readonly Badge: ComponentType<AtelierHostBadgeProps>;
  readonly Input: ComponentType<AtelierHostInputProps>;
  readonly Switch: ComponentType<AtelierHostSwitchProps>;
  readonly Checkbox: ComponentType<AtelierHostCheckboxProps>;
  readonly Textarea: ComponentType<AtelierHostTextareaProps>;
}

export const CATEGORIES: readonly { readonly id: MemoryFilterCategory; readonly label: string }[] =
  [
    { id: 'all', label: 'All' },
    { id: 'rule', label: 'Rule' },
    { id: 'adr', label: 'ADR' },
    { id: 'pitfall', label: 'Pitfall' },
    { id: 'command', label: 'Command' },
    { id: 'note', label: 'Note' },
  ];

export const FORM_CATEGORIES: readonly { readonly id: MemoryCategory; readonly label: string }[] = [
  { id: 'rule', label: 'Rule' },
  { id: 'adr', label: 'ADR' },
  { id: 'pitfall', label: 'Pitfall' },
  { id: 'command', label: 'Command' },
  { id: 'note', label: 'Note' },
];

export const CATEGORY_LABELS: Readonly<Record<MemoryCategory, string>> = {
  rule: 'Rule',
  adr: 'ADR',
  pitfall: 'Pitfall',
  command: 'Command',
  note: 'Note',
};

export function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
