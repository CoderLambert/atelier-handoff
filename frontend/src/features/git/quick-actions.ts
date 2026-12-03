/**
 * @file 声明 Git 模块对外暴露的快捷动作贡献项。
 * @implementation 通过约定式文件名 quick-actions.ts 由统一快捷入口注册表自动发现，无需修改中心注册代码。
 * @updated 2026-12-03T05:36:00-06:00
 */
import { Sparkles } from 'lucide-react';

export const quickActions = [
  {
    id: 'git.aiCommit',
    group: 'git' as const,
    titleKey: 'git:commit.ai',
    icon: Sparkles,
    when: ['projectAvailable', 'notGitBusy'] as const,
    target: {
      kind: 'panel' as const,
      panelId: 'atelier.git',
      tab: 'files' as const,
      panelAction: 'ai-commit',
    },
  },
] as const;
