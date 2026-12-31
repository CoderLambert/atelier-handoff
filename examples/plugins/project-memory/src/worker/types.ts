/**
 * @file examples/plugins/project-memory/src/worker/types.ts
 * @implementation 项目记忆、可选召回策略、分类常量与停用词表。
 * @updated 2027-01-01T00:30:00+08:00
 */
import type { Recall } from '../shared/recall';

export type MemoryCategory = 'rule' | 'adr' | 'pitfall' | 'command' | 'note';
export type StorageMode = 'fs' | 'memory';

export interface MemoryItem {
  id: string;
  title: string;
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  recall?: Recall;
  tags: string[];
  updatedAt: string;
}

export interface MemoryStore {
  version: number;
  autoInject: boolean;
  items: MemoryItem[];
}

export const PLUGIN_ID = 'community.project-memory';
export const STORE_DIR = '.atelier';
export const STORE_PATH = '.atelier/project-memory.json';
export const EXPORT_DIR = 'docs';
export const EXPORT_PATH = 'docs/PROJECT_MEMORY.md';
export const MAX_PROMPT_CONTEXT_CHARS = 1800;

export const VALID_CATEGORIES: readonly MemoryCategory[] = [
  'rule',
  'adr',
  'pitfall',
  'command',
  'note',
];
export const CATEGORY_SET = new Set<string>(VALID_CATEGORIES);
export const CATEGORY_PRIORITY: Record<MemoryCategory, number> = {
  rule: 0,
  adr: 1,
  pitfall: 2,
  command: 3,
  note: 4,
};
export const CATEGORY_TITLES: Record<MemoryCategory, string> = {
  rule: 'Rules & Conventions',
  adr: 'Architecture Decision Records (ADRs)',
  pitfall: 'Pitfalls & Gotchas',
  command: 'Commands & Workflows',
  note: 'Notes',
};

export const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'have',
  'are',
  'was',
  'were',
  'will',
  'can',
  'not',
  'but',
  'you',
  'your',
  'our',
  'all',
  'any',
  'how',
  'why',
  'what',
  'when',
  'where',
  'which',
  'into',
  'onto',
  'about',
  'after',
  'before',
  'please',
  'help',
  'make',
  'need',
  'want',
  'should',
  'could',
  'would',
]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
