/**
 * @file 定义侧聊面板与工作台的交接契约。
 * @implementation 使用类型化会话目标和幂等锚点意图传递导航及打开会话操作。
 * @updated 2026-11-30T00:32+08:00
 */
import type { Session } from '@shared/types';
import type { PanelInstance, PanelViewProps, SessionPanelTarget } from '@/panel-sdk';

export interface SideChatAnchorIntent {
  parentId: string;
  anchorMessageId: string;
  idempotencyKey: string;
}

export interface SideChatPanelProps extends PanelViewProps<
  PanelInstance<'atelier.side-chat', SessionPanelTarget>
> {
  parent: Session;
  parentWorkspaceId?: string;
  anchor?: SideChatAnchorIntent;
  onAnchorConsumed: (idempotencyKey: string) => void;
  defaultModel: string;
  onOpenSession: (sessionId: string) => void;
  onOpenLink?: (url: string, destination: 'internal' | 'external') => Promise<void>;
}
