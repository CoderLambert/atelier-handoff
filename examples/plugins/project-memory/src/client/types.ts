/**
 * @file 定义项目记忆工作台数据与控件契约。
 * @implementation 校验偏好候选，复用共享召回和规则检查协议，声明编辑时的版本前置条件。
 * @updated 2027-01-01T00:32:00+08:00
 */
import type { ComponentType } from 'react';
import type { Recall } from '../shared/recall';
export { effectiveRecall, parseTriggerList, recallSchema, type Recall } from '../shared/recall';
import * as z from 'zod/mini';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostCheckboxProps,
  AtelierHostSwitchProps,
  AtelierHostTextareaProps,
} from '@atelier/plugin-sdk';

export { reviewPrompt, ruleAdviceSchema, type RuleAdvice } from '../shared/rule-advice';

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
  readonly recall?: Recall;
  readonly tags: readonly string[];
  readonly updatedAt: string;
}

const nonBlank = z.string().check(z.regex(/\S/u));
export const suggestionSchema = z.object({
  id: nonBlank,
  title: nonBlank,
  content: nonBlank,
  previousContent: z.optional(z.string()),
});
export type MemorySuggestion = z.infer<typeof suggestionSchema>;
export type SuggestionAction = 'memory.acceptSuggestion' | 'memory.dismissSuggestion';

export interface MemoryState {
  readonly suggestion?: MemorySuggestion;
  readonly autoInject: boolean;
  readonly items: readonly MemoryItem[];
  readonly pinnedCount: number;
  readonly storageMode: StorageMode;
  readonly loading: boolean;
  readonly error: string;
}

export interface MemoryListResponse {
  readonly suggestion?: unknown;
  readonly autoInject?: boolean;
  readonly items?: readonly MemoryItem[];
  readonly total?: number;
  readonly pinnedCount?: number;
  readonly storageMode?: StorageMode;
}

export interface MemoryUpsertPayload {
  readonly id?: string;
  readonly expectedUpdatedAt?: string;
  readonly title: string;
  readonly content: string;
  readonly category: MemoryCategory;
  readonly pinned: boolean;
  readonly recall?: Recall;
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
