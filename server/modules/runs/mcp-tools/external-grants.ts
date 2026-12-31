/**
 * @file 校验运行中的外部 MCP 授权快照。
 * @implementation 发现与执行共用版本、连接、项目、共享和工具访问级别判断，删除仅使对应服务失效。
 * @updated 2026-12-31T18:55:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { isSharedMcp, type EnabledMcp } from '#server/infra/skills/extensions.js';
import type { RunMcpToolHost } from './types.js';
export function currentGrants(host: RunMcpToolHost, server: EnabledMcp) {
  try {
    const current = host.getExtension(server.id);
    if (
      current.kind !== 'mcp' ||
      current.id !== server.id ||
      !current.enabled ||
      current.status !== 'connected' ||
      current.version !== server.version ||
      current.projectId !== server.projectId ||
      (current.projectId !== host.projectId && !isSharedMcp(current))
    )
      return;
    const existing = new Set(current.tools.map((t) => t.name));
    return new Map(
      current.allowedTools.filter((t) => existing.has(t.name)).map((t) => [t.name, t.access]),
    );
  } catch (error) {
    if (error instanceof AppError && error.code === 'NOT_FOUND') return;
    throw error;
  }
}
