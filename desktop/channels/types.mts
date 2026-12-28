/**
 * @file 定义外部消息通道适配器接口与消息模型。
 * @implementation 解耦 ChannelManager 与具体协议实现（如 grammY），统一入站、出站、编辑与状态监听契约。
 * @updated 2026-12-02T22:18:00-06:00
 */
import type { ChannelId, ChannelStatus, ChannelTestResult } from '#shared/channels/channels.js';

export interface InboundMessage {
  channel: ChannelId;
  chatId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  senderUsername: string | null;
  privateChat?: boolean;
  pairingOnly?: boolean;
  projectAction?: ProjectChoice;
  taskAction?: TaskChoice;
  menuAction?: string;
  approvalAction?: { decision: 'allow' | 'deny'; token: string };
  text: string;
  receivedAt: string;
}

export type ProjectChoice =
  | { kind: 'page'; offset: number }
  | { kind: 'project'; projectId: string }
  | { kind: 'assistant' };

export interface ProjectButton {
  label: string;
  action: ProjectChoice;
}

export type TaskChoice =
  | { kind: 'list'; offset: number }
  | { kind: 'view'; taskId: string }
  | { kind: 'run'; taskId: string }
  | { kind: 'toggle'; taskId: string }
  | { kind: 'history'; taskId: string }
  | { kind: 'edit'; taskId: string }
  | { kind: 'exportLog'; taskId: string };

export interface TaskButton {
  label: string;
  action: TaskChoice;
}

export interface MenuButton {
  label: string;
  data: string;
}

export interface OutboundMessageRef {
  messageId: string;
}

export type InboundMessageHandler = (message: InboundMessage) => void | Promise<void>;
export type ChannelStatusListener = (status: ChannelStatus) => void;

export interface ChannelAdapter {
  readonly id: ChannelId;
  start(token: string): Promise<void>;
  stop(): Promise<void>;
  testConnection(token: string): Promise<ChannelTestResult>;
  send(chatId: string, text: string): Promise<OutboundMessageRef>;
  sendProjectChoices?(chatId: string, text: string, choices: ProjectButton[]): Promise<void>;
  sendTaskChoices?(chatId: string, text: string, rows: TaskButton[][]): Promise<void>;
  sendMenuChoices?(chatId: string, text: string, rows: MenuButton[][]): Promise<void>;
  sendApproval?(
    chatId: string,
    text: string,
    token: string,
    labels: { allow: string; deny: string },
  ): Promise<void>;
  editApproval?(chatId: string, messageId: string, text: string): Promise<void>;
  sendDocument?(
    chatId: string,
    filename: string,
    content: string | Uint8Array,
    caption?: string,
  ): Promise<OutboundMessageRef>;
  startTyping?(chatId: string): void;
  stopTyping?(chatId: string): void;
  edit(chatId: string, messageId: string, text: string): Promise<void>;
  getStatus(): ChannelStatus;
  onMessage(handler: InboundMessageHandler): () => void;
  onStatusChange(listener: ChannelStatusListener): () => void;
}
