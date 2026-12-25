/**
 * @file 处理 Telegram 主控面板「模型与权限」分类的全部回调动作。
 * @implementation 负责移动审批开关、桌面回显同步、模型切换、思考深度与执行模式设置交互。
 * @updated 2026-12-25T09:14:00-08:00
 */
import { createHash } from 'node:crypto';
import type { ChannelExecutionMode } from '#shared/channels/channels.js';
import type { ReasoningEffort } from '#shared/types.js';
import type { MenuButton } from '../types.mjs';
import {
  EFFORT_LABELS,
  MODE_LABELS,
  PAGE_SIZE,
  clip,
  type MenuActionContext,
  type MenuActionResult,
  type MenuCommandStore,
} from './menu-types.mjs';

const VALID_EXECUTION_MODES: ReadonlySet<string> = new Set<ChannelExecutionMode>([
  'readonly',
  'edit',
  'automatic',
  'native',
]);

function isChannelExecutionMode(value: string): value is ChannelExecutionMode {
  return VALID_EXECUTION_MODES.has(value);
}

function encodeModelCallbackKey(modelId: string): string {
  if (/^[a-zA-Z0-9_-]{1,50}$/u.test(modelId)) {
    return modelId;
  }
  return `h_${createHash('sha256').update(modelId).digest('hex').slice(0, 16)}`;
}

export async function handleConfigMenuAction(
  store: MenuCommandStore,
  context: MenuActionContext,
): Promise<MenuActionResult | null> {
  const { channel, chatId, bindingId, action } = context;
  if (
    action === 'am:cat:config' ||
    action.startsWith('am:ap:') ||
    action.startsWith('am:sync:') ||
    action.startsWith('am:eset:') ||
    action.startsWith('am:xset:')
  ) {
    if (action.startsWith('am:ap:')) {
      const enabled = action === 'am:ap:1';
      await store.setMobileApproval?.({ channel, chatId, bindingId, enabled });
    } else if (action.startsWith('am:sync:')) {
      const mirrorDesktopReplies = action === 'am:sync:1';
      await store.updateChannelPreferences?.({ channel, chatId, bindingId, mirrorDesktopReplies });
    } else if (action.startsWith('am:eset:')) {
      const raw = action.slice('am:eset:'.length);
      const effort: ReasoningEffort | null =
        raw === 'off' ||
        raw === 'low' ||
        raw === 'medium' ||
        raw === 'high' ||
        raw === 'xhigh' ||
        raw === 'max'
          ? raw
          : null;
      const mapping = await store.getChannelSession(channel, chatId);
      if (mapping) {
        await store.updateSessionConfig?.(mapping.atelierSessionId, { effort });
      }
    } else if (action.startsWith('am:xset:')) {
      const rawMode = action.slice('am:xset:'.length);
      if (isChannelExecutionMode(rawMode)) {
        const mapping = await store.getChannelSession(channel, chatId);
        if (mapping?.targetKind === 'project' && mapping.projectId) {
          await store.setChannelSession({
            channel,
            chatId,
            bindingId,
            expectedRevision: mapping.routeRevision ?? null,
            executionMode: rawMode,
            target: {
              kind: 'session',
              sessionId: mapping.atelierSessionId,
              projectId: mapping.projectId,
            },
          });
        }
      }
    }

    const [mapping, bindings, modelInfo] = await Promise.all([
      store.getChannelSession(channel, chatId),
      store.listBindings?.(channel) ?? Promise.resolve([]),
      store.listAvailableModels?.() ?? Promise.resolve({ current: '', models: [] }),
    ]);
    const sessionDraft = mapping ? await store.getSessionDraft?.(mapping.atelierSessionId) : null;
    const binding = bindings.find((b) => b.id === bindingId);
    const mobileApproval = binding?.mobileApproval === true;
    const mirrorSync = binding?.mirrorDesktopReplies !== false;
    const activeModel = sessionDraft?.model || modelInfo.current || '默认';
    const effort = sessionDraft?.effort ?? 'default';
    const modeLabel =
      mapping?.targetKind === 'project' ? MODE_LABELS[mapping.executionMode] : '独立对话';

    return {
      replyText: [
        '**⚙️ 模型与权限设置**（与桌面端当前会话实时同步）',
        `• 当前模型：\`${activeModel}\``,
        `• 推理强度：**${EFFORT_LABELS[effort] ?? effort}**`,
        `• 执行模式：**${modeLabel}**`,
        `• 手机审批：**${mobileApproval ? '已开启' : '已关闭'}**`,
        `• 桌面完工同步：**${mirrorSync ? '已开启' : '已关闭'}**`,
      ].join('\n'),
      menuButtons: [
        [
          { label: '🤖 切换模型', data: 'am:mdl:0' },
          { label: '🧠 推理强度', data: 'am:eff' },
        ],
        [
          { label: '🔐 执行模式', data: 'am:mode' },
          {
            label: mobileApproval ? '📱 手机审批：开' : '📱 手机审批：关',
            data: mobileApproval ? 'am:ap:0' : 'am:ap:1',
          },
        ],
        [
          {
            label: mirrorSync ? '🔄 桌面同步：开' : '🔄 桌面同步：关',
            data: mirrorSync ? 'am:sync:0' : 'am:sync:1',
          },
          { label: '⬅️ 返回主菜单', data: 'am:home' },
        ],
      ],
    };
  }

  if (action.startsWith('am:mdl:')) {
    const offset = Math.max(0, Number(action.slice('am:mdl:'.length)) || 0);
    const [mapping, modelData] = await Promise.all([
      store.getChannelSession(channel, chatId),
      store.listAvailableModels?.() ?? Promise.resolve({ current: '', models: [] }),
    ]);
    const sessionDraft = mapping ? await store.getSessionDraft?.(mapping.atelierSessionId) : null;
    const current = sessionDraft?.model || modelData.current;
    const { models } = modelData;
    if (models.length === 0) {
      return {
        replyText: '暂未获取到可用模型列表，请检查网关或提供商配置。',
        menuButtons: [[{ label: '⬅️ 返回', data: 'am:cat:config' }]],
      };
    }
    const page = models.slice(offset, offset + PAGE_SIZE);
    const rows: MenuButton[][] = page.map((m) => {
      const mark = m.id === current ? '● ' : '';
      return [
        { label: `${mark}${clip(m.label, 34)}`, data: `am:mset:${encodeModelCallbackKey(m.id)}` },
      ];
    });
    const nav: MenuButton[] = [];
    if (offset > 0)
      nav.push({ label: '⬅️ 上一页', data: `am:mdl:${Math.max(0, offset - PAGE_SIZE)}` });
    if (offset + PAGE_SIZE < models.length)
      nav.push({ label: '下一页 ➡️', data: `am:mdl:${offset + PAGE_SIZE}` });
    if (nav.length) rows.push(nav);
    rows.push([
      { label: '⬅️ 返回', data: 'am:cat:config' },
      { label: '🏠 主菜单', data: 'am:home' },
    ]);
    return {
      replyText: `**🤖 选择模型**（当前：\`${current || '默认'}\`，共 ${models.length} 个）：`,
      menuButtons: rows,
    };
  }

  if (action.startsWith('am:mset:')) {
    const key = action.slice('am:mset:'.length);
    const { models } = (await store.listAvailableModels?.()) ?? { current: '', models: [] };
    let picked = models.find((m) => m.id === key || encodeModelCallbackKey(m.id) === key);
    if (!picked && /^\d+$/u.test(key)) {
      const legacyIdx = Number(key);
      if (Number.isInteger(legacyIdx) && legacyIdx >= 0) {
        picked = models[legacyIdx];
      }
    }
    if (!picked) {
      return {
        replyText: '模型索引已失效，请重新打开模型列表。',
        menuButtons: [[{ label: '🤖 重新选择', data: 'am:mdl:0' }]],
      };
    }
    const mapping = await store.getChannelSession(channel, chatId);
    if (!mapping) {
      return {
        replyText: '当前尚未绑定会话，请先在「会话与项目」中选择项目或会话。',
        menuButtons: [[{ label: '📂 会话与项目', data: 'am:cat:session' }]],
      };
    }
    await store.updateSessionConfig?.(mapping.atelierSessionId, { model: picked.id });
    return {
      replyText: `✅ 已将当前会话模型切换为 \`${picked.id}\`（桌面端同步生效）。`,
      menuButtons: [
        [
          { label: '⬅️ 模型与权限', data: 'am:cat:config' },
          { label: '🏠 主菜单', data: 'am:home' },
        ],
      ],
    };
  }

  if (action === 'am:eff') {
    return {
      replyText: '**🧠 选择推理强度**（同步作用于当前会话）：',
      menuButtons: [
        [
          { label: '默认', data: 'am:eset:default' },
          { label: '关闭', data: 'am:eset:off' },
          { label: '低', data: 'am:eset:low' },
        ],
        [
          { label: '中', data: 'am:eset:medium' },
          { label: '高', data: 'am:eset:high' },
          { label: '极高', data: 'am:eset:xhigh' },
          { label: '最高', data: 'am:eset:max' },
        ],
        [{ label: '⬅️ 返回', data: 'am:cat:config' }],
      ],
    };
  }

  if (action === 'am:mode') {
    const mapping = await store.getChannelSession(channel, chatId);
    if (mapping?.targetKind !== 'project') {
      return {
        replyText:
          '当前为独立对话模式，请先通过「会话与项目 → 切换项目」绑定具体项目后再调整执行模式。',
        menuButtons: [
          [
            { label: '📂 切换项目', data: 'at:l:0' },
            { label: '⬅️ 返回', data: 'am:cat:config' },
          ],
        ],
      };
    }
    return {
      replyText: `**🔐 选择项目执行模式**（当前：**${MODE_LABELS[mapping.executionMode]}**）：`,
      menuButtons: [
        [
          { label: '只读', data: 'am:xset:readonly' },
          { label: '编辑（需审批）', data: 'am:xset:edit' },
        ],
        [
          { label: '自动批准', data: 'am:xset:automatic' },
          { label: '本机原生', data: 'am:xset:native' },
        ],
        [{ label: '⬅️ 返回', data: 'am:cat:config' }],
      ],
    };
  }

  // 3. 研发与运维
  return null;
}
