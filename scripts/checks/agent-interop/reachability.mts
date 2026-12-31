/**
 * @file 生成可供回归测试读取的能力可达性报告。
 * @implementation 对真实示例清单、工作台动作、LSP 注册器与 SDK 矩阵逐项核对，保留未验证项，发现差异返回非零退出码。
 * @updated 2027-01-01T02:00:46+08:00
 */
import { fileURLToPath } from 'node:url';
import { auditPlugins } from './plugin-audit.mjs';
import { readExampleManifests } from './plugin-snapshot.mjs';
import { auditWorkbench } from './workbench-audit.mjs';

const manifests = readExampleManifests(
  fileURLToPath(new URL('../../../examples/plugins/', import.meta.url)),
);
const { tools, failures } = auditPlugins(manifests);
const workbench = auditWorkbench();
const errors = [...failures, ...workbench.failures];
for (const item of tools) {
  if (
    workbench.actions.some((a) => a.name === item.name) ||
    workbench.diagnostics.some((d) => d.name === item.name && d.status === 'registered')
  ) {
    errors.push({ owner: item.owner, name: item.name, reason: 'name-conflict' });
  }
}
const report = { plugins: manifests.map((m) => m.id), tools, ...workbench, failures: errors };
console.log(JSON.stringify(report, null, 2));
if (errors.length) process.exitCode = 1;
