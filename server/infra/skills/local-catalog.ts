/**
 * @file 发现本机用户目录与项目工作区中的 Claude Skills 与旧版 Commands。
 * @implementation 扫描本机和项目 .claude/skills 与 .claude/commands（支持 worktree 回退主仓、同名 Skill 优先），校验路径边界并有界读取。
 * @updated 2026-12-27T19:00:00-08:00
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
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  singleFile = false,
): LocalSkill {
  const metadata = inspectMarkdown(document, undefined, true);
  // Official Claude Code spec: .claude/commands/*.md ignores frontmatter `name` and `paths`.
  const name = !singleFile && metadata.name && skillName.test(metadata.name) ? metadata.name : slug;
  const valid =
    Boolean(metadata.text) &&
    metadata.compatibility !== extensionDiagnosticMessages.invalidFrontmatter &&
    metadata.compatibility !== extensionDiagnosticMessages.unclosedFrontmatter;
  return {
    id: source === 'builtin' ? stableId(['builtin', slug]) : stableId([source, root, slug, path]),
    version: createHash('sha256').update(document).digest().readUIntBE(0, 6) + 1,
    source,
    slug,
    name,
    directory,
    document,
    description: metadata.description,
    text: metadata.text,
    ...(metadata.whenToUse ? { whenToUse: metadata.whenToUse } : {}),
    ...(metadata.argumentHint ? { argumentHint: metadata.argumentHint } : {}),
    ...(!singleFile && metadata.paths ? { paths: metadata.paths } : {}),
    ...(singleFile ? { singleFile: true } : {}),
    auto: valid && metadata.modelInvocable,
    manual: valid && metadata.userInvocable,
  };
}

function readDirectoryEntries(path: string, allowMissing = true): string[] {
  try {
    return readdirSync(path).sort();
  } catch (error) {
    if (
      allowMissing ||
      (error instanceof Error &&
        'code' in error &&
        ['ENOENT', 'ENOTDIR'].includes(String(error.code)))
    )
      return [];
    throw error;
  }
}

function discoverHostCommands(root: string, seenSlugs: ReadonlySet<string>): LocalSkill[] {
  const commandsDir = join(root, '.claude', 'commands');
  return readDirectoryEntries(commandsDir, true).flatMap((entry): LocalSkill[] => {
    if (!entry.endsWith('.md')) return [];
    const slug = entry.slice(0, -3);
    if (!skillName.test(slug) || seenSlugs.has(slug)) return [];
    const path = join(commandsDir, entry);
    try {
      const resolved = realpathSync(path);
      const document = skillDocument(resolved);
      if (!document) return [];
      return [
        localSkill('host', root, slug, realpathSync(dirname(path)), resolved, document, true),
      ];
    } catch {
      return [];
    }
  });
}

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function resolveBuiltinSkillsRoot(): string {
  return join(DEFAULT_REPO_ROOT, 'server/assets/builtin-skills');
}

export function discoverBuiltinSkills(builtinRoot = resolveBuiltinSkillsRoot()): LocalSkill[] {
  let rootReal: string;
  try {
    rootReal = realpathSync(builtinRoot);
  } catch {
    return [];
  }
  const names = readDirectoryEntries(rootReal, true).filter((name) => skillName.test(name));
  const skills: LocalSkill[] = [];
  for (const slug of names) {
    const path = join(rootReal, slug, 'SKILL.md');
    try {
      const dirReal = realpathSync(dirname(path));
      const fileReal = realpathSync(path);
      if (!isInsideRoot(rootReal, dirReal) || !isInsideRoot(rootReal, fileReal)) continue;
      const document = skillDocument(fileReal);
      if (!document) continue;
      skills.push(localSkill('builtin', rootReal, slug, dirReal, fileReal, document));
    } catch {
      // Skip unreadable or malformed builtin skill directories.
    }
  }
  return skills;
}

export function discoverHostSkills(root = homedir()) {
  const catalog = join(root, '.claude', 'skills');
  const names = readDirectoryEntries(catalog, false).filter((name) => skillName.test(name));
  const skills = names.flatMap((slug): LocalSkill[] => {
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
  const seenSlugs = new Set(skills.map(({ slug }) => slug));
  return [...skills, ...discoverHostCommands(root, seenSlugs)];
}

function resolveWorkspaceCatalog(
  projectPath: string,
  subpath: readonly [string, string],
  fallbackProjectPath?: string,
): { rootReal: string; catalogReal: string } | undefined {
  for (const candidate of fallbackProjectPath && fallbackProjectPath !== projectPath
    ? [projectPath, fallbackProjectPath]
    : [projectPath]) {
    try {
      const rootReal = realpathSync(candidate);
      const catalogReal = realpathSync(join(candidate, ...subpath));
      if (isInsideRoot(rootReal, catalogReal)) return { rootReal, catalogReal };
    } catch {
      // Missing or unreadable directory; fall through to fallback checkout if any.
    }
  }
  return undefined;
}

export function discoverWorkspaceSkills(
  projectPath: string,
  fallbackProjectPath?: string,
): LocalSkill[] {
  const skills: LocalSkill[] = [];
  const skillsLocation = resolveWorkspaceCatalog(
    projectPath,
    ['.claude', 'skills'],
    fallbackProjectPath,
  );
  if (skillsLocation) {
    const { rootReal, catalogReal } = skillsLocation;
    const names = readDirectoryEntries(catalogReal, true).filter((name) => skillName.test(name));
    for (const slug of names) {
      const path = join(catalogReal, slug, 'SKILL.md');
      try {
        const dirReal = realpathSync(dirname(path));
        const fileReal = realpathSync(path);
        if (!isInsideRoot(rootReal, dirReal) || !isInsideRoot(rootReal, fileReal)) continue;
        const document = skillDocument(fileReal);
        if (!document) continue;
        skills.push(localSkill('workspace', rootReal, slug, dirReal, fileReal, document));
      } catch {
        // Skip unreadable or broken skill targets.
      }
    }
  }
  const seenSlugs = new Set(skills.map(({ slug }) => slug));
  const commandsLocation = resolveWorkspaceCatalog(
    projectPath,
    ['.claude', 'commands'],
    fallbackProjectPath,
  );
  if (commandsLocation) {
    const { rootReal, catalogReal } = commandsLocation;
    for (const entry of readDirectoryEntries(catalogReal, true)) {
      if (!entry.endsWith('.md')) continue;
      const slug = entry.slice(0, -3);
      if (!skillName.test(slug) || seenSlugs.has(slug)) continue;
      const path = join(catalogReal, entry);
      try {
        const fileReal = realpathSync(path);
        if (!isInsideRoot(rootReal, fileReal)) continue;
        const document = skillDocument(fileReal);
        if (!document) continue;
        skills.push(localSkill('workspace', rootReal, slug, catalogReal, fileReal, document, true));
      } catch {
        // Skip unreadable or broken command targets.
      }
    }
  }
  return skills;
}
