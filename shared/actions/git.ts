/**
 * @file 声明 Git 领域的统一工作台动作。
 * @implementation 单源注册 Git 拉取、AI 提交、推送与刷新状态动作，供工具栏按钮与顶栏快捷入口共享，其中 AI 提交同时暴露给桌面会话 LLM 工具层。
 * @updated 2026-12-11T06:38:00-08:00
 */
import { defineAction } from './types.js';

export const gitActions = [
  defineAction({
    id: 'git.pull',
    pluginId: 'atelier.git',
    group: 'git',
    titleKey: 'git:action.pull',
    descriptionKey: 'git:action.pullDesc',
    icon: 'arrow-down',
    order: 10,
    when: ['projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'mutate',
    target: {
      kind: 'panel',
      panelId: 'atelier.git',
      tab: 'files',
      panelAction: 'pull',
    },
  }),
  defineAction({
    id: 'git.aiCommit',
    pluginId: 'atelier.git',
    group: 'git',
    titleKey: 'git:commit.ai',
    descriptionKey: 'git:action.aiCommitDesc',
    icon: 'sparkles',
    order: 20,
    when: ['projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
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
  defineAction({
    id: 'git.push',
    pluginId: 'atelier.git',
    group: 'git',
    titleKey: 'git:action.push',
    descriptionKey: 'git:action.pushDesc',
    icon: 'arrow-up',
    order: 30,
    when: ['projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'mutate',
    target: {
      kind: 'panel',
      panelId: 'atelier.git',
      tab: 'files',
      panelAction: 'push',
    },
  }),
  defineAction({
    id: 'git.refresh',
    pluginId: 'atelier.git',
    group: 'git',
    titleKey: 'git:action.refresh',
    descriptionKey: 'git:action.refreshDesc',
    icon: 'refresh-cw',
    order: 40,
    when: ['projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'read',
    target: {
      kind: 'panel',
      panelId: 'atelier.git',
      tab: 'files',
      panelAction: 'refresh',
    },
  }),
] as const;
