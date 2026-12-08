/**
 * @file 提供外部 MCP 生态配置的边缘单向适配转换与只读发现能力。
 * @implementation 将 JSON/JSONC/JSON5/Codex TOML 归一化为 Atelier 标准 McpTransport，自动解析 PATH 可执行路径并支持扫描主流客户端配置。
 * @updated 2026-12-08T04:25:00-06:00
 */
import { accessSync, constants } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  EXTENSION_DESCRIPTION_MAX,
  EXTENSION_NAME_MAX,
  checkMcpHttpUrl,
  isAbsoluteExecutablePath,
  validateExtensionInput,
  type McpTransport,
} from '#shared/extensions/extensions.js';
import type {
  McpAdapterCandidate,
  McpAdapterSource,
  McpDiscoverSourceResult,
} from '#shared/extensions/mcp-adapters.js';

function stripJsonCommentsAndTrailingCommas(raw: string): string {
  let out = '';
  let inString = false;
  let quote = '"';
  let escaped = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i]!;
    const next = raw[i + 1];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === quote) {
        out += '"';
        inString = false;
      } else if (quote === "'" && ch === '"') {
        out += '\\"';
      } else {
        out += ch;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      out += '"';
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < raw.length && raw[i] !== '\n') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

function stripTomlComment(line: string): string {
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\' && quote === '"') escaped = true;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#') {
      return line.slice(0, i).trim();
    }
  }
  return line.trim();
}

function splitTopLevel(inner: string, sep: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  let escaped = false;
  for (const ch of inner) {
    if (quote) {
      current += ch;
      if (escaped) escaped = false;
      else if (ch === '\\' && quote === '"') escaped = true;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === sep) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function unquoteTomlString(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseTomlStringArray(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
  if (!inner) return [];
  return splitTopLevel(inner, ',').map(unquoteTomlString);
}

function parseTomlInlineTable(raw: string): Record<string, string> {
  const inner = raw.trim().replace(/^\{/, '').replace(/\}$/, '').trim();
  const result: Record<string, string> = {};
  if (!inner) return result;
  for (const pair of splitTopLevel(inner, ',')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const key = unquoteTomlString(pair.slice(0, eq));
    const value = unquoteTomlString(pair.slice(eq + 1));
    if (key) result[key] = value;
  }
  return result;
}

function parseCodexMcpToml(raw: string): Record<string, Record<string, unknown>> {
  const servers: Record<string, Record<string, unknown>> = {};
  let currentName: string | null = null;
  let subSection: 'env' | 'headers' | null = null;

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine);
    if (!line) continue;

    const headerMatch = /^\[mcp_servers\.([^.\]]+)(?:\.(env|headers))?\]$/.exec(line);
    if (headerMatch) {
      currentName = unquoteTomlString(headerMatch[1]!);
      subSection = (headerMatch[2] as 'env' | 'headers' | undefined) ?? null;
      servers[currentName] ??= {};
      if (subSection) servers[currentName]![subSection] ??= {};
      continue;
    }

    if (line.startsWith('[')) {
      currentName = null;
      subSection = null;
      continue;
    }

    if (!currentName) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = unquoteTomlString(line.slice(0, eq));
    const rawVal = line.slice(eq + 1).trim();
    const target = servers[currentName]!;

    if (subSection) {
      const bucket = (target[subSection] as Record<string, string>) ?? {};
      bucket[key] = unquoteTomlString(rawVal);
      target[subSection] = bucket;
      continue;
    }

    if (rawVal.startsWith('[')) {
      target[key] = parseTomlStringArray(rawVal);
    } else if (rawVal.startsWith('{')) {
      target[key] = parseTomlInlineTable(rawVal);
    } else if (rawVal === 'true' || rawVal === 'false') {
      target[key] = rawVal === 'true';
    } else {
      target[key] = unquoteTomlString(rawVal);
    }
  }

  return servers;
}

function parseRawServerMap(rawText: string): Record<string, unknown> {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return {};

  if (trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      const cleaned = stripJsonCommentsAndTrailingCommas(trimmed);
      parsed = JSON.parse(cleaned);
    } catch {
      throw new AppError('INVALID_INPUT', '配置格式无法解析，请检查 JSON / JSONC 语法。', 400);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const root = parsed as Record<string, unknown>;
    if (root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)) {
      return root.mcpServers as Record<string, unknown>;
    }
    if (root.mcp && typeof root.mcp === 'object' && !Array.isArray(root.mcp)) {
      const mcpBlock = root.mcp as Record<string, unknown>;
      if (
        mcpBlock.servers &&
        typeof mcpBlock.servers === 'object' &&
        !Array.isArray(mcpBlock.servers)
      ) {
        return mcpBlock.servers as Record<string, unknown>;
      }
    }
    const values = Object.values(root);
    if (
      values.length > 0 &&
      values.every(
        (v) =>
          v &&
          typeof v === 'object' &&
          !Array.isArray(v) &&
          ('command' in v || 'url' in v || 'serverUrl' in v || 'httpUrl' in v || 'baseUrl' in v),
      )
    ) {
      return root;
    }
    return {};
  }

  if (/\[mcp_servers\./.test(trimmed)) {
    return parseCodexMcpToml(trimmed);
  }

  return {};
}

export function sanitizeExtensionName(rawName: string): string {
  const normalized = rawName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, EXTENSION_NAME_MAX);
  return normalized || 'imported-mcp';
}

export function resolveExecutableOnPath(
  command: string,
  envPath = process.env.PATH ?? '',
): string | null {
  if (isAbsoluteExecutablePath(command)) return command;
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : [''];
  for (const dir of envPath.split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = join(dir, command + ext);
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        // continue scanning PATH
      }
    }
  }
  return null;
}

function stringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') result[k] = v;
    else if (typeof v === 'number' || typeof v === 'boolean') result[k] = String(v);
  }
  return result;
}

export interface NormalizeMcpOptions {
  source?: McpAdapterSource;
  resolveCommand?: (command: string) => string | null;
}

export function normalizeExternalMcpText(
  rawText: string,
  options: NormalizeMcpOptions = {},
): McpAdapterCandidate[] {
  const source = options.source ?? 'paste';
  const resolveCmd = options.resolveCommand ?? resolveExecutableOnPath;
  const rawMap = parseRawServerMap(rawText);
  const candidates: McpAdapterCandidate[] = [];

  for (const [rawName, entry] of Object.entries(rawMap)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const warnings: string[] = [];
    const name = sanitizeExtensionName(rawName);
    if (name !== rawName) {
      warnings.push(`名称已规范化为 "${name}"（原名 "${rawName}"）。`);
    }

    const description =
      typeof record.description === 'string'
        ? record.description.trim().slice(0, EXTENSION_DESCRIPTION_MAX)
        : '';
    const enabled =
      record.disabled === true
        ? false
        : typeof record.enabled === 'boolean'
          ? record.enabled
          : true;

    let transport: McpTransport | null = null;

    if (typeof record.command === 'string' && record.command.trim()) {
      const rawCommand = record.command.trim();
      const resolved = resolveCmd(rawCommand);
      const finalCommand = resolved ?? rawCommand;
      if (!resolved) {
        warnings.push(`未在 PATH 中找到可执行文件 "${rawCommand}"，请手动填写绝对路径。`);
      }
      const args = Array.isArray(record.args)
        ? record.args.filter((a): a is string => typeof a === 'string')
        : [];
      const env = stringRecord(record.env);
      const hasEnv = Object.keys(env).length > 0;
      transport = {
        type: 'stdio',
        command: finalCommand,
        args,
        envNames: [],
        ...(hasEnv ? { env } : {}),
      };
    } else {
      const rawUrl = [record.url, record.httpUrl, record.baseUrl, record.serverUrl].find(
        (v): v is string => typeof v === 'string' && v.trim().length > 0,
      );
      if (rawUrl) {
        const url = rawUrl.trim();
        const isSse = record.type === 'sse' || record.transport === 'sse';
        const headers = stringRecord(record.headers);
        const hasHeaders = Object.keys(headers).length > 0;
        if (checkMcpHttpUrl(url) !== 'ok') {
          warnings.push(`地址 "${url}" 未通过 HTTPS/本机 HTTP 安全校验。`);
        }
        transport = {
          type: isSse ? 'sse' : 'http',
          url,
          ...(hasHeaders ? { headers } : {}),
        };
      }
    }

    if (!transport) continue;

    const checked = validateExtensionInput({
      kind: 'mcp',
      name,
      description,
      enabled,
      transport,
    });

    if (!checked.ok && warnings.length === 0) {
      warnings.push(`配置未通过校验（${checked.code}），请检查字段格式或条目上限。`);
    }

    candidates.push({
      rawName,
      name,
      description,
      enabled,
      source,
      transport,
      valid: checked.ok,
      warnings,
    });
  }

  return candidates;
}

export interface DiscoverMcpOptions {
  homeDir?: string;
  appDataDir?: string;
  resolveCommand?: (command: string) => string | null;
}

export async function discoverExternalClientMcps(
  workspacePath: string,
  options: DiscoverMcpOptions = {},
): Promise<McpDiscoverSourceResult[]> {
  const home = options.homeDir ?? homedir();
  const appData =
    options.appDataDir ??
    (process.platform === 'win32'
      ? (process.env.APPDATA ?? join(home, 'AppData', 'Roaming'))
      : process.platform === 'darwin'
        ? join(home, 'Library', 'Application Support')
        : join(home, '.config'));

  const sources: Array<{ source: Exclude<McpAdapterSource, 'paste'>; filePath: string }> = [
    { source: 'project', filePath: join(workspacePath, '.mcp.json') },
    { source: 'mcporter', filePath: join(workspacePath, 'config', 'mcporter.json') },
    { source: 'claude-code', filePath: join(home, '.claude.json') },
    {
      source: 'claude-desktop',
      filePath: join(appData, 'Claude', 'claude_desktop_config.json'),
    },
    { source: 'cursor', filePath: join(home, '.cursor', 'mcp.json') },
    { source: 'workbuddy', filePath: join(home, '.codebuddy.json') },
    { source: 'openclaw', filePath: join(home, '.openclaw', 'openclaw.json') },
    { source: 'codex', filePath: join(home, '.codex', 'config.toml') },
  ];

  const results: McpDiscoverSourceResult[] = [];
  for (const entry of sources) {
    try {
      const content = await readFile(entry.filePath, 'utf8');
      const items = normalizeExternalMcpText(content, {
        source: entry.source,
        resolveCommand: options.resolveCommand,
      });
      if (items.length > 0) {
        results.push({ source: entry.source, filePath: entry.filePath, items });
      }
    } catch {
      // Ignore missing or unreadable external client configs
    }
  }
  return results;
}
