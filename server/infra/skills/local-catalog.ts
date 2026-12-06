/**
 * @file 发现本机用户目录与项目工作区中的 Claude Skills。
 * @implementation 扫描本机和项目 .claude/skills 目录，校验路径边界并有界读取，生成稳定标识、内容版本与命令注入标记。
 * @updated 2026-12-06T09:50:00-06:00
 */
import { createHash } from 'node:crypto';
import {
  constants,
  closeSync,
  fstatSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { extensionDiagnosticMessages } from '#shared/extensions/extensions.js';
import { inspectMarkdown } from './extensions.js';

import type { LocalSkill } from './types.js';
export type { LocalSkill };

const limit = 256 * 1024;
const skillName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u;
const skillShellInjection = /(?:^|[\s([{"'=:;,>])!`[^`\n]+`/m;

export function hasSkillShellInjection(text: string): boolean {
  return skillShellInjection.test(text);
}

function skillDocument(path: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > limit) return;
    const buffer = Buffer.allocUnsafe(info.size + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const count = readSync(fd, buffer, bytes, buffer.length - bytes, null);
      if (!count) break;
      bytes += count;
    }
    if (bytes > limit || bytes !== info.size) return;
    const content = buffer.subarray(0, bytes);
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function stableId(parts: readonly string[]) {
  const digest = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function isInsideRoot(rootReal: string, targetReal: string): boolean {
  const rel = relative(rootReal, targetReal);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function localSkill(
  source: LocalSkill['source'],
  root: string,
  slug: string,
  directory: string,
  path: string,
  document: string,
): LocalSkill {
  const metadata = inspectMarkdown(document, undefined, true);
  const name = metadata.name && skillName.test(metadata.name) ? metadata.name : slug;
  const valid =
    Boolean(metadata.text) &&
    metadata.compatibility !== extensionDiagnosticMessages.invalidFrontmatter &&
    metadata.compatibility !== extensionDiagnosticMessages.unclosedFrontmatter;
  return {
    id: stableId([source, root, slug, path]),
    version: createHash('sha256').update(document).digest().readUIntBE(0, 6) + 1,
    source,
    slug,
    name,
    directory,
    document,
    description: metadata.description,
    text: metadata.text,
    auto: valid && metadata.modelInvocable,
    manual: valid && metadata.userInvocable,
  };
}

export function discoverHostSkills(root = homedir()) {
  const catalog = join(root, '.claude', 'skills');
  let names: string[];
  try {
    names = readdirSync(catalog)
      .filter((name) => skillName.test(name))
      .sort();
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      ['ENOENT', 'ENOTDIR'].includes(String(error.code))
    )
      return [];
    throw error;
  }
  return names.flatMap((slug): LocalSkill[] => {
    const path = join(catalog, slug, 'SKILL.md');
    try {
      const resolved = realpathSync(path);
      const document = skillDocument(resolved);
      if (!document) return [];
      return [localSkill('host', root, slug, realpathSync(dirname(path)), resolved, document)];
    } catch {
      // A single unreadable, deleted, or malformed target is not available to the SDK.
      return [];
    }
  });
}

export function discoverWorkspaceSkills(projectPath: string): LocalSkill[] {
  let rootReal: string;
  let catalogReal: string;
  try {
    rootReal = realpathSync(projectPath);
    catalogReal = realpathSync(join(projectPath, '.claude', 'skills'));
  } catch {
    return [];
  }
  if (!isInsideRoot(rootReal, catalogReal)) return [];
  let names: string[];
  try {
    names = readdirSync(catalogReal)
      .filter((name) => skillName.test(name))
      .sort();
  } catch {
    return [];
  }
  return names.flatMap((slug): LocalSkill[] => {
    const path = join(catalogReal, slug, 'SKILL.md');
    try {
      const dirReal = realpathSync(dirname(path));
      const fileReal = realpathSync(path);
      if (!isInsideRoot(rootReal, dirReal) || !isInsideRoot(rootReal, fileReal)) return [];
      const document = skillDocument(fileReal);
      if (!document) return [];
      return [localSkill('workspace', rootReal, slug, dirReal, fileReal, document)];
    } catch {
      return [];
    }
  });
}
