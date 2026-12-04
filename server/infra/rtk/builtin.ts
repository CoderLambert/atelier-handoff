/**
 * @file 验证内置 RTK 资源并为单次原生 SDK 运行装载内置插件。
 * @implementation 按目标平台校验二进制摘要、启动器内容和可执行性，通过跨平台安全文件原语读取并在隔离插件目录写入命令计划。
 * @updated 2026-12-04T20:15:00+08:00
 */
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { rtkLauncher, rtkRelease } from '#shared/rtk/builtin-rtk.js';
import type { RtkTrace } from '#shared/rtk/rtk-trace.js';
import { isExecutableFile, openReadOnly } from '#server/infra/platform/fs-safe.js';

let verified: { binary: string; identity: string } | undefined;

export function builtinRtkLauncher(binary: string): string {
  return join(dirname(binary), 'bin', process.platform === 'win32' ? 'rtk.cmd' : 'rtk');
}

export async function builtinRtkAvailable(binary?: string): Promise<boolean> {
  if (
    process.platform !== rtkRelease.platform ||
    process.arch !== rtkRelease.arch ||
    !binary ||
    !isAbsolute(binary)
  )
    return false;
  const launcher = builtinRtkLauncher(binary);
  try {
    const entries = await Promise.all(
      [binary, launcher].map(async (path) => {
        const stat = await lstat(path, { bigint: true });
        if (!stat.isFile() || !isExecutableFile(path)) throw new Error('RTK resource unavailable');
        return [stat.dev, stat.ino, stat.size, stat.ctimeNs].join(':');
      }),
    );
    const identity = entries.join('/');
    if (verified?.binary === binary && verified.identity === identity) return true;
    if ((await readFile(launcher, 'utf8')) !== rtkLauncher) return false;
    const file = await openReadOnly(binary, { noFollow: true, nonBlock: true });
    try {
      const hash = createHash('sha256');
      for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
      if (hash.digest('hex') !== rtkRelease.binarySha256) return false;
    } finally {
      await file.close();
    }
    verified = { binary, identity };
    return true;
  } catch {
    return false;
  }
}

export async function mountBuiltinRtkPlugin(scratch: string): Promise<string> {
  const root = await mkdtemp(join(scratch, 'builtin-rtk-'));
  const hooks = join(root, 'hooks');
  const manifest = join(root, '.claude-plugin');
  await Promise.all([mkdir(hooks), mkdir(manifest), mkdir(join(root, 'plans'), { mode: 0o700 })]);
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const moduleName = `register.${extension}`;
  await Promise.all([
    copyFile(new URL(`../../rtk-plugin/${moduleName}`, import.meta.url), join(hooks, moduleName)),
    writeFile(
      join(manifest, 'plugin.json'),
      JSON.stringify({
        name: 'atelier-builtin-rtk',
        version: '1.0.0',
        description: 'Bundled RTK Bash output compression',
      }),
    ),
    writeFile(join(hooks, 'hooks.json'), JSON.stringify({ modules: [`./${moduleName}`] })),
  ]);
  return root;
}

export function publishBuiltinRtkPlan(
  plugin: string,
  toolUseId: string,
  plan: RtkTrace,
): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(toolUseId)) return Promise.resolve(false);
  return writeFile(join(plugin, 'plans', toolUseId + '.json'), JSON.stringify(plan), {
    mode: 0o600,
    flag: 'wx',
  }).then(
    () => true,
    () => false,
  );
}

export function confirmedRtkTrace(
  plan: RtkTrace | undefined,
  input: unknown,
): RtkTrace | undefined {
  if (
    plan &&
    input &&
    typeof input === 'object' &&
    'command' in input &&
    input.command === plan.executedCommand
  )
    return plan;
  return undefined;
}
