/**
 * @file 准备运行所需的 Skill 及 SDK 临时插件。
 * @implementation 筛选已安装 Skill，并分别为安装项和本机目录项创建临时插件；通过跨平台 linkOrCopy 挂载文件并在失败时清理目录。
 * @updated 2026-12-27T19:00:00-08:00
 */
import { mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { parseDocument } from 'yaml';
import type { Extension, UsedExtension } from '#shared/types.js';
import { linkOrCopy } from '#server/infra/platform/link.js';
import { inspectMarkdown, isGlobalSkill } from './extensions.js';
import { writeSkillPackage } from './package-runtime.js';

const pluginName = 'atelier-skills';
import type { RunSkill } from './types.js';
import { catchMissingFile } from '#shared/utils/async.js';
export type { RunSkill };

export function selectRunSkills(installed: Extension[], selected: UsedExtension[]): RunSkill[] {
  const explicit = new Set(selected.map((item) => item.id));
  return installed.flatMap((item) => {
    if (item.kind !== 'skill' || !item.enabled) return [];
    const manual = explicit.has(item.id);
    if (manual ? !item.package : isGlobalSkill(item) || item.autoInvoke === false) return [];
    const metadata = inspectMarkdown(item.body, item.package);
    // Keep SDK command names exact and filesystem-safe, even for old stored records.
    const description = item.description || metadata.description;
    if (
      !metadata.supported ||
      (!manual && !metadata.modelInvocable) ||
      (!manual && !description.trim()) ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(item.name)
    )
      return [];
    return [
      {
        id: item.id,
        kind: 'skill',
        name: item.name,
        version: item.version,
        description,
        text: metadata.text,
        ...(item.package ? { package: item.package } : {}),
        ...(manual ? { manual: true } : {}),
        ...(isGlobalSkill(item) ? { global: true } : {}),
        ...(item.origin?.github ? { nativePackage: true } : {}),
      },
    ];
  });
}

export function sdkSkillName(skill: RunSkill) {
  return skill.local
    ? `${skill.local.source}-skills:${skill.local.slug}`
    : `${pluginName}:${skill.name}`;
}

function isInsideDirectory(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function stripFrontmatterKeys(document: string, keys: readonly string[]): string {
  const normalized = document.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(\n|$)/);
  const frontmatter = match?.[1];
  if (!match || frontmatter === undefined) return document;
  try {
    const parsed = parseDocument(frontmatter);
    if (parsed.errors.length) return document;
    let changed = false;
    for (const key of keys) {
      if (parsed.delete(key)) changed = true;
    }
    if (!changed) return document;
    const body = normalized.slice(match[0].length);
    const rendered = parsed.toString().trim();
    if (!rendered || rendered === '{}' || rendered === 'null') return body.replace(/^\n+/, '');
    return `---\n${rendered}\n---${match[2]}${body}`;
  } catch {
    return document;
  }
}

export async function mountLocalRunSkills(
  sdkDirectory: string,
  skills: RunSkill[],
  native: boolean,
) {
  const entries = skills.flatMap((runSkill) =>
    runSkill.local &&
    (runSkill.local.source === 'workspace' || runSkill.local.source === 'builtin' || native)
      ? [{ skill: runSkill.local, manual: Boolean(runSkill.manual) }]
      : [],
  );
  if (!entries.length) return [];
  const bySource = new Map<'host' | 'workspace' | 'builtin', typeof entries>();
  for (const item of entries) {
    const group = bySource.get(item.skill.source) ?? [];
    group.push(item);
    bySource.set(item.skill.source, group);
  }
  const roots: string[] = [];
  try {
    for (const [source, group] of bySource) {
      const name = `${source}-skills`;
      const root = await mkdtemp(join(sdkDirectory, `${name}-`));
      roots.push(root);
      const manifest = join(root, '.claude-plugin');
      await mkdir(manifest, { mode: 0o700 });
      await writeFile(join(manifest, 'plugin.json'), JSON.stringify({ name }), { mode: 0o600 });
      for (const { skill, manual } of group) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u.test(skill.slug))
          throw new Error(`Invalid ${source} Skill directory name`);
        const destination = join(root, 'skills', skill.slug);
        await mkdir(destination, { recursive: true, mode: 0o700 });
        // Sanitize workspace frontmatter: keep safe trigger/hint metadata while stripping hooks, tools, or model overrides.
        const workspaceFrontmatter = [
          `name: ${skill.slug}`,
          `description: ${JSON.stringify(skill.description || skill.name)}`,
          ...(skill.whenToUse ? [`when_to_use: ${JSON.stringify(skill.whenToUse)}`] : []),
          ...(skill.argumentHint ? [`argument-hint: ${JSON.stringify(skill.argumentHint)}`] : []),
          ...(!skill.singleFile && skill.paths ? [`paths: ${JSON.stringify(skill.paths)}`] : []),
        ].join('\n');
        const hostStripKeys = [
          ...(skill.singleFile ? ['name', 'paths'] : []),
          ...(manual ? ['disable-model-invocation'] : []),
        ];
        const document =
          source === 'workspace'
            ? `---\n${workspaceFrontmatter}\n---\n\n${skill.text}\n`
            : hostStripKeys.length
              ? stripFrontmatterKeys(skill.document, hostStripKeys)
              : skill.document;
        await writeFile(join(destination, 'SKILL.md'), document, { mode: 0o600, flag: 'wx' });
        if (skill.singleFile) continue;
        const skillDirReal =
          source === 'workspace' || source === 'builtin'
            ? await realpath(skill.directory)
            : undefined;
        const dirEntries = await readdir(skill.directory, { withFileTypes: true });
        for (const entry of dirEntries) {
          if (
            entry.name === 'SKILL.md' ||
            !(entry.isFile() || entry.isDirectory() || entry.isSymbolicLink())
          )
            continue;
          const entryPath = join(skill.directory, entry.name);
          const entryReal = await realpath(entryPath).catch(catchMissingFile(undefined));
          if (skillDirReal && (!entryReal || !isInsideDirectory(skillDirReal, entryReal))) continue;
          const targetStat = entry.isSymbolicLink()
            ? await stat(entryReal ?? entryPath).catch(catchMissingFile(undefined))
            : undefined;
          if (entry.isSymbolicLink() && !targetStat) continue;
          await linkOrCopy(
            entryPath,
            join(destination, entry.name),
            entry.isDirectory() || Boolean(targetStat?.isDirectory()) ? 'dir' : 'file',
          );
        }
      }
    }
    return roots;
  } catch (error) {
    await Promise.allSettled(roots.map((root) => rm(root, { recursive: true, force: true })));
    throw error;
  }
}

export async function mountRunSkills(sdkDirectory: string, skills: RunSkill[], native = false) {
  const directory = await mkdtemp(join(sdkDirectory, 'skills-'));
  try {
    const manifest = join(directory, '.claude-plugin');
    await mkdir(manifest, { mode: 0o700 });
    await writeFile(join(manifest, 'plugin.json'), JSON.stringify({ name: pluginName }), {
      mode: 0o600,
    });
    for (const skill of skills) {
      const destination = join(directory, 'skills', skill.name);
      await mkdir(destination, { recursive: true, mode: 0o700 });
      if (native && skill.nativePackage && skill.package)
        await writeSkillPackage(destination, skill.package, true);
      // Imported frontmatter must not configure tools, hooks, models, or other SDK behavior.
      const document = `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.text}\n`;
      await writeFile(join(destination, 'SKILL.md'), document, { mode: 0o600, flag: 'wx' });
    }
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function mountManualSkillPackages(sdkDirectory: string, skills: RunSkill[]) {
  const directory = await mkdtemp(join(sdkDirectory, 'skill-packages-'));
  try {
    for (const skill of skills) {
      if (!skill.package) continue;
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(skill.name))
        throw new Error('Invalid installed Skill name');
      await writeSkillPackage(join(directory, skill.name), skill.package);
    }
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
