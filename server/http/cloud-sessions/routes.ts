/**
 * @file 注册云端 Web 会话批量启动的运行时 HTTP 接口。
 * @implementation 接收前端提交的子分支任务列表，校验后通过桌面内置浏览器 IPC 错峰启动 Gemini Web 等云端会话并返回逐项结果。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  cloudSessionLaunchRequestSchema,
  cloudTurnActionRequestSchema,
  cloudTurnFollowUpRequestSchema,
  cloudTurnStartRequestSchema,
  cloudTurnStatusRequestSchema,
} from '#shared/desktop/cloud-sessions.js';
import {
  cloudSessionProviders,
  createDesktopBrowserSessionDriver,
  createGeminiTurns,
  geminiWebProvider,
  launchCloudSessionBatch,
  type CloudSessionBrowserDriver,
} from '#server/modules/cloud-sessions/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface CloudSessionRouteDeps {
  readonly requireProject?: (projectId: string) => void;
  readonly createDriver?: (
    projectId: string,
    runId: string,
    origins?: { writeOrigins?: readonly string[]; navigationOrigins?: readonly string[] },
  ) => CloudSessionBrowserDriver;
}

export function createCloudSessionRoutes(deps: CloudSessionRouteDeps = {}): RouteHandler {
  const createDriver =
    deps.createDriver ??
    ((projectId, runId, origins) =>
      createDesktopBrowserSessionDriver({
        projectId,
        runId,
        writeOrigins: origins?.writeOrigins,
        navigationOrigins: origins?.navigationOrigins,
      }));

  const turns = createGeminiTurns({
    createDriver(projectId, runId) {
      const driver = createDriver(projectId, runId, geminiWebProvider);
      return {
        invoke(call, signal) {
          deps.requireProject?.(projectId);
          return driver.invoke(call, signal);
        },
      };
    },
  });

  return ({ req, res, method, parts }) => {
    if (
      method === 'POST' &&
      parts.length === 4 &&
      parts[0] === 'api' &&
      parts[1] === 'cloud-sessions' &&
      parts[2] === 'turns'
    ) {
      const operation = parts[3];
      if (
        operation !== 'start' &&
        operation !== 'status' &&
        operation !== 'follow-up' &&
        operation !== 'stop' &&
        operation !== 'recheck'
      )
        return false;
      return withClientDisconnect(res, async (signal) => {
        const payload = await body(req, 128 * 1024);
        signal.throwIfAborted();
        if (operation === 'start') {
          const parsed = cloudTurnStartRequestSchema.parse(payload);
          deps.requireProject?.(parsed.projectId);
          return json(res, { turn: turns.start(parsed) });
        }
        if (operation === 'status') {
          const parsed = cloudTurnStatusRequestSchema.parse(payload);
          deps.requireProject?.(parsed.projectId);
          return json(res, { turns: turns.status(parsed.projectId) });
        }
        if (operation === 'follow-up') {
          const parsed = cloudTurnFollowUpRequestSchema.parse(payload);
          deps.requireProject?.(parsed.projectId);
          return json(res, { turn: turns.followUp(parsed) });
        }
        const parsed = cloudTurnActionRequestSchema.parse(payload);
        deps.requireProject?.(parsed.projectId);
        const turn = operation === 'stop' ? turns.stop(parsed) : turns.recheck(parsed);
        return json(res, { turn });
      });
    }

    if (
      method !== 'POST' ||
      parts.length !== 3 ||
      parts[0] !== 'api' ||
      parts[1] !== 'cloud-sessions' ||
      parts[2] !== 'launch'
    ) {
      return false;
    }

    return withClientDisconnect(res, async (signal) => {
      const parsed = cloudSessionLaunchRequestSchema.parse(await body(req, 512 * 1024));
      const providerId = parsed.providerId ?? 'gemini-web';
      const provider = cloudSessionProviders.get(providerId);
      if (!provider) {
        throw new AppError(
          'CLOUD_SESSION_PROVIDER_NOT_FOUND',
          `不支持的云端会话提供方：${providerId}`,
          400,
        );
      }
      signal.throwIfAborted();
      const driver = createDriver(parsed.projectId, randomUUID(), {
        writeOrigins: provider.writeOrigins,
        navigationOrigins: provider.navigationOrigins,
      });
      const results = await launchCloudSessionBatch(
        parsed.tasks.map((task) => ({
          branchName: task.branchName,
          promptText: task.promptText,
          entryUrl: task.entryUrl,
          provider,
          sessionKind: parsed.sessionKind ?? 'task',
          mode: parsed.mode ?? 'prefill',
          activate: true,
          signal,
        })),
        driver,
        {
          staggerMs: parsed.staggerMs ?? 2_000,
          signal,
        },
      );
      signal.throwIfAborted();
      return json(res, { results });
    });
  };
}
