/**
 * @file 解析 ast-grep YAML 规则目录并构建带元数据、正反例代码与多文档 -tsx 映射的规则索引。
 * @implementation 使用 yaml 包 parseAllDocuments 解析多文档规则与 testConfigs 测试用例，经 Zod 校验提取 fixStrategy、yamlSnippet 与 valid/invalid 示例代码，并强制校验 sgconfig、ruleDirs 与 testDir 真实路径不得越出允许根目录。
 * @updated 2026-12-27T12:41:00-08:00
 */
import { readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { parse, parseAllDocuments } from 'yaml';
import { z } from 'zod';
import {
  astRuleExamplesSchema,
  astRuleLanguageSchema,
  astRuleMetadataSchema,
  astRulesCatalogResponseSchema,
  astRuleSummarySchema,
  type AstRuleExamples,
  type AstRulesCatalogResponse,
  type AstRuleSummary,
} from '#shared/ast-rules/types.js';
import { AppError } from '#shared/errors.js';
import { lspSeveritySchema } from '#shared/lsp/types.js';
import { discoverAstRulesConfig, type DiscoverAstRulesConfigOptions } from './config-discovery.js';

const MAX_YAML_SNIPPET_CHARS = 8000;
const MAX_EXAMPLE_ITEMS = 6;
const MAX_EXAMPLE_CHARS = 1000;

const sgConfigSchema = z.looseObject({
  ruleDirs: z.array(z.string().min(1)).default([]),
  testConfigs: z
    .array(
      z.looseObject({
        testDir: z.string().min(1),
      }),
    )
    .default([]),
});

const rawRuleDocSchema = z.looseObject({
  id: z.string().min(1),
  language: astRuleLanguageSchema,
  severity: lspSeveritySchema.default('warning'),
  message: z.string().min(1).max(300),
  note: z.string().max(2000).optional(),
  ignores: z.array(z.string()).default([]),
  rule: z.unknown().optional(),
  fix: z.union([z.string().max(4000), z.record(z.string(), z.unknown())]).optional(),
  metadata: astRuleMetadataSchema.optional(),
});

const rawRuleTestDocSchema = z.looseObject({
  id: z.string().min(1),
  valid: z.array(z.unknown()).default([]),
  invalid: z.array(z.unknown()).default([]),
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

function normalizeExampleList(items: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    out.push(trimmed.slice(0, MAX_EXAMPLE_CHARS));
    if (out.length >= MAX_EXAMPLE_ITEMS) break;
  }
  return out;
}

function extractPatternFromRuleNode(node: unknown, depth = 0): string | undefined {
  if (depth > 6 || !node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = extractPatternFromRuleNode(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  const rec = node as Record<string, unknown>;
  if (typeof rec.pattern === 'string' && rec.pattern.trim()) {
    return rec.pattern.trim().slice(0, 4000);
  }
  if (rec.pattern && typeof rec.pattern === 'object') {
    const pObj = rec.pattern as Record<string, unknown>;
    if (typeof pObj.context === 'string' && pObj.context.trim()) {
      return pObj.context.trim().slice(0, 4000);
    }
  }
  for (const key of ['has', 'any', 'all', 'inside']) {
    if (key in rec) {
      const found = extractPatternFromRuleNode(rec[key], depth + 1);
      if (found) return found;
    }
  }
  return undefined;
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
    const rawYaml = doc
      .toString()
      .replace(/^---\s*\n/u, '')
      .trim();
    const rulePattern = extractPatternFromRuleNode(parsed.rule);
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
      yamlSnippet: rawYaml.slice(0, MAX_YAML_SNIPPET_CHARS),
      ...(rulePattern ? { rulePattern } : {}),
      ...(typeof parsed.fix === 'string' ? { ruleFix: parsed.fix } : {}),
    });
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

async function loadRuleExamplesFromTestConfigs(
  realConfigDir: string,
  testConfigs: ReadonlyArray<{ readonly testDir: string }>,
  boundaryRoot: string,
): Promise<Map<string, AstRuleExamples>> {
  const map = new Map<string, AstRuleExamples>();
  for (const testConfig of testConfigs) {
    const absTestDir = resolve(realConfigDir, testConfig.testDir);
    let realTestDir: string;
    try {
      realTestDir = await realpath(absTestDir);
    } catch {
      continue;
    }
    if (!isPathInsideRoot(realTestDir, boundaryRoot)) {
      continue;
    }
    let testFiles: string[];
    try {
      testFiles = await collectYamlFiles(realTestDir, boundaryRoot);
    } catch {
      continue;
    }
    for (const filePath of testFiles) {
      try {
        const text = await readFile(filePath, 'utf8');
        const docs = parseAllDocuments(text);
        for (const doc of docs) {
          if (doc.errors.length > 0) continue;
          const raw: unknown = doc.toJS();
          const parsed = rawRuleTestDocSchema.safeParse(raw);
          if (!parsed.success) continue;
          const valid = normalizeExampleList(parsed.data.valid);
          const invalid = normalizeExampleList(parsed.data.invalid);
          if (valid.length === 0 && invalid.length === 0) continue;
          const existing = map.get(parsed.data.id);
          const mergedValid = [...(existing?.valid ?? []), ...valid].slice(0, MAX_EXAMPLE_ITEMS);
          const mergedInvalid = [...(existing?.invalid ?? []), ...invalid].slice(
            0,
            MAX_EXAMPLE_ITEMS,
          );
          map.set(
            parsed.data.id,
            astRuleExamplesSchema.parse({
              valid: mergedValid,
              invalid: mergedInvalid,
            }),
          );
        }
      } catch {
        continue;
      }
    }
  }
  return map;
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
  const examplesById = await loadRuleExamplesFromTestConfigs(
    realConfigDir,
    config.testConfigs,
    boundaryRoot,
  );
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
      const parsedDocs = parseAstRuleYamlDocuments(text, relSource);
      for (const item of parsedDocs) {
        const examples =
          examplesById.get(item.summary.id) ?? examplesById.get(item.summary.canonicalId);
        indexed.push({
          rawYaml: item.rawYaml,
          summary: examples ? { ...item.summary, examples } : item.summary,
        });
      }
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
