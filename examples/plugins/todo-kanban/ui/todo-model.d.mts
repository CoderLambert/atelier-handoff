/**
 * @file Todo Kanban 纯数据模型的 TypeScript 类型声明。
 * @implementation 为测试与静态类型检查提供 todo-model.mjs 导出函数的精确类型签名。
 * @updated 2026-12-29T09:15:00-08:00
 */
export type TodoColumn = 'backlog' | 'doing' | 'done';
export type TodoPriority = 'normal' | 'p2' | 'p1';

export interface TodoChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface TodoCard {
  id: string;
  title: string;
  notes: string;
  column: TodoColumn;
  priority: TodoPriority;
  tags: string[];
  checklist: TodoChecklistItem[];
  source: 'user' | 'ai';
  linkedTicketId: string;
  updatedAt: string;
}

export interface TodoQuickInputResult {
  title: string;
  priority: TodoPriority;
  tags: string[];
}

export interface TodoFilterOptions {
  query?: string;
  priority?: 'all' | 'high';
  tag?: string;
}

export declare const COLUMNS: readonly TodoColumn[];
export declare const PRIORITIES: readonly TodoPriority[];
export declare const COLLECTION_PREFIX: string;

export declare function parseQuickInput(raw: unknown): TodoQuickInputResult;
export declare function normalizeChecklist(raw: unknown): TodoChecklistItem[];
export declare function normalizeTags(raw: unknown): string[];
export declare function normalizeCard(row: {
  key?: unknown;
  value?: unknown;
  updatedAt?: unknown;
}): TodoCard;
export declare function filterCards(
  cards: readonly TodoCard[],
  filters?: TodoFilterOptions,
): TodoCard[];
export declare function cyclePriority(current: TodoPriority): TodoPriority;
export declare function collectPopularTags(cards: readonly TodoCard[], limit?: number): string[];
