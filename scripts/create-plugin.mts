/**
 * @file 第三方开发者插件脚手架生成器 CLI 薄入口，一键创建符合 Atelier Plan B 现代 TSX 架构或 Tier 1 沙箱架构的插件模板。
 * @implementation 负责命令行参数解析、交互式向导、汇总输出与入口守卫，并显式具名重导出 scaffoldPlugin 及相关类型/工具；模板与文件写入逻辑拆至 scripts/create-plugin/ 子模块。
 * @updated 2026-12-29T21:12:55-06:00
 */
import { join, resolve } from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_PLUGINS_ROOT,
  isInsideDirectory,
  normalizeSlug,
  scaffoldPlugin,
  slugToDisplayName,
  type ScaffoldPluginOptions,
  type ScaffoldPluginResult,
  type ScaffoldPluginTier,
} from './create-plugin/scaffold.mjs';

export {
  normalizeSlug,
  scaffoldPlugin,
  slugToDisplayName,
  type ScaffoldPluginOptions,
  type ScaffoldPluginResult,
  type ScaffoldPluginTier,
};

function printHelp(): void {
  console.log(`Atelier Plugin Scaffolder (Plan B Modern TSX / Tier 1 Sandboxed)

Usage:
  npm run create:plugin -- <slug> [options]

Options:
  --id <pluginId>          Plugin ID (default: community.<slug>; cannot start with atelier.)
  --name <displayName>     Human-readable plugin title
  --description <text>     Short plugin description
  --tier <tier>            "trusted-host" (default, React 19 TSX) or "sandboxed" (Tier 1 iframe)
  --dir <path>             Output directory (default: examples/plugins/<slug>)
  --with-hooks             Include starter Agent Hooks (trusted-host only)
  --no-build               Skip initial esbuild compilation of dist/client/index.mjs
  --force                  Overwrite an existing empty or plugin directory
  -h, --help               Show this help message
`);
}

export interface ParsedCliArgs {
  slug?: string;
  pluginId?: string;
  name?: string;
  description?: string;
  tier?: ScaffoldPluginTier;
  targetDir?: string;
  withHooks: boolean;
  buildBundle: boolean;
  force: boolean;
  help: boolean;
}

function requireOptionValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`Option ${flag} requires a value.`);
  }
  return value;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = {
    withHooks: false,
    buildBundle: true,
    force: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === '-h' || arg === '--help') {
      parsed.help = true;
    } else if (arg === '--with-hooks') {
      parsed.withHooks = true;
    } else if (arg === '--no-build') {
      parsed.buildBundle = false;
    } else if (arg === '--force') {
      parsed.force = true;
    } else if (arg === '--id') {
      parsed.pluginId = requireOptionValue(argv, ++i, '--id');
    } else if (arg === '--name') {
      parsed.name = requireOptionValue(argv, ++i, '--name');
    } else if (arg === '--description') {
      parsed.description = requireOptionValue(argv, ++i, '--description');
    } else if (arg === '--dir') {
      parsed.targetDir = requireOptionValue(argv, ++i, '--dir');
    } else if (arg === '--tier') {
      const value = requireOptionValue(argv, ++i, '--tier');
      if (value !== 'trusted-host' && value !== 'sandboxed') {
        throw new Error(`Invalid --tier "${value}". Use "trusted-host" or "sandboxed".`);
      }
      parsed.tier = value;
    } else if (!arg.startsWith('-') && !parsed.slug) {
      parsed.slug = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return parsed;
}

export function parseInteractiveTier(raw: string): ScaffoldPluginTier {
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === 'trusted-host') {
    return 'trusted-host';
  }
  if (normalized === 'sandboxed') {
    return 'sandboxed';
  }
  throw new Error(`Invalid trust level "${raw.trim()}". Use "trusted-host" or "sandboxed".`);
}

async function runCli(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  let slug = args.slug;
  let tier = args.tier;
  let pluginId = args.pluginId;
  let name = args.name;
  let description = args.description;
  let withHooks = args.withHooks;

  if (!slug) {
    const rl = createInterface({ input, output });
    try {
      slug = normalizeSlug(await rl.question('Plugin slug (e.g. sprint-helper): '));
      if (!slug) {
        throw new Error('Plugin slug cannot be empty.');
      }
      if (!name) {
        const defaultName = slugToDisplayName(slug);
        name = (await rl.question(`Display name [${defaultName}]: `)).trim() || defaultName;
      }
      if (!pluginId) {
        const defaultId = `community.${slug}`;
        pluginId = (await rl.question(`Plugin ID [${defaultId}]: `)).trim() || defaultId;
      }
      if (!tier) {
        const tierAnswer = await rl.question(
          'Trust level [trusted-host / sandboxed] (default: trusted-host): ',
        );
        tier = parseInteractiveTier(tierAnswer);
      }
      if (description === undefined) {
        description = (await rl.question('Short description (optional): ')).trim() || undefined;
      }
      if (tier === 'trusted-host' && !args.withHooks) {
        const hooksAnswer = (await rl.question('Include starter Agent Hooks? [y/N]: '))
          .trim()
          .toLowerCase();
        withHooks = hooksAnswer === 'y' || hooksAnswer === 'yes';
      }
    } finally {
      rl.close();
    }
  }

  const result = await scaffoldPlugin({
    slug,
    pluginId,
    name,
    description,
    tier,
    targetDir: args.targetDir,
    withHooks,
    buildBundle: args.buildBundle,
    force: args.force,
  });

  console.log(`\nCreated Atelier plugin "${result.name}" (${result.pluginId})`);
  console.log(`Directory: ${result.targetDir}`);
  console.log(`Files:\n${result.files.map((f) => `  - ${f}`).join('\n')}`);
  if (result.tier === 'trusted-host') {
    console.log(`\nNext steps:`);
    if (isInsideDirectory(result.targetDir, DEFAULT_PLUGINS_ROOT)) {
      console.log(`  npm run build:plugins -- --watch ${result.slug}`);
      console.log(`  npm run check:plugins`);
    } else {
      console.log(
        `  See ${join(result.targetDir, 'README.md')} for standalone esbuild rebuild commands.`,
      );
    }
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  runCli().catch((error) => {
    console.error(`[create:plugin] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
