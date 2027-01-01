/**
 * @file 运行 IA19 安装态编辑器到 Codex 的端到端验收。
 * @implementation 仅在隔离回环环境启动临时项目、真实 CLI 和本地 Responses 剧本，两次启动共享临时数据根。
 * @updated 2027-01-01T10:00:51+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm, cp } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { localResponses } from '../../linux/interop/fixtures.mjs';
import { readDelivery } from '#e2e/interop/diagnostics.js';
import { withDesktop } from './harness.mjs';
import { handoff, recheck } from './scenarios/editor.mjs';

const [, , executable, workspace, artifacts, plugin = 'examples/plugins/code-explorer-ide'] =
  process.argv;
assert.ok(
  executable && workspace && artifacts,
  'editor.e2e.mts <installed executable> <TS fixture directory> <evidence directory> [built IDE plugin]',
);
assert.deepEqual(
  Object.keys(networkInterfaces()),
  ['lo'],
  'run with unshare -Urn and ip link set lo up',
);
await mkdir(artifacts, { recursive: true });
const root = await mkdtemp(join(tmpdir(), 'atelier-editor-'));
try {
  const path = join(root, 'TypeScript project');
  const codex = join(root, 'home', '.codex');
  await mkdir(codex, { recursive: true });
  await cp(workspace, path, { recursive: true, verbatimSymlinks: true });
  let count = 0;
  const responses = await localResponses((request) => {
    count++;
    if (count === 1 || count === 3)
      return { name: 'lsp_diagnostics', args: { path: 'file.ts', waitMs: 10000 } };
    assert.ok(count === 2 || count === 4);
    readDelivery(request, 'call_' + (count - 1));
    return { text: count === 2 ? 'Initial result received' : 'Recheck result received' };
  });
  try {
    await writeFile(join(codex, 'config.toml'), responses.config);
    const options = { path, artifacts, requests: responses.requests };
    const ids = await withDesktop(resolve(executable), root, artifacts, (page) =>
      handoff(page, options, resolve(plugin)),
    );
    await withDesktop(resolve(executable), root, artifacts, (page) => recheck(page, options, ids));
    assert.equal(responses.requests.length, 4);
    console.log({ requests: responses.requests.map((request) => Buffer.byteLength(request)) });
  } finally {
    responses.close();
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
