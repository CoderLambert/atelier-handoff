/**
 * @file 发现本机用户目录中的 Claude Skills。
 * @implementation 仅扫描本机 Claude Skill 目录，有界读取并生成稳定标识和内容版本。
 * @updated 2026-11-27T02:25:28+08:00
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
import { dirname, join } from 'node:path';
import { inspectMarkdown } from './extensions.js';
import type { SkillInheritanceItem } from '../../../shared/skill-inheritance.js';

export type LocalSkill = Pick<
  SkillInheritanceItem,
  'id' | 'name' | 'description' | 'version' | 'manual' | 'auto'
> & {
  source: 'host';
  directory: string;
  slug: string;
  document: string;
  text: string;
};

const limit = 256 * 1024;
const skillName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u;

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

function localSkill(
  root: string,
  slug: string,
  directory: string,
  path: string,
  document: string,
): LocalSkill {
  const metadata = inspectMarkdown(document, undefined, true);
  const name = metadata.name && skillName.test(metadata.name) ? metadata.name : slug;
  const supported = metadata.supported && !metadata.text.includes('!`');
  return {
    id: stableId(['host', root, slug, path]),
    version: createHash('sha256').update(document).digest().readUIntBE(0, 6) + 1,
    source: 'host',
    slug,
    name,
    directory,
    document,
    description: metadata.description,
    text: metadata.text,
    auto: metadata.modelInvocable && Boolean(metadata.text),
    manual: metadata.userInvocable && supported,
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
      return [localSkill(root, slug, realpathSync(dirname(path)), resolved, document)];
    } catch {
      // A single unreadable, deleted, or malformed target is not available to the SDK.
      return [];
    }
  });
}
