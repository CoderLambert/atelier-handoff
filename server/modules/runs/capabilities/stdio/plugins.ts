/**
 * @file 限定 Codex 可消费的已授权声明式插件工具。
 * @implementation 仅接受本轮目录生成的只读描述，按项目、实际执行端、安装包摘要和实时权限复查。
 * @updated 2027-01-01T03:18:22+08:00
 */
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import type { RunMcpToolHost } from '#server/modules/runs/mcp-tools/types.js';

export function isPluginRead(tool: ToolDescriptor) {
  const kind = tool.source.sourceKind;
  return (
    (kind === 'plugin-storage' || kind === 'plugin-worker') &&
    tool.access === 'read' &&
    tool.scope === 'workspace' &&
    /^[a-f0-9]{64}$/u.test(tool.revision)
  );
}

export function authorizedPluginRead(host: RunMcpToolHost, tool: ToolDescriptor) {
  const { projectId, pluginLifecycle } = host;
  const { ownerId, sourceKind, localName } = tool.source;
  if (
    !isPluginRead(tool) ||
    !projectId ||
    host.run.projectId !== projectId ||
    !pluginLifecycle?.isEnabled(ownerId, projectId)
  )
    return false;
  const live = pluginLifecycle.getInstalledRecord(ownerId);
  if (
    !live ||
    live.packageDigest !== tool.revision ||
    !live.grantedPermissions.includes('mcp-tools')
  )
    return false;
  const { contributes } = live.manifest;
  if (sourceKind === 'plugin-worker')
    return Boolean(
      host.pluginWorkerHost &&
      live.manifest.serverEntry &&
      live.grantedPermissions.includes('backend-worker') &&
      contributes.workerTools?.some((t) => t.name === localName && t.access === 'read'),
    );
  return Boolean(
    host.pluginStorage &&
    live.grantedPermissions.includes('storage') &&
    contributes.storageTools?.some(
      (t) => t.name === localName && t.operations.some((op) => op === 'list' || op === 'get'),
    ),
  );
}
