/**
 * @file 定义 Telegram 主控菜单存储接口、上下文类型、文案映射常量与文本截断辅助函数。
 * @implementation 剥离 menu-commands 的类型契约与常量工具，供会话、配置、运维三类菜单处理器复用。
 * @updated 2026-12-03T23:51:00-06:00
 */
import type {
  ChannelBinding,
  ChannelExecutionMode,
  ChannelId,
  ChannelSessionMapping,
  ChannelSessionTarget,
} from '../../../shared/channels.js';
import type { Draft, ReasoningEffort } from '../../../shared/types.js';
import type { MenuButton } from '../types.mjs';

export interface MenuCommandStore {
  getChannelSession(channel: ChannelId, chatId: string): Promise<ChannelSessionMapping | null>;
  setChannelSession(input: ChannelSessionTarget): Promise<ChannelSessionMapping>;
  listBindings?(channel?: ChannelId): Promise<ChannelBinding[]>;
  setMobileApproval?(input: {
    channel: ChannelId;
    chatId: string;
    bindingId: string;
    enabled: boolean;
  }): Promise<void>;
  updateChannelPreferences?(input: {
    channel: ChannelId;
    chatId: string;
    bindingId: string;
    mirrorDesktopReplies?: boolean;
  }): Promise<void>;
  listProjectSessions?(
    projectId: string | null,
  ): Promise<Array<{ id: string; projectId: string | null; title: string; updatedAt: string }>>;
  getRecentMessages?(
    sessionId: string,
    limit?: number,
  ): Promise<Array<{ role: string; text: string; createdAt?: string }>>;
  listAvailableModels?(): Promise<{
    current: string;
    models: Array<{ id: string; label: string }>;
  }>;
  getSessionDraft?(
    sessionId: string,
  ): Promise<Pick<
    Draft,
    'model' | 'effort' | 'mode' | 'executionPreference' | 'approvalMode'
  > | null>;
  updateSessionConfig?(
    sessionId: string,
    patch: { model?: string; effort?: ReasoningEffort | null },
  ): Promise<void>;
  getGitStatus?(projectId: string): Promise<{
    branch?: string;
    staged?: Array<{ path: string; status?: string }>;
    unstaged?: Array<{ path: string; status?: string }>;
    untracked?: Array<{ path: string }>;
  }>;
  getGitDiff?(projectId: string, layer?: 'unstaged' | 'staged'): Promise<string>;
  triggerQuickAiCommit?(
    projectId: string,
  ): Promise<{ commit?: { oid?: string; subject?: string }; message?: string }>;
}

export interface MenuActionResult {
  replyText: string;
  menuButtons?: MenuButton[][];
  document?: { filename: string; content: string; caption?: string };
}

export const PAGE_SIZE = 6;
export const MODE_LABELS: Record<ChannelExecutionMode, string> = {
  readonly: '只读',
  edit: '编辑（需审批）',
  automatic: '自动批准',
  native: '本机原生',
};
export const EFFORT_LABELS: Record<string, string> = {
  default: '默认',
  off: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
};

export function clip(value: string, max: number): string {
  const single = value.replace(/\s+/gu, ' ').trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

export interface MenuActionContext {
  channel: ChannelId;
  chatId: string;
  bindingId: string;
  action: string;
  onNewSession?: () => Promise<string>;
  onTriggerRebuild?: () => Promise<string>;
}
