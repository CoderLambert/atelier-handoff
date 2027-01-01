/**
 * @file 生成可供回归测试读取的能力可达性报告。
 * @implementation 供架构门禁与独立 CLI 复用同一份示例清单、工具、协作、动作和权限报告。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { fileURLToPath } from 'node:url';
import { auditPlugins } from './plugin-audit.mjs';
import { readExampleManifests } from './plugin-snapshot.mjs';
import { auditWorkbench } from './workbench-audit.mjs';

export function auditReachability(pluginRoot: string) {
  const manifests = readExampleManifests(pluginRoot);
  const { tools, failures } = auditPlugins(manifests);
  const workbench = auditWorkbench();
  const errors = [...failures, ...workbench.failures];
  for (const item of tools) {
    if (
      workbench.collaboration.some((c) => c.name === item.name) ||
      workbench.actions.some((a) => a.name === item.name) ||
      workbench.diagnostics.some((d) => d.name === item.name && d.status === 'registered')
    ) {
      errors.push({ owner: item.owner, name: item.name, reason: 'name-conflict' });
    }
  }
  return { plugins: manifests.map((m) => m.id), tools, ...workbench, failures: errors };
}
if (import.meta.main) {
  const report = auditReachability(
    fileURLToPath(new URL('../../../examples/plugins/', import.meta.url)),
  );
  console.log(JSON.stringify(report, null, 2));
  if (report.failures.length) process.exitCode = 1;
}
