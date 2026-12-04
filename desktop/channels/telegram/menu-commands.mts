/**
 * @file 处理 Telegram 统一主控面板（/menu）的 4 分类交互逻辑。
 * @implementation 收敛会话与项目、模型与权限、定时任务、研发与运维控制面，支持历史会话切换、桌面等价配置与 Git 快捷操作。
 * @updated 2026-12-02T23:32:00-06:00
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

const PAGE_SIZE = 6;
const MODE_LABELS: Record<ChannelExecutionMode, string> = {
  readonly: '只读',
  edit: '编辑（需审批）',
  automatic: '自动批准',
  native: '本机原生',
};
const EFFORT_LABELS: Record<string, string> = {
  default: '默认',
  off: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
};

function clip(value: string, max: number): string {
  const single = value.replace(/\s+/gu, ' ').trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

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
  context: {
    channel: ChannelId;
    chatId: string;
    bindingId: string;
    action: string;
    onNewSession?: () => Promise<string>;
    onTriggerRebuild?: () => Promise<string>;
  },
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
      const mode = action.slice('am:xset:'.length) as ChannelExecutionMode;
      const mapping = await store.getChannelSession(channel, chatId);
      if (mapping?.targetKind === 'project' && mapping.projectId) {
        await store.setChannelSession({
          channel,
          chatId,
          bindingId,
          expectedRevision: mapping.routeRevision ?? null,
          executionMode: mode,
          target: {
            kind: 'session',
            sessionId: mapping.atelierSessionId,
            projectId: mapping.projectId,
          },
        });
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
    const rows: MenuButton[][] = page.map((m, idx) => {
      const globalIdx = offset + idx;
      const mark = m.id === current ? '● ' : '';
      return [{ label: `${mark}${clip(m.label, 34)}`, data: `am:mset:${globalIdx}` }];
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
    const idx = Number(action.slice('am:mset:'.length));
    const { models } = (await store.listAvailableModels?.()) ?? { current: '', models: [] };
    const picked = Number.isInteger(idx) && idx >= 0 ? models[idx] : undefined;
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
  if (action === 'am:cat:ops') {
    return {
      replyText:
        '**🛠️ 研发与运维**\n可查看当前绑定项目的 Git 改动、导出完整 Diff、快捷 AI 提交，或远程编译重启桌面端：',
      menuButtons: [
        [
          { label: '📊 Git 状态', data: 'am:git:st' },
          { label: '📄 导出 Diff', data: 'am:git:diff' },
        ],
        [
          { label: '✨ 快捷 AI 提交', data: 'am:git:ci' },
          { label: '🚀 远程编译重启', data: 'am:rebuild' },
        ],
        [{ label: '⬅️ 返回主菜单', data: 'am:home' }],
      ],
    };
  }

  if (action === 'am:rebuild') {
    const text = context.onTriggerRebuild
      ? await context.onTriggerRebuild()
      : '当前运行模式未启用远程编译重启。';
    return {
      replyText: text,
      menuButtons: [
        [
          { label: '⬅️ 研发与运维', data: 'am:cat:ops' },
          { label: '🏠 主菜单', data: 'am:home' },
        ],
      ],
    };
  }

  if (action === 'am:git:st' || action === 'am:git:diff' || action === 'am:git:ci') {
    const mapping = await store.getChannelSession(channel, chatId);
    if (mapping?.targetKind !== 'project' || !mapping.projectId) {
      return {
        replyText: '当前未绑定具体项目，请先在「会话与项目」中选择一个 Git 项目。',
        menuButtons: [
          [
            { label: '📂 切换项目', data: 'at:l:0' },
            { label: '🏠 主菜单', data: 'am:home' },
          ],
        ],
      };
    }
    const projectId = mapping.projectId;
    if (action === 'am:git:st') {
      const status = await store.getGitStatus?.(projectId);
      const staged = status?.staged ?? [];
      const unstaged = status?.unstaged ?? [];
      const untracked = status?.untracked ?? [];
      const total = staged.length + unstaged.length + untracked.length;
      const sample = [
        ...staged.slice(0, 5).map((f) => `• [已暂存] \`${f.path}\``),
        ...unstaged.slice(0, 5).map((f) => `• [未暂存] \`${f.path}\``),
        ...untracked.slice(0, 5).map((f) => `• [未跟踪] \`${f.path}\``),
      ];
      return {
        replyText: [
          `**📊 Git 工作区状态**（分支 \`${status?.branch ?? '未知'}\`）`,
          total === 0
            ? '工作区干净，暂无未提交改动。'
            : `已暂存 ${staged.length} · 未暂存 ${unstaged.length} · 未跟踪 ${untracked.length}`,
          ...sample,
        ].join('\n'),
        menuButtons: [
          [
            { label: '📄 导出 Diff', data: 'am:git:diff' },
            { label: '✨ 快捷 AI 提交', data: 'am:git:ci' },
          ],
          [
            { label: '⬅️ 研发与运维', data: 'am:cat:ops' },
            { label: '🏠 主菜单', data: 'am:home' },
          ],
        ],
      };
    }
    if (action === 'am:git:diff') {
      const unstaged = (await store.getGitDiff?.(projectId, 'unstaged')) ?? '';
      const staged = (await store.getGitDiff?.(projectId, 'staged')) ?? '';
      const combined = [
        staged ? `# Staged Diff\n${staged}` : '',
        unstaged ? `# Unstaged Diff\n${unstaged}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      if (!combined.trim()) {
        return {
          replyText: '当前没有可导出的 Diff 内容（工作区干净）。',
          menuButtons: [[{ label: '⬅️ 研发与运维', data: 'am:cat:ops' }]],
        };
      }
      return {
        replyText: `📄 已生成工作区 Diff（${combined.length} 字符），已通过附件发送。`,
        document: {
          filename: `workspace-${Date.now()}.diff`,
          content: combined,
          caption: '工作区最新 Git Diff',
        },
        menuButtons: [
          [
            { label: '⬅️ 研发与运维', data: 'am:cat:ops' },
            { label: '🏠 主菜单', data: 'am:home' },
          ],
        ],
      };
    }
    if (action === 'am:git:ci') {
      const result = await store.triggerQuickAiCommit?.(projectId);
      const oid = result?.commit?.oid ? `\`${result.commit.oid.slice(0, 8)}\` ` : '';
      const subject = result?.commit?.subject ?? result?.message ?? '已完成提交。';
      return {
        replyText: `✅ 快捷 AI 提交完成：${oid}${subject}`,
        menuButtons: [
          [
            { label: '📊 查看 Git 状态', data: 'am:git:st' },
            { label: '🏠 主菜单', data: 'am:home' },
          ],
        ],
      };
    }
  }

  return buildHomeMenu();
}
