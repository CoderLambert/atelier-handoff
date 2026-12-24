/**
 * @file 只读解析本机 OpenSSH config 中的可用主机别名与连接元信息（绝不读取私钥或保存密码）。
 * @implementation 支持 Host 多别名、HostName/User/Port/ProxyJump、注释剥离、通配符/取反过滤及带深度和环保护的相对/通配 Include 展开。
 * @updated 2026-12-24T15:50:00+08:00
 */
import { readdir, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import type { SshHostEntry, SshHostsResponse } from '#shared/terminal/enhancements.js';

const MAX_HOSTS = 512;
const MAX_INCLUDE_DEPTH = 4;
const SAFE_SSH_ALIAS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@:-]*$/;

interface MutableHostDraft {
  alias: string;
  hostName?: string;
  user?: string;
  port?: number;
  proxyJump?: string;
}

function stripComment(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === '#' && !inQuotes) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseDirective(rawLine: string): { key: string; value: string } | undefined {
  const cleaned = stripComment(rawLine).trim();
  if (!cleaned) return undefined;
  const match = /^([A-Za-z][A-Za-z0-9_-]*)(?:\s*=\s*|\s+)(.+)$/.exec(cleaned);
  if (!match) return undefined;
  const key = match[1]?.toLowerCase();
  let value = match[2]?.trim() ?? '';
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    value = value.slice(1, -1).trim();
  }
  if (!key || !value) return undefined;
  return { key, value };
}

function isConcreteAlias(pattern: string): boolean {
  if (!pattern || pattern.startsWith('!')) return false;
  if (pattern.includes('*') || pattern.includes('?')) return false;
  return SAFE_SSH_ALIAS_PATTERN.test(pattern);
}

function parseAliases(rawValue: string): string[] {
  // Handle forms like "staging=stage.example.com" by stopping at '=' only for the first token
  const tokens = rawValue.split(/\s+/).filter(Boolean);
  const aliases: string[] = [];
  for (const token of tokens) {
    const candidate = token.includes('=') ? token.split('=')[0] : token;
    if (candidate && isConcreteAlias(candidate)) {
      aliases.push(candidate);
    }
  }
  return aliases;
}

function finalizeDrafts(drafts: MutableHostDraft[], seen: Set<string>, out: SshHostEntry[]): void {
  for (const draft of drafts) {
    if (out.length >= MAX_HOSTS) return;
    if (seen.has(draft.alias)) continue;
    seen.add(draft.alias);
    const entry: SshHostEntry = {
      alias: draft.alias,
      ...(draft.hostName ? { hostName: draft.hostName } : {}),
      ...(draft.user ? { user: draft.user } : {}),
      ...(draft.port !== undefined ? { port: draft.port } : {}),
      ...(draft.proxyJump ? { proxyJump: draft.proxyJump } : {}),
    };
    out.push(entry);
  }
}

function parseConfigBlock(content: string, seen: Set<string>, out: SshHostEntry[]): void {
  let current: MutableHostDraft[] = [];
  let inMatchBlock = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const directive = parseDirective(rawLine);
    if (!directive) continue;

    if (directive.key === 'host') {
      finalizeDrafts(current, seen, out);
      inMatchBlock = false;
      current = parseAliases(directive.value).map((alias) => ({ alias }));
      continue;
    }

    if (directive.key === 'match') {
      finalizeDrafts(current, seen, out);
      inMatchBlock = true;
      current = [];
      continue;
    }

    if (inMatchBlock || current.length === 0) continue;

    if (directive.key === 'hostname') {
      for (const draft of current) {
        if (!draft.hostName) draft.hostName = directive.value.slice(0, 512);
      }
    } else if (directive.key === 'user') {
      for (const draft of current) {
        if (!draft.user) draft.user = directive.value.slice(0, 128);
      }
    } else if (directive.key === 'port') {
      const parsedPort = Number.parseInt(directive.value, 10);
      if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
        for (const draft of current) {
          if (draft.port === undefined) draft.port = parsedPort;
        }
      }
    } else if (directive.key === 'proxyjump') {
      for (const draft of current) {
        if (!draft.proxyJump) draft.proxyJump = directive.value.slice(0, 512);
      }
    }
  }

  finalizeDrafts(current, seen, out);
}

export function parseSshConfigText(content: string): SshHostEntry[] {
  const out: SshHostEntry[] = [];
  const seen = new Set<string>();
  parseConfigBlock(content, seen, out);
  return out;
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
}

async function resolveIncludePaths(pattern: string, baseDir: string): Promise<string[]> {
  const expanded = pattern.startsWith('~/') ? join(homedir(), pattern.slice(2)) : pattern;
  const absolute = isAbsolute(expanded) ? expanded : resolve(baseDir, expanded);
  if (!absolute.includes('*') && !absolute.includes('?')) {
    return [absolute];
  }
  const dir = dirname(absolute);
  const filePattern = basename(absolute);
  const regex = globToRegExp(filePattern);
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && regex.test(entry.name))
      .map((entry) => join(dir, entry.name))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

async function collectConfigFiles(
  filePath: string,
  depth: number,
  visited: Set<string>,
  seen: Set<string>,
  out: SshHostEntry[],
): Promise<void> {
  if (depth > MAX_INCLUDE_DEPTH || out.length >= MAX_HOSTS) return;
  let canonical: string;
  try {
    canonical = await realpath(filePath);
  } catch {
    return;
  }
  if (visited.has(canonical)) return;
  visited.add(canonical);

  let content: string;
  try {
    content = await readFile(canonical, 'utf8');
  } catch {
    return;
  }

  const baseDir = dirname(canonical);
  const buffered: string[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const directive = parseDirective(rawLine);
    if (directive?.key === 'include') {
      if (buffered.length > 0) {
        parseConfigBlock(buffered.join('\n'), seen, out);
        buffered.length = 0;
      }
      const patterns = directive.value.split(/\s+/).filter(Boolean);
      for (const pattern of patterns) {
        const targets = await resolveIncludePaths(pattern, baseDir);
        for (const target of targets) {
          await collectConfigFiles(target, depth + 1, visited, seen, out);
          if (out.length >= MAX_HOSTS) return;
        }
      }
    } else {
      buffered.push(rawLine);
    }
  }

  if (buffered.length > 0) {
    parseConfigBlock(buffered.join('\n'), seen, out);
  }
}

export async function loadSshConfigHosts(
  configPath: string = join(homedir(), '.ssh', 'config'),
): Promise<SshHostsResponse> {
  const out: SshHostEntry[] = [];
  const seen = new Set<string>();
  const visited = new Set<string>();
  await collectConfigFiles(configPath, 0, visited, seen, out);
  return { hosts: out };
}
