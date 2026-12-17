/**
 * @file 装配内置工作台插件的服务端生命周期钩子与跨进程资源回收策略。
 * @implementation 将终端直收与确认守卫、桌面浏览器策略同步与主进程视图销毁、Git 繁忙停用守卫集中注册到 PluginLifecycleService，保持 server/app.ts 精简。
 * @updated 2026-12-17T22:30:00+08:00
 */
import { desktopBrowserProjectIdSchema } from '#shared/desktop/browser.js';
import type { PluginPreferences } from '#shared/plugins/index.js';
import { disposeDesktopBrowser, syncDesktopBrowserPolicy } from '../infra/desktop/browser.js';
import type { CommitAnalysisSessions } from '../modules/git/commit-analysis-sessions.js';
import type { DevelopmentWorktrees } from '../modules/git/development-worktrees.js';
import type { PluginLifecycleService } from '../modules/plugins/index.js';
import type { TerminalManager } from '../modules/terminal/manager.js';

const MAX_DESKTOP_BROWSER_PROJECT_ENTRIES = 512;

export function buildDesktopBrowserPluginPolicy(preferences: PluginPreferences): {
  globalEnabled: boolean;
  byProject: Record<string, boolean>;
} {
  const byProject: Record<string, boolean> = {};
  let count = 0;
  for (const [pid, overrides] of Object.entries(preferences.byProject)) {
    if (count >= MAX_DESKTOP_BROWSER_PROJECT_ENTRIES) break;
    const value = overrides?.['atelier.browser'];
    if (typeof value === 'boolean' && desktopBrowserProjectIdSchema.safeParse(pid).success) {
      byProject[pid] = value;
      count += 1;
    }
  }
  return {
    globalEnabled: preferences.global['atelier.browser'] !== false,
    byProject,
  };
}

export function registerBuiltinPluginLifecycleHooks(deps: {
  pluginLifecycle: PluginLifecycleService;
  terminals: TerminalManager;
  commitAnalyses?: Pick<CommitAnalysisSessions, 'activeSummary'>;
  worktrees?: Pick<DevelopmentWorktrees, 'activeWriteSummary'>;
  schedules?: { list(): readonly { status: string; projectId?: string }[] };
  disposeBrowser?: typeof disposeDesktopBrowser;
  syncBrowserPolicy?: typeof syncDesktopBrowserPolicy;
}): { syncDesktopPluginPolicies: () => void } {
  const {
    pluginLifecycle,
    terminals,
    commitAnalyses,
    worktrees,
    schedules,
    disposeBrowser = disposeDesktopBrowser,
    syncBrowserPolicy = syncDesktopBrowserPolicy,
  } = deps;

  const syncDesktopPluginPolicies = () => {
    syncBrowserPolicy(buildDesktopBrowserPluginPolicy(pluginLifecycle.readPreferences()));
  };

  pluginLifecycle.registerHooks('atelier.browser', {
    onPreferenceChanged: ({ nextPreferences }) => {
      syncBrowserPolicy(buildDesktopBrowserPluginPolicy(nextPreferences));
    },
    onDisabled: ({ projectId, nextPreferences }) => {
      if (projectId) {
        if (desktopBrowserProjectIdSchema.safeParse(projectId).success) {
          disposeBrowser({ projectId });
        }
        return;
      }
      const excludeProjectIds = Object.entries(nextPreferences.byProject)
        .filter(
          ([pid, overrides]) =>
            overrides?.['atelier.browser'] === true &&
            desktopBrowserProjectIdSchema.safeParse(pid).success,
        )
        .slice(0, MAX_DESKTOP_BROWSER_PROJECT_ENTRIES)
        .map(([pid]) => pid);
      disposeBrowser({ excludeProjectIds });
    },
  });

  pluginLifecycle.registerHooks('atelier.terminal', {
    checkDisable: ({ projectId, confirm, shouldAffectProject }) => {
      const { activeCount } = terminals.activeSummary({ projectId, shouldAffectProject });
      if (activeCount > 0 && !confirm) {
        return {
          allowed: false,
          code: 'CONFIRMATION_REQUIRED',
          message: `当前有 ${activeCount} 个运行中的终端会话，停用将终止这些进程并释放目录锁。`,
          activeCount,
        };
      }
      return { allowed: true };
    },
    onDisabled: async ({ projectId, shouldAffectProject }) => {
      await terminals.closeByScope({ projectId, shouldAffectProject });
    },
  });

  if (commitAnalyses || worktrees) {
    pluginLifecycle.registerHooks('atelier.git', {
      checkDisable: ({ projectId, shouldAffectProject }) => {
        const scope = { projectId, shouldAffectProject };
        const activeCount =
          (commitAnalyses?.activeSummary(scope).activeCount ?? 0) +
          (worktrees?.activeWriteSummary(scope).activeCount ?? 0);
        if (activeCount > 0) {
          return {
            allowed: false,
            code: 'PLUGIN_BUSY',
            message: 'Git 正在执行提交或分析操作，请等待当前操作完成后再停用。',
            activeCount,
          };
        }
        return { allowed: true };
      },
    });
  }

  if (schedules) {
    pluginLifecycle.registerHooks('atelier.schedules', {
      checkDisable: ({ projectId, confirm, shouldAffectProject }) => {
        const activeCount = schedules.list().filter((task) => {
          if (task.status !== 'active') return false;
          if (projectId) return task.projectId === projectId;
          if (shouldAffectProject) return !task.projectId || shouldAffectProject(task.projectId);
          return true;
        }).length;
        if (activeCount > 0 && !confirm) {
          return {
            allowed: false,
            code: 'CONFIRMATION_REQUIRED',
            message: `当前有 ${activeCount} 个活跃定时任务，停用界面后这些任务仍会在后台继续按计划执行。`,
            activeCount,
          };
        }
        return { allowed: true };
      },
    });
  }

  return { syncDesktopPluginPolicies };
}
