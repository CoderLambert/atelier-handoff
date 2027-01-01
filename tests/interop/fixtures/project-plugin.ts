/**
 * @file 构造隔离的声明式插件验收样本。
 * @implementation 使用本地安装流程校验清单摘要，暴露同一 Worker 的读与审批动作，返回真实进程调用序号。
 * @updated 2027-01-01T03:22:00+08:00
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

export async function installProjectPlugin(
  root: string,
  request: (path: string, body: object) => Promise<unknown>,
) {
  const dir = join(root, 'sample-plugin');
  await mkdir(dir);
  const id = 'sample.interop-reader';
  const permissions = ['backend-worker', 'mcp-tools'];
  await writeFile(join(dir, 'ui.mjs'), 'export function mount() {}\n');
  await writeFile(
    join(dir, 'worker.mjs'),
    [
      'let count=0;',
      'process.on("message", ({id,method,params})=>{',
      '  process.send({id,ok:true,result:{status:"worker-proof-"+(++count),method,query:params.query}});',
      '});',
    ].join('\n'),
  );
  await writeFile(
    join(dir, 'atelier-plugin.json'),
    JSON.stringify({
      id,
      name: 'Project Reader',
      description: 'Test project capability.',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      icon: 'terminal-square',
      defaultEnabled: true,
      permissions,
      uiEntry: 'ui.mjs',
      serverEntry: 'worker.mjs',
      contributes: {
        workerTools: [
          {
            name: 'sample_read_status',
            description: 'Read project status.',
            method: 'readStatus',
            access: 'read',
            parameters: { query: { type: 'string', required: true } },
          },
          {
            name: 'sample_reset_status',
            description: 'Reset project status.',
            method: 'resetStatus',
            access: 'approval',
            parameters: {},
          },
        ],
      },
    }),
  );
  const source = 'local:' + dir;
  const { packageDigest } = z
    .object({ packageDigest: z.string() })
    .parse(await request('plugins/external/preview', { source }));
  await request('plugins/external/install', {
    source,
    expectedDigest: packageDigest,
    grantedPermissions: permissions,
    confirmPermissions: true,
  });
  return id;
}
