/**
 * @file 定义扩展与文件补全选择器的 Props、句柄、光标快照与范围过滤辅助函数。
 * @implementation 隔离 ExtensionPicker 的共享类型、初始常量及 Agent 扩展作用域裁剪纯函数。
 * @updated 2026-12-31T22:51:00+08:00
 */
import type { ComponentType, KeyboardEvent as ReactKeyboardEvent, Ref, RefObject } from 'react';
import type { AgentSessionInfo, Draft, Extension } from '@shared/types';
import type { ComposerEditorHandle } from '@/types/composer-editor';
import type { SessionSkillScope } from '@/use-query/skill-inheritance/keys';
import type { CompletionTrigger } from './model';

export interface ExtensionPickerHandle {
  browseRoles(): void;
  handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): boolean;
}

export type PickerDraftPatch = Partial<Pick<Draft, 'text' | 'extensionSelections'>>;

export interface ExtensionPickerProps {
  projectId?: string;
  sessionId?: string;
  skillScope: SessionSkillScope;
  sessionSkillIds: ReadonlySet<string>;
  agent?: AgentSessionInfo;
  contextAllowed?: boolean;
  draft: Draft;
  selectionMode: Draft['mode'];
  onChange: (patch: PickerDraftPatch) => void;
  editor: ComposerEditorHandle | null;
  launcher?: {
    ref: RefObject<HTMLButtonElement | null>;
    listId: string;
    open: boolean;
    disabled: boolean;
    close: () => void;
  };
  planArgument?: boolean;
  onPlan?: () => void;
  onCompact?: () => void;
  onDismissPlan?: () => void;
  planDisabled?: boolean;
  onUpload?: () => void;
  uploadUnavailableHint?: string;
  onContext?: () => void;
  onSkills?: () => void;
  slashOnly?: boolean;
  skillsAllowed?: boolean;
  extraShortcuts?: PickerShortcutItem[];
  composing?: boolean;
  keyHandlerRef: Ref<ExtensionPickerHandle>;
}

export interface FileCompletionRow {
  path: string;
  name: string;
  dir: string;
  size: number;
  label: string;
  isDirectory: boolean;
}

export interface PickerShortcutItem {
  id: string;
  name: string;
  description: string;
  icon: ComponentType;
  choose?: () => void;
  disabled?: boolean;
}

export interface Cursor {
  text: string;
  start: number;
  end: number;
  focused: boolean;
  disabled: boolean;
}

export const emptyCursor: Cursor = { text: '', start: 0, end: 0, focused: false, disabled: false };
export const launchedSlash: CompletionTrigger = {
  start: 0,
  end: 0,
  symbol: '/',
  query: '',
  word: '',
};

export function scopeExtensions(items: Extension[], agent?: AgentSessionInfo): Extension[] {
  if (!agent) return items;
  return items.flatMap((item): Extension[] => {
    if (
      item.kind === 'skill' &&
      agent.skills.some((ref) => ref.id === item.id && ref.version === item.version)
    )
      return [item];
    if (item.kind !== 'mcp') return [];
    const ref = agent.mcp.find((ref) => ref.id === item.id && ref.version === item.version);
    return ref
      ? [
          {
            ...item,
            allowedTools: item.allowedTools.filter((tool) => ref.tools.includes(tool.name)),
          },
        ]
      : [];
  });
}
