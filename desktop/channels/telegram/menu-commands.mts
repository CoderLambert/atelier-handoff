/**
 * @file 处理 Telegram 统一主控面板（/menu）的主入口与会话分类交互。
 * @implementation 承接主控首页与会话/项目分类，将模型权限与研发运维动作分别委托至 menu-config 与 menu-ops。
 * @updated 2026-12-03T23:52:00-06:00
 */
import type { ChannelSessionTarget } from '#shared/channels/channels.js';
import type { MenuButton } from '../types.mjs';
import { handleConfigMenuAction } from './menu-config.mjs';
import { handleOpsMenuAction } from './menu-ops.mjs';
import {
  PAGE_SIZE,
  clip,
  type MenuActionContext,
  type MenuActionResult,
  type MenuCommandStore,
} from './menu-types.mjs';

export type { MenuActionContext, MenuActionResult, MenuCommandStore };

export function buildHomeMenu(): MenuActionResult {
  return {
    replyText: [
      '**Atelier 主控面板**',
      '选择下方分类快速切换会话、调整模型与权限、管理定时任务或执行远程运维：',
    ].join('\n'),
    menuButtons: [
      [
        { label: '💬 会话与项目', data: 'am:cat:session' },
        { label: '⚙️ 模型与权限', data: 'am:cat:config' },
      ],
      [
        { label: '⏰ 定时任务', data: 'as:l:0' },
        { label: '🛠️ 研发与运维', data: 'am:cat:ops' },
      ],
    ],
  };
}

export async function handleMenuAction(
  store: MenuCommandStore,
  context: MenuActionContext,
): Promise<MenuActionResult> {
  const { channel, chatId, bindingId, action } = context;

  if (action === 'am:home') return buildHomeMenu();

  // 1. 会话与项目
  if (action === 'am:cat:session') {
    const mapping = await store.getChannelSession(channel, chatId);
    const scope =
      mapping?.targetKind === 'project'
        ? `项目会话 (${mapping.atelierSessionId.slice(0, 8)})`
        : mapping
          ? `独立会话 (${mapping.atelierSessionId.slice(0, 8)})`
          : '未绑定会话';
    return {
      replyText: `**💬 会话与项目**\n当前绑定：\`${scope}\``,
      menuButtons: [
        [
          { label: '📂 切换项目', data: 'at:l:0' },
          { label: '📜 历史会话', data: 'am:sess:0' },
        ],
        [
          { label: '✨ 新建会话', data: 'am:new' },
          { label: '💬 最近上下文', data: 'am:ctx' },
        ],
        [{ label: '⬅️ 返回主菜单', data: 'am:home' }],
      ],
    };
  }

  if (action === 'am:new') {
    const text = context.onNewSession ? await context.onNewSession() : '无法新建会话。';
    return {
      replyText: text,
      menuButtons: [
        [
          { label: '⬅️ 会话与项目', data: 'am:cat:session' },
          { label: '🏠 主菜单', data: 'am:home' },
        ],
      ],
    };
  }

  if (action.startsWith('am:sess:')) {
    const offset = Math.max(0, Number(action.slice('am:sess:'.length)) || 0);
    const mapping = await store.getChannelSession(channel, chatId);
    const projectId = mapping?.targetKind === 'project' ? mapping.projectId : null;
    const sessions = (await store.listProjectSessions?.(projectId)) ?? [];
    if (sessions.length === 0) {
      return {
        replyText: '当前范围内暂无可切换的活跃会话。',
        menuButtons: [
          [
            { label: '✨ 新建会话', data: 'am:new' },
            { label: '⬅️ 返回', data: 'am:cat:session' },
          ],
        ],
      };
    }
    const page = sessions.slice(offset, offset + PAGE_SIZE);
    const rows: MenuButton[][] = page.map((s) => {
      const currentMark = mapping?.atelierSessionId === s.id ? '● ' : '';
      return [
        { label: `${currentMark}${clip(s.title || s.id.slice(0, 8), 32)}`, data: `am:sel:${s.id}` },
      ];
    });
    const nav: MenuButton[] = [];
    if (offset > 0)
      nav.push({ label: '⬅️ 上一页', data: `am:sess:${Math.max(0, offset - PAGE_SIZE)}` });
    if (offset + PAGE_SIZE < sessions.length)
      nav.push({ label: '下一页 ➡️', data: `am:sess:${offset + PAGE_SIZE}` });
    if (nav.length) rows.push(nav);
    rows.push([
      { label: '⬅️ 返回', data: 'am:cat:session' },
      { label: '🏠 主菜单', data: 'am:home' },
    ]);
    return {
      replyText: `**📜 历史会话列表**（共 ${sessions.length} 个，点击切换）：`,
      menuButtons: rows,
    };
  }

  if (action.startsWith('am:sel:')) {
    const sessionId = action.slice('am:sel:'.length);
    const current = await store.getChannelSession(channel, chatId);
    const target: ChannelSessionTarget =
      current?.targetKind === 'project' && current.projectId
        ? {
            channel,
            chatId,
            bindingId,
            expectedRevision: current.routeRevision ?? null,
            executionMode: current.executionMode,
            target: { kind: 'session', sessionId, projectId: current.projectId },
          }
        : {
            channel,
            chatId,
            bindingId,
            expectedRevision: current?.routeRevision ?? null,
            target: { kind: 'session', sessionId },
          };
    const updated = await store.setChannelSession(target);
    return {
      replyText: `✅ 已切换到会话 \`${updated.atelierSessionId.slice(0, 8)}\`，现在发消息将直接续聊该会话。`,
      menuButtons: [
        [{ label: '💬 查看最近上下文', data: 'am:ctx' }],
        [
          { label: '⬅️ 历史会话', data: 'am:sess:0' },
          { label: '🏠 主菜单', data: 'am:home' },
        ],
      ],
    };
  }

  if (action === 'am:ctx') {
    const mapping = await store.getChannelSession(channel, chatId);
    if (!mapping) {
      return {
        replyText: '当前未绑定会话。',
        menuButtons: [[{ label: '⬅️ 返回', data: 'am:cat:session' }]],
      };
    }
    const messages = (await store.getRecentMessages?.(mapping.atelierSessionId, 8)) ?? [];
    const recent = messages.slice(-4);
    if (recent.length === 0) {
      return {
        replyText: `会话 \`${mapping.atelierSessionId.slice(0, 8)}\` 暂无历史消息。`,
        menuButtons: [
          [
            { label: '⬅️ 返回', data: 'am:cat:session' },
            { label: '🏠 主菜单', data: 'am:home' },
          ],
        ],
      };
    }
    const lines = recent.map((m) => {
      const role = m.role === 'user' ? '👤 你' : '🤖 AI';
      return `${role}：${clip(m.text, 180)}`;
    });
    return {
      replyText: [
        `**💬 最近上下文**（\`${mapping.atelierSessionId.slice(0, 8)}\`）`,
        '',
        ...lines,
      ].join('\n'),
      menuButtons: [
        [
          { label: '⬅️ 会话与项目', data: 'am:cat:session' },
          { label: '🏠 主菜单', data: 'am:home' },
        ],
      ],
    };
  }

  // 2. 模型与权限
  const configResult = await handleConfigMenuAction(store, context);
  if (configResult) return configResult;

  const opsResult = await handleOpsMenuAction(store, context);
  if (opsResult) return opsResult;

  return buildHomeMenu();
}
