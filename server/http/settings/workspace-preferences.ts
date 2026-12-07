/**
 * @file 提供工作区位置、布局、主题与 Git 多提交偏好的 HTTP 接口。
 * @implementation 按精确路径匹配，复用共享 schema 和既有偏好读写操作。
 * @updated 2026-11-26T22:26:22+08:00
 */
import { z } from 'zod';
import { uiThemeSchema, type UiTheme } from '#shared/desktop/ui-theme.js';
import type { WorktreeRootSettings } from '#shared/git/worktree-root.js';
import {
  gitMultiCommitPreferences,
  type GitMultiCommitPreferences,
} from '#shared/git/git-multi-commit.js';
import { workspaceLayoutSchema, type WorkspaceLayout } from '#shared/workspace/workspace-layout.js';
import { AppError } from '#shared/types.js';
import {
  workspaceLocationSchema,
  workspaceSessionId,
} from '#shared/workspace/workspace-location.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const uiThemePatch = z.strictObject({ theme: uiThemeSchema });

export interface WorkspacePreferenceOptions {
  workspaceLayout: {
    saveLocation(path: string): { path: string };
    read(): WorkspaceLayout;
    save(layout: WorkspaceLayout): WorkspaceLayout;
    readTheme(): UiTheme;
    saveTheme(theme: UiTheme): UiTheme;
  };
  isHiddenSideChat(id: string): boolean;
  gitMultiCommitPreferences: {
    read(): GitMultiCommitPreferences;
    save(preferences: GitMultiCommitPreferences): GitMultiCommitPreferences;
  };
  worktreeRoot?: {
    read(): WorktreeRootSettings;
    save(raw: unknown): Promise<WorktreeRootSettings>;
  };
}

export function createWorkspacePreferenceRoutes({
  workspaceLayout,
  isHiddenSideChat,
  gitMultiCommitPreferences: preferences,
  worktreeRoot,
}: WorkspacePreferenceOptions): RouteHandler {
  return async ({ req, res, url, method }) => {
    switch (url.pathname) {
      case '/api/settings/workspace-location': {
        if (method !== 'PATCH') return false;
        const { path } = workspaceLocationSchema.parse(await body(req));
        const sessionId = workspaceSessionId(path);
        if (sessionId && isHiddenSideChat(sessionId))
          throw new AppError('NOT_FOUND', '会话不存在。', 404);
        return json(res, workspaceLayout.saveLocation(path));
      }
      case '/api/settings/workspace-layout':
        if (method === 'GET') return json(res, workspaceLayout.read());
        if (method === 'PATCH')
          return json(res, workspaceLayout.save(workspaceLayoutSchema.parse(await body(req))));
        return false;
      case '/api/settings/git-multi-commit-preferences':
        if (method === 'GET') return json(res, preferences.read());
        if (method === 'PATCH')
          return json(res, preferences.save(gitMultiCommitPreferences.parse(await body(req))));
        return false;
      case '/api/settings/ui-theme': {
        if (method === 'GET') return json(res, { theme: workspaceLayout.readTheme() });
        if (method !== 'PATCH') return false;
        const { theme } = uiThemePatch.parse(await body(req));
        return json(res, { theme: workspaceLayout.saveTheme(theme) });
      }
      case '/api/settings/worktree-root': {
        if (!worktreeRoot) return false;
        if (method === 'GET') return json(res, worktreeRoot.read());
        if (method !== 'PATCH') return false;
        return json(res, await worktreeRoot.save(await body(req)));
      }
      default:
        return false;
    }
  };
}
