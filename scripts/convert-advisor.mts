/**
 * @file 将外部 Agent Markdown（本地文件或 GitHub URL）瘦身转换为标准 Atelier 专家顾问文件，并校验内置顾问质量。
 * @implementation 轻量 CLI 包装层，复用 shared/advisors 的 convertExternalAgentMarkdown、parseAdvisorMarkdown 与 scripts/advisor-sources.json。
 * @updated 2026-12-11T05:38:00-08:00
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADVISOR_TOKEN_WARN_THRESHOLD,
  convertExternalAgentMarkdown,
  normalizeGithubRawUrl,
  parseAdvisorMarkdown,
  type AdvisorMode,
} from '../shared/advisors/index.js';

interface AdvisorSourceEntry {
  id: string;
  domain: string;
  mode: AdvisorMode;
  builtinPath: string;
  upstream: Array<{
    repo: string;
    path: string;
    license: string;
    url: string;
  }>;
  notes: string;
}

interface AdvisorSourceManifest {
  version: number;
  updatedAt: string;
  advisors: AdvisorSourceEntry[];
}

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..');
const MANIFEST_PATH = join(SCRIPT_DIR, 'advisor-sources.json');
const BUILTINS_DIR = join(REPO_ROOT, 'server/modules/advisors/builtins');

async function readInputSource(input: string): Promise<string> {
  if (/^https?:\/\//i.test(input)) {
    const targetUrl = normalizeGithubRawUrl(input);
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Atelier-Advisor-Converter/1.0',
      },
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch ${targetUrl}: HTTP ${response.status}`);
    }
    return response.text();
  }
  return readFileSync(resolve(input), 'utf8');
}

function loadManifest(): AdvisorSourceManifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as AdvisorSourceManifest;
}

function checkBuiltins() {
  const manifest = loadManifest();
  const manifestIds = new Set(manifest.advisors.map((item) => item.id));
  const files = readdirSync(BUILTINS_DIR)
    .filter((name) => name.endsWith('.md'))
    .sort();

  let hasError = false;
  const rows: string[] = [];

  for (const file of files) {
    const absPath = join(BUILTINS_DIR, file);
    const raw = readFileSync(absPath, 'utf8');
    const parsed = parseAdvisorMarkdown(raw);
    const { id, domain, mode } = parsed.frontmatter;
    const rulesCount = parsed.sections.criticalRules.length;
    const checklistCount = parsed.sections.checklist.length;
    const overBudget = parsed.estimatedTokens > ADVISOR_TOKEN_WARN_THRESHOLD;
    const inManifest = manifestIds.has(id);

    if (overBudget || !inManifest || rulesCount < 4 || checklistCount < 4) {
      hasError = true;
    }
    rows.push(
      `${id.padEnd(28)} ${domain.padEnd(12)} ${mode.padEnd(10)} rules:${String(rulesCount).padStart(2)}  check:${String(checklistCount).padStart(2)}  tokens:${String(parsed.estimatedTokens).padStart(4)}${overBudget ? ' [OVER]' : ''}${inManifest ? '' : ' [UNTRACKED]'}`,
    );
  }

  for (const entry of manifest.advisors) {
    const expectedFile = resolve(REPO_ROOT, entry.builtinPath);
    if (!files.some((file) => join(BUILTINS_DIR, file) === expectedFile)) {
      console.error(`Missing builtin file listed in manifest: ${entry.builtinPath}`);
      hasError = true;
    }
  }

  console.log(
    `Checked ${files.length} built-in advisors (budget <= ${ADVISOR_TOKEN_WARN_THRESHOLD} tokens):\n`,
  );
  for (const row of rows) {
    console.log(`  ${row}`);
  }
  if (hasError) {
    process.exit(1);
  }
}

function listSources() {
  const manifest = loadManifest();
  console.log(
    `Curated Advisor Sources (v${manifest.version}, ${manifest.advisors.length} built-ins):\n`,
  );
  for (const entry of manifest.advisors) {
    const refs = entry.upstream.map((u) => `${u.repo}:${u.path} (${u.license})`).join(' + ');
    console.log(`- ${entry.id} [${entry.domain}/${entry.mode}] <- ${refs}`);
  }
}

async function runCli(argv: string[]) {
  const args = argv.slice(2);
  if (args.includes('--check-builtins')) {
    checkBuiltins();
    return;
  }
  if (args.includes('--list-sources')) {
    listSources();
    return;
  }

  const inputPath = args[0];
  if (!inputPath || inputPath === '--help' || inputPath === '-h') {
    console.log(
      [
        'Usage:',
        '  npx tsx scripts/convert-advisor.mts <input.md|github-url> [output.md] [--id <id>] [--domain <domain>] [--mode advisory|execution]',
        '  npx tsx scripts/convert-advisor.mts --check-builtins',
        '  npx tsx scripts/convert-advisor.mts --list-sources',
      ].join('\n'),
    );
    process.exit(inputPath ? 0 : 1);
  }

  const flag = (name: string) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const positional = args.filter(
    (arg, index) => !arg.startsWith('--') && !args[index - 1]?.startsWith('--'),
  );
  const outputPath = positional[1];
  const modeArg = flag('--mode');
  const mode: AdvisorMode | undefined =
    modeArg === 'execution' || modeArg === 'advisory' ? modeArg : undefined;

  const raw = await readInputSource(inputPath);
  const converted = convertExternalAgentMarkdown(raw, {
    sourceName: inputPath,
    id: flag('--id'),
    domain: flag('--domain'),
    mode,
  });
  const parsed = parseAdvisorMarkdown(converted);
  if (outputPath) {
    const absOut = resolve(outputPath);
    mkdirSync(dirname(absOut), { recursive: true });
    writeFileSync(absOut, converted, 'utf8');
    console.log(
      `Converted "${parsed.frontmatter.id}" (~${parsed.estimatedTokens} tokens) -> ${absOut}`,
    );
  } else {
    process.stdout.write(converted);
  }
  if (parsed.estimatedTokens > ADVISOR_TOKEN_WARN_THRESHOLD) {
    console.warn(
      `Warning: estimated ${parsed.estimatedTokens} tokens exceeds recommended ${ADVISOR_TOKEN_WARN_THRESHOLD}.`,
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli(process.argv).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
