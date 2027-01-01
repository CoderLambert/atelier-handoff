/**
 * @file 解析本机桌面更新默认参数。
 * @implementation 从 Git 忽略的私有配置读取安装目标和显式源码清单，保留命令行优先级。
 * @updated 2027-01-01T18:15:00+08:00
 */
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { readJson, statIfPresent } from './files.mjs';

const absolutePath = z.string().refine(isAbsolute, 'Expected an absolute path');
const schema = z.strictObject({
  data: absolutePath,
  profile: absolutePath,
  buildNode: absolutePath.optional(),
  buildShunt: absolutePath.optional(),
  include: z.array(z.string().min(1)).max(256).optional(),
});

export async function loadLocalUpdateConfig(root: string) {
  const path = join(root, '.local/desktop-update.json');
  const info = await statIfPresent(path);
  if (!info) return;
  if (!info.isFile() || info.uid !== process.getuid?.() || info.mode & 0o077)
    throw new Error(`Expected a private file owned by this user: ${path}`);
  try {
    return schema.parse(await readJson(path));
  } catch (error) {
    throw new Error(`Invalid local update configuration: ${path}`, { cause: error });
  }
}

export function localUpdateOptions(
  config: z.infer<typeof schema> | undefined,
  args: { data?: string; profile?: string; ref?: string; include?: string[] },
  dataFromEnvironment?: string,
) {
  return {
    data: args.data ?? config?.data ?? dataFromEnvironment,
    profile: args.profile ?? config?.profile,
    include: args.include ?? (args.ref === undefined ? config?.include : undefined) ?? [],
    buildNode: config?.buildNode,
    buildShunt: config?.buildShunt,
  };
}
