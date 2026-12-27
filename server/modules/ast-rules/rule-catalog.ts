/**
 * @file 解析 ast-grep YAML 规则目录并构建带元数据与多文档 -tsx 映射的规则索引。
 * @implementation 使用 yaml 包 parseAllDocuments 解析多文档规则，经 Zod 校验提取 fixStrategy 与 referenceFiles，并强制校验 sgconfig 与 ruleDirs 真实路径不得越出允许根目录。
 * @updated 2026-12-27T10:03:00-08:00
 */
import { readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { parse, parseAllDocuments } from 'yaml';
import { z } from 'zod';
import {
  astRuleLanguageSchema,
  astRuleMetadataSchema,
  astRulesCatalogResponseSchema,
  astRuleSummarySchema,
  type AstRulesCatalogResponse,
  type AstRuleSummary,
} from '#shared/ast-rules/types.js';
import { AppError } from '#shared/errors.js';
import { lspSeveritySchema } from '#shared/lsp/types.js';
import { discoverAstRulesConfig, type DiscoverAstRulesConfigOptions } from './config-discovery.js';

const sgConfigSchema = z.looseObject({
  ruleDirs: z.array(z.string().min(1)).default([]),
});

const rawRuleDocSchema = z.looseObject({
  id: z.string().min(1),
  language: astRuleLanguageSchema,
  severity: lspSeveritySchema.default('warning'),
  message: z.string().min(1).max(300),
  note: z.string().max(2000).optional(),
  ignores: z.array(z.string()).default([]),
  metadata: astRuleMetadataSchema.optional(),
});

export interface IndexedAstRuleDocument {
  readonly summary: AstRuleSummary;
  readonly rawYaml: string;
}

export interface LoadIndexedAstRulesOptions {
  readonly allowedRoot?: string;
}

export function normalizeCanonicalRuleId(ruleId: string): string {
  return ruleId.endsWith('-tsx') ? ruleId.slice(0, -4) : ruleId;
}

function isPathInsideRoot(candidateRealPath: string, rootRealPath: string): boolean {
  const rel = relative(rootRealPath, candidateRealPath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function parseAstRuleYamlDocuments(
  yamlText: string,
  sourcePath: string,
): IndexedAstRuleDocument[] {
  const docs = parseAllDocuments(yamlText);
  const results: IndexedAstRuleDocument[] = [];
  for (const doc of docs) {
    if (doc.errors.length > 0) {
      throw new Error(`Invalid YAML in ${sourcePath}: ${doc.errors[0]?.message ?? 'parse error'}`);
    }
    const raw: unknown = doc.toJS();
    if (raw === null || raw === undefined) continue;
    const parsed = rawRuleDocSchema.parse(raw);
    const metadata = parsed.metadata ?? astRuleMetadataSchema.parse({ fixStrategy: 'ai-assisted' });
    const summary = astRuleSummarySchema.parse({
      id: parsed.id,
      canonicalId: normalizeCanonicalRuleId(parsed.id),
      language: parsed.language,
      severity: parsed.severity,
      message: parsed.message,
      note: parsed.note,
      fixStrategy: metadata.fixStrategy,
      referenceFiles: metadata.referenceFiles,
      ignores: parsed.ignores,
      sourcePath,
    });
    const rawYaml = doc
      .toString()
      .replace(/^---\s*\n/u, '')
      .trim();
    results.push({ summary, rawYaml });
  }
  return results;
}

async function collectYamlFiles(directory: string, boundaryRoot: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = join(directory, entry.name);
    if (!isPathInsideRoot(full, boundaryRoot)) continue;
    if (entry.isDirectory()) {
      files.push(...(await collectYamlFiles(full, boundaryRoot)));
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (ext === '.yml' || ext === '.yaml') {
        files.push(full);
      }
    }
  }
  return files.sort();
}

export async function loadIndexedAstRulesFromConfig(
  configPath: string,
  options: LoadIndexedAstRulesOptions = {},
): Promise<IndexedAstRuleDocument[]> {
  const configDir = dirname(configPath);
  const boundaryRoot = await realpath(options.allowedRoot ?? configDir);
  const realConfigPath = await realpath(configPath);
  if (!isPathInsideRoot(realConfigPath, boundaryRoot)) {
    throw new AppError('AST_RULES_CONFIG_INVALID', 'AST 规则配置文件越出允许根目录。', 400);
  }
  const realConfigDir = dirname(realConfigPath);
  const configRaw: unknown = parse(await readFile(realConfigPath, 'utf8'));
  const config = sgConfigSchema.parse(configRaw ?? {});
  const indexed: IndexedAstRuleDocument[] = [];
  for (const ruleDir of config.ruleDirs) {
    const absDir = resolve(realConfigDir, ruleDir);
    let realDir: string;
    try {
      realDir = await realpath(absDir);
    } catch {
      throw new AppError('AST_RULES_CONFIG_INVALID', `规则目录不存在或无法访问：${ruleDir}`, 422);
    }
    if (!isPathInsideRoot(realDir, boundaryRoot)) {
      throw new AppError('AST_RULES_CONFIG_INVALID', `规则目录越出允许根目录：${ruleDir}`, 400);
    }
    const yamlFiles = await collectYamlFiles(realDir, boundaryRoot);
    for (const filePath of yamlFiles) {
      const text = await readFile(filePath, 'utf8');
      const relSource = relative(realConfigDir, filePath).replaceAll('\\', '/');
      indexed.push(...parseAstRuleYamlDocuments(text, relSource));
    }
  }
  return indexed;
}

export async function loadAstRuleMap(configPath: string): Promise<Map<string, AstRuleSummary>> {
  const indexed = await loadIndexedAstRulesFromConfig(configPath);
  const map = new Map<string, AstRuleSummary>();
  for (const item of indexed) {
    map.set(item.summary.id, item.summary);
  }
  return map;
}

export async function loadAstRuleCatalog(
  projectId: string,
  projectRoot: string,
  options: DiscoverAstRulesConfigOptions = {},
): Promise<AstRulesCatalogResponse> {
  const discovered = await discoverAstRulesConfig(projectRoot, options);
  const allowedRoot = discovered.configSource === 'builtin' ? discovered.configDir : projectRoot;
  const indexed = await loadIndexedAstRulesFromConfig(discovered.configPath, { allowedRoot });
  return astRulesCatalogResponseSchema.parse({
    projectId,
    configSource: discovered.configSource,
    rules: indexed.map((item) => item.summary),
  });
}
