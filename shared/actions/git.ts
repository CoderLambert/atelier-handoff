/**
 * @file 声明 Git 领域的统一工作台动作。
 * @implementation 同时向顶栏快捷入口与桌面会话 LLM 工具层暴露 AI 快速提交弹窗唤起动作，补全四要素工具描述与边界声明。
 * @updated 2026-12-04T11:02:00+08:00
 */
import { defineAction } from './types.js';

export const gitActions = [
  defineAction({
    id: 'git.aiCommit',
    group: 'git',
    titleKey: 'git:commit.ai',
    icon: 'sparkles',
    order: 10,
    when: ['projectAvailable', 'notGitBusy'],
    exposure: ['ui', 'llm'],
    llmToolName: 'open_git_ai_commit',
    llmDescription:
      'Open the right-side Git panel on the file-changes tab and launch the AI quick-commit confirmation dialog in the user’s active desktop workbench. Call when the user asks to open or start an AI/quick commit in the UI; requires an available project repository and shows a localized toast instead of a dialog if there are no changes, unresolved conflicts, or a pending multi-commit plan. Does NOT automatically stage files or create a Git commit without explicit user confirmation in the dialog—do not call this if the user asked you to run git commit directly via shell.',
    riskLevel: 'ui',
    target: {
      kind: 'panel',
      panelId: 'atelier.git',
      tab: 'files',
      panelAction: 'ai-commit',
    },
  }),
] as const;
