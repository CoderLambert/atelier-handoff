/**
 * @file 按来源核对插件工具声明与各授权场景下的注册结果。
 * @implementation 按所有者、类别和本地名称核对单包与跨包注册，授权过滤与缺少注册分别报告。
 * @updated 2027-01-01T02:22:00+08:00
 */
import type { ExternalPluginManifestFile } from '#shared/plugins/index.js';
import { observePluginTools, registrationModes } from './plugin-snapshot.mjs';

function declarations({ id: owner, contributes }: ExternalPluginManifestFile) {
  return [
    ...(contributes.storageTools ?? []).map((t) => ({
      owner,
      kind: 'storage' as const,
      name: t.name,
      canRead: t.operations.some((op) => op === 'get' || op === 'list'),
    })),
    ...(contributes.workerTools ?? []).map((t) => ({
      owner,
      kind: 'worker' as const,
      name: t.name,
      canRead: t.access === 'read',
    })),
  ];
}

export function auditPlugins(
  manifests: readonly ExternalPluginManifestFile[],
  observe = observePluginTools,
) {
  const failures: {
    owner: string;
    kind: string;
    name: string;
    reason: string;
    mode: string;
    scope: string;
  }[] = [];
  const all = manifests.flatMap(declarations);
  function compare(items: readonly ExternalPluginManifestFile[], scope: string) {
    const declared = items.flatMap(declarations);
    const snapshots = new Map(registrationModes.map((mode) => [mode, observe(items, mode)]));
    for (const [mode, observed] of snapshots) {
      for (const t of observed) {
        if (!declared.some((d) => d.owner === t.owner && d.name === t.name && d.kind === t.kind))
          failures.push({
            owner: scope,
            scope,
            kind: t.kind,
            name: t.name,
            reason: 'undeclared-handler',
            mode,
          });
      }
      for (const { owner, kind, name, canRead } of declared) {
        const found = observed.filter(
          (t) => t.owner === owner && t.kind === kind && t.name === name,
        );
        const allowed = mode === 'edit' || (mode === 'readonly' && canRead);
        let reason;
        if (found.length > 1) reason = 'duplicate-handler';
        else if (found.length && !found[0]?.hasHandler) reason = 'invalid-handler';
        else if (allowed && !found.length) reason = 'missing-handler';
        else if (!allowed && found.length) reason = 'unexpected-exposure';
        if (reason) failures.push({ owner, kind, name, reason, mode, scope });
      }
    }
    if (items.length > 1) return [];
    return declared.map(({ owner, kind, name, canRead }) => {
      const registered = (mode: (typeof registrationModes)[number]) =>
        snapshots
          .get(mode)
          ?.some((t) => t.owner === owner && t.kind === kind && t.name === name && t.hasHandler) ??
        false;
      const conflict = all.filter((t) => t.owner === owner && t.name === name).length > 1;
      if (conflict)
        failures.push({ owner, kind, name, reason: 'name-conflict', mode: 'declaration', scope });
      return {
        owner,
        kind,
        name,
        declared: true,
        edit: registered('edit'),
        readonly: registered('readonly'),
        disabled: registered('disabled'),
        revoked: registered('revoked'),
        missingBackendPermission: registered('missingBackendPermission'),
        uninstalled: registered('uninstalled'),
        otherProject: registered('otherProject'),
        readonlyPolicy: canRead ? 'visible' : 'permission-filtered',
        invocation: 'unverified',
        status: conflict ? 'conflict' : registered('edit') ? 'registered' : 'missing-handler',
      };
    });
  }
  const tools = manifests.flatMap((m) => compare([m], m.id));
  if (manifests.length > 1) compare(manifests, 'combined');
  return { tools, failures };
}
