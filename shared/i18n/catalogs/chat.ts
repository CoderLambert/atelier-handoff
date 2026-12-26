/**
 * @file 聚合导出对话、输入、工具与语音双语词条目录。
 * @implementation 按子域拆分为会话流、输入与队列、命令与工具以及顾问与语音四个子目录后聚合导出，保持原有 key 路径 100% 兼容。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { chatConversation } from './chat/conversation.js';
import { chatComposer } from './chat/composer.js';
import { chatCommands } from './chat/commands.js';
import { chatTools } from './chat/tools.js';
import { chatSideChat } from './chat/side-chat.js';
import { chatAdvisors } from './chat/advisors.js';
import { chatVoice } from './chat/voice.js';

export const chat = {
  ...chatConversation,
  ...chatComposer,
  ...chatCommands,
  ...chatTools,
  ...chatSideChat,
  ...chatAdvisors,
  ...chatVoice,
} as const;
