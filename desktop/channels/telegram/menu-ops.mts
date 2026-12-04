/**
 * @file 处理 Telegram 主控面板「研发与运维」分类的回调动作。
 * @implementation 负责远程重建触发、Git 状态查看、Diff 文档导出与快捷 AI 提交交互。
 * @updated 2026-12-03T23:52:00-06:00
 */
import {
  clip,
  type MenuActionContext,
  type MenuActionResult,
  type MenuCommandStore,
} from './menu-types.mjs';

export async function handleOpsMenuAction(
  store: MenuCommandStore,
  context: MenuActionContext,
): Promise<MenuActionResult | null> {
  const { channel, chatId, bindingId, action } = context;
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

  return null;
}
