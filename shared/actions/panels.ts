/**
 * @file 声明工作台面板导航领域的受控 LLM 动作。
 * @implementation 为交互会话提供静态 schema 的面板与子视图展开工具（含定时任务面板与各表面参数说明），UI 列表仍从 panels/registry 单源派生。
 * @updated 2026-12-04T11:02:00+08:00
 */
import { z } from 'zod';
import { assertNever } from '../errors.js';
import { defineAction, type WorkbenchActionTarget } from './types.js';

const panelSurfaceSchema = z
  .enum(['git_changes', 'git_history', 'git_worktrees', 'terminal', 'browser', 'schedules'])
  .describe(
    'Target right-side workbench panel or Git sub-view to open: "git_changes" (working tree file diffs & staging), "git_history" (branch graph & commit log), "git_worktrees" (worktree list & creation), "terminal" (interactive PTY shell), "browser" (embedded desktop browser), or "schedules" (scheduled/script automation drawer for the current project).',
  );

function mapSurfaceToTarget(surface: z.infer<typeof panelSurfaceSchema>): WorkbenchActionTarget {
  switch (surface) {
    case 'git_changes':
      return { kind: 'panel', panelId: 'atelier.git', tab: 'files' };
    case 'git_history':
      return { kind: 'panel', panelId: 'atelier.git', tab: 'history' };
    case 'git_worktrees':
      return { kind: 'panel', panelId: 'atelier.git', tab: 'worktrees' };
    case 'terminal':
      return { kind: 'panel', panelId: 'atelier.terminal' };
    case 'browser':
      return { kind: 'panel', panelId: 'atelier.browser' };
    case 'schedules':
      return { kind: 'panel', panelId: 'atelier.schedule' };
    default:
      return assertNever(surface);
  }
}

export const panelActions = [
  defineAction({
    id: 'workbench.openPanel',
    group: 'tools',
    titleKey: 'workbench:quickActions.trigger',
    icon: 'zap',
    order: 100,
    when: ['notGitBusy'],
    exposure: ['llm'],
    llmToolName: 'open_workbench_panel',
    llmDescription:
      'Open or switch to a right-side tool panel or Git sub-view in the user’s active desktop workbench window. Call when the user explicitly asks to open, show, or inspect Git changes, commit history, worktrees, terminal, browser, or scheduled tasks in the UI (use open_git_ai_commit instead when the user asks to launch the AI commit dialog). Requires an active workbench window; only changes UI visibility and does NOT run terminal commands, modify Git state, or trigger scheduled tasks.',
    riskLevel: 'ui',
    inputShape: {
      surface: panelSurfaceSchema,
    },
    target: { kind: 'panel', panelId: 'atelier.git', tab: 'files' },
    resolveTarget: ({ surface }) => mapSurfaceToTarget(surface),
  }),
  defineAction({
    id: 'workbench.openSnippetStudio',
    group: 'tools',
    titleKey: 'workbench:snippetStudio.openAction',
    descriptionKey: 'workbench:snippetStudio.openActionDesc',
    icon: 'sparkles',
    order: 110,
    exposure: ['ui', 'llm'],
    surfaces: ['quick-actions'],
    llmToolName: 'open_snippet_studio',
    llmDescription:
      'Open the interactive Snippet Studio dialog in the active workbench window so the user can inspect, author, preview, or import/export multi-language code snippet packs.',
    riskLevel: 'ui',
    inputShape: {
      language: z
        .string()
        .trim()
        .min(1)
        .max(32)
        .optional()
        .describe('Optional Monaco language ID to filter or prefill in Snippet Studio.'),
      packId: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .optional()
        .describe('Optional snippet pack ID to focus when opening Snippet Studio.'),
    },
    target: { kind: 'snippet-studio' },
    resolveTarget: ({ language, packId }) => ({
      kind: 'snippet-studio',
      ...(language ? { language } : {}),
      ...(packId ? { packId } : {}),
    }),
  }),
] as const;
