/**
 * @file 将外部 Agent Markdown 文件瘦身转换为标准 Atelier 专家顾问文件（.atelier/advisors/*.md）。
 * @implementation 轻量 CLI 包装层，复用 shared/advisors 的 convertExternalAgentMarkdown 并校验 token 预算。
 * @updated 2026-12-11T05:09:00-08:00
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADVISOR_TOKEN_WARN_THRESHOLD,
  convertExternalAgentMarkdown,
  parseAdvisorMarkdown,
  type AdvisorMode,
} from '../shared/advisors/index.js';

function runCli(argv: string[]) {
  const args = argv.slice(2);
  const inputPath = args[0];
  if (!inputPath || inputPath === '--help' || inputPath === '-h') {
    console.log(
      'Usage: npx tsx scripts/convert-advisor.mts <input.md> [output.md] [--id <id>] [--domain <domain>] [--mode advisory|execution]',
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

  const raw = readFileSync(resolve(inputPath), 'utf8');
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
  runCli(process.argv);
}
