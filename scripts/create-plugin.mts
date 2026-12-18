/**
 * @file 第三方开发者插件脚手架生成器，一键创建符合 Atelier Plan B 现代 TSX 架构或 Tier 1 沙箱架构的插件模板。
 * @implementation 支持命令行参数与交互式向导两种模式，生成通过 externalPluginManifestSchema 校验的清单、现代 React 19 + TypeScript JSX 源码、Atelier 语义主题样式、Node Worker 入口及开发文档，并在 trusted-host 模式下自动调用 esbuild 生成开箱即用的 dist/client/index.mjs。
 * @updated 2026-12-18T13:35:00+08:00
 */
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PLUGINS_ROOT = join(REPO_ROOT, 'examples', 'plugins');
const EXTERNALS = ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'];

export type ScaffoldPluginTier = 'trusted-host' | 'sandboxed';

export interface ScaffoldPluginOptions {
  readonly slug: string;
  readonly pluginId?: string;
  readonly name?: string;
  readonly description?: string;
  readonly tier?: ScaffoldPluginTier;
  readonly targetDir?: string;
  readonly withHooks?: boolean;
  readonly buildBundle?: boolean;
  readonly force?: boolean;
}

export interface ScaffoldPluginResult {
  readonly slug: string;
  readonly pluginId: string;
  readonly name: string;
  readonly tier: ScaffoldPluginTier;
  readonly targetDir: string;
  readonly files: readonly string[];
  readonly builtBundlePath: string | null;
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function slugToDisplayName(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function validatePluginId(pluginId: string): void {
  if (!/^[a-z0-9][a-z0-9.-]{2,63}$/.test(pluginId) || !pluginId.includes('.')) {
    throw new Error(
      `Invalid pluginId "${pluginId}". Expected "<namespace>.<name>" (lowercase letters, digits, dots, hyphens).`,
    );
  }
  if (pluginId.startsWith('atelier.')) {
    throw new Error(`Plugin ID "${pluginId}" cannot use reserved "atelier." namespace.`);
  }
}

function buildTrustedManifest(params: {
  pluginId: string;
  slug: string;
  name: string;
  description: string;
  withHooks: boolean;
}): Record<string, unknown> {
  const toolPrefix = params.slug.replace(/-/g, '_');
  const contributes: Record<string, unknown> = {
    surfaces: [
      {
        id: 'main-console',
        title: params.name,
        icon: 'sparkles',
        singleton: true,
        supportsSplit: false,
      },
    ],
    slots: [
      {
        slot: 'sidebar-section',
        id: 'sidebar-widget',
        title: params.name,
        order: 50,
      },
      {
        slot: 'status-bar',
        id: 'status-badge',
        title: `${params.name} Status`,
        order: 50,
      },
    ],
    commands: [
      {
        id: 'open-console',
        title: `${params.name}: Open Console`,
      },
    ],
    slashCommands: [
      {
        name: params.slug,
        description: `Run ${params.name} quick status command.`,
        mode: 'worker',
        method: 'commands.summary',
      },
    ],
    workerTools: [
      {
        name: `${toolPrefix}_status`,
        description: `Read current state from ${params.name} plugin.`,
        method: 'tools.status',
        parameters: {
          note: {
            type: 'string',
            description: 'Optional note to echo back.',
            required: false,
          },
        },
      },
    ],
  };

  if (params.withHooks) {
    contributes.agentHooks = [
      {
        hook: 'beforePromptAssemble',
        method: 'hooks.beforePromptAssemble',
        policy: 'fail-open',
      },
    ];
  }

  return {
    id: params.pluginId,
    name: params.name,
    description: params.description,
    version: '0.1.0',
    apiVersion: 1,
    trustLevel: 'trusted-host',
    icon: 'sparkles',
    defaultEnabled: true,
    permissions: ['storage', 'backend-worker', 'mcp-tools'],
    uiBundle: 'dist/client/index.mjs',
    serverEntry: 'server/index.mjs',
    contributes,
  };
}

function buildTrustedStylesCss(cssPrefix: string): string {
  return `.${cssPrefix}-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  color: var(--ui-foreground);
  font-family: var(--font-body);
  font-size: 13px;
}

.${cssPrefix}-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--radius-sm, 8px);
  border: 1px solid var(--ui-border);
  background: var(--ui-card);
}

.${cssPrefix}-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.${cssPrefix}-muted {
  color: var(--ui-muted-foreground);
  font-size: 12px;
}

.${cssPrefix}-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-muted);
}

.${cssPrefix}-status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 7px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ui-muted-foreground);
  font-size: 11.5px;
  cursor: pointer;
}

.${cssPrefix}-status-btn:hover {
  background: var(--ui-accent);
  color: var(--ui-foreground);
}
`;
}

function buildTrustedClientTsx(params: {
  pluginId: string;
  name: string;
  cssPrefix: string;
}): string {
  return `import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type {
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import stylesText from './styles.css';

interface NoteItem {
  readonly id: string;
  readonly text: string;
  readonly createdAt: string;
}

interface PluginStatePayload {
  readonly items: readonly NoteItem[];
  readonly updatedAt: string;
}

const STYLE_ATTR = 'data-atelier-plugin';

function mountStyles(pluginId: string): () => void {
  if (typeof document === 'undefined') return () => undefined;
  let el = document.querySelector<HTMLStyleElement>(\`style[\${STYLE_ATTR}="\${pluginId}"]\`);
  if (!el) {
    el = document.createElement('style');
    el.setAttribute(STYLE_ATTR, pluginId);
    el.textContent = stylesText;
    document.head.appendChild(el);
  }
  return () => {
    el?.remove();
  };
}

export async function activate(sdk: AtelierHostSDK) {
  const disposeStyles = mountStyles(sdk.pluginId);
  const { Button, Badge, Input } = sdk.ui.components;

  function SidebarWidget({ projectId }: PluginSlotRenderProps) {
    const [count, setCount] = useState<number>(0);

    const refresh = useCallback(async () => {
      try {
        const res = await sdk.worker.call<PluginStatePayload>('state.get', {}, { projectId });
        setCount(Array.isArray(res?.items) ? res.items.length : 0);
      } catch {
        setCount(0);
      }
    }, [projectId]);

    useEffect(() => {
      void refresh();
    }, [refresh]);

    return (
      <div className="${params.cssPrefix}-root">
        <div className="${params.cssPrefix}-row">
          <Badge variant="secondary">{count} items</Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              sdk.ui.openSurface({
                surfaceId: 'main-console',
                resourceKey: 'default',
                title: ${JSON.stringify(params.name)},
              })
            }
          >
            <Sparkles size={13} />
            Open Console
          </Button>
        </div>
      </div>
    );
  }

  function StatusBarBadge({ projectId }: PluginSlotRenderProps) {
    return (
      <button
        type="button"
        className="${params.cssPrefix}-status-btn"
        title={\`Open ${params.name} (\${projectId ?? 'global'})\`}
        onClick={() =>
          sdk.ui.openSurface({
            surfaceId: 'main-console',
            resourceKey: 'default',
            title: ${JSON.stringify(params.name)},
          })
        }
      >
        <Sparkles size={12} />
        <span>${params.name}</span>
      </button>
    );
  }

  function MainConsoleSurface({ projectId, refreshSeq }: PluginSurfaceRenderProps) {
    const [items, setItems] = useState<readonly NoteItem[]>([]);
    const [draft, setDraft] = useState('');
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
      setLoading(true);
      try {
        const res = await sdk.worker.call<PluginStatePayload>('state.get', {}, { projectId });
        setItems(Array.isArray(res?.items) ? res.items : []);
      } catch (error) {
        sdk.ui.toast({
          tone: 'error',
          message: error instanceof Error ? error.message : 'Failed to load state',
        });
      } finally {
        setLoading(false);
      }
    }, [projectId]);

    useEffect(() => {
      void load();
    }, [load, refreshSeq]);

    const handleAdd = async () => {
      const text = draft.trim();
      if (!text) return;
      try {
        const res = await sdk.worker.call<PluginStatePayload>('state.add', { text }, { projectId });
        setItems(Array.isArray(res?.items) ? res.items : []);
        setDraft('');
      } catch (error) {
        sdk.ui.toast({
          tone: 'error',
          message: error instanceof Error ? error.message : 'Failed to add item',
        });
      }
    };

    const handleDelete = async (id: string) => {
      try {
        const res = await sdk.worker.call<PluginStatePayload>('state.remove', { id }, { projectId });
        setItems(Array.isArray(res?.items) ? res.items : []);
      } catch (error) {
        sdk.ui.toast({
          tone: 'error',
          message: error instanceof Error ? error.message : 'Failed to remove item',
        });
      }
    };

    return (
      <div className="${params.cssPrefix}-root">
        <div className="${params.cssPrefix}-card">
          <div className="${params.cssPrefix}-row">
            <Input
              value={draft}
              placeholder="Add an item..."
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleAdd();
                }
              }}
            />
            <Button size="sm" onClick={() => void handleAdd()}>
              <Plus size={14} />
              Add
            </Button>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
              <RefreshCw size={13} />
              Refresh
            </Button>
          </div>
          {items.length === 0 ? (
            <p className="${params.cssPrefix}-muted">No items yet. Add one above to test Worker RPC.</p>
          ) : (
            items.map((item) => (
              <div key={item.id} className="${params.cssPrefix}-item">
                <span>{item.text}</span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Remove item"
                  onClick={() => void handleDelete(item.id)}
                >
                  <Trash2 size={13} />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  const disposers = [
    disposeStyles,
    sdk.ui.registerSlot({
      id: 'sidebar-widget',
      slot: 'sidebar-section',
      title: ${JSON.stringify(params.name)},
      order: 50,
      render: SidebarWidget,
    }),
    sdk.ui.registerSlot({
      id: 'status-badge',
      slot: 'status-bar',
      title: ${JSON.stringify(`${params.name} Status`)},
      order: 50,
      render: StatusBarBadge,
    }),
    sdk.ui.registerSurface({
      id: 'main-console',
      title: ${JSON.stringify(params.name)},
      icon: 'sparkles',
      singleton: true,
      render: MainConsoleSurface,
    }),
    sdk.ui.registerCommand({
      id: 'open-console',
      title: ${JSON.stringify(`${params.name}: Open Console`)},
      run: () => {
        sdk.ui.openSurface({
          surfaceId: 'main-console',
          resourceKey: 'default',
          title: ${JSON.stringify(params.name)},
        });
      },
    }),
  ];

  return {
    dispose() {
      for (const dispose of disposers) {
        dispose();
      }
    },
  };
}

export async function deactivate() {
  // All slot, surface, command, and style registrations are disposed automatically.
}
`;
}

function buildTrustedServerMjs(params: { name: string; withHooks: boolean }): string {
  const hookHandler = params.withHooks
    ? `
  'hooks.beforePromptAssemble': async (_params, ctx) => {
    const items = await loadItems(ctx);
    if (items.length === 0) return { contextText: '' };
    const lines = items.slice(0, 5).map((item) => \`- \${item.text}\`).join('\\n');
    return {
      contextText: \`[${params.name}] Active notes:\\n\${lines}\`,
    };
  },`
    : '';

  return `/**
 * Node.js Worker RPC entry for ${params.name}.
 */
const STORAGE_KEY = 'items';

async function loadItems(ctx) {
  const scope = ctx.projectId || 'global';
  const stored = await ctx.storage.get(STORAGE_KEY, scope);
  return Array.isArray(stored?.value) ? stored.value : [];
}

async function saveItems(ctx, items) {
  const scope = ctx.projectId || 'global';
  await ctx.storage.put(STORAGE_KEY, items, scope);
  return { items, updatedAt: new Date().toISOString() };
}

export const methods = {
  'state.get': async (_params, ctx) => {
    const items = await loadItems(ctx);
    return { items, updatedAt: new Date().toISOString() };
  },

  'state.add': async (params, ctx) => {
    const text = typeof params?.text === 'string' ? params.text.trim() : '';
    if (!text) throw new Error('text is required');
    const items = await loadItems(ctx);
    const next = [
      { id: \`item-\${Date.now()}\`, text, createdAt: new Date().toISOString() },
      ...items,
    ].slice(0, 100);
    return saveItems(ctx, next);
  },

  'state.remove': async (params, ctx) => {
    const id = typeof params?.id === 'string' ? params.id : '';
    const items = await loadItems(ctx);
    const next = items.filter((item) => item.id !== id);
    return saveItems(ctx, next);
  },

  'tools.status': async (params, ctx) => {
    const items = await loadItems(ctx);
    return {
      plugin: ${JSON.stringify(params.name)},
      projectId: ctx.projectId ?? null,
      itemCount: items.length,
      note: typeof params?.note === 'string' ? params.note : undefined,
    };
  },

  'commands.summary': async (_params, ctx) => {
    const items = await loadItems(ctx);
    return {
      summary: \`${params.name} currently tracks \${items.length} item(s).\`,
    };
  },${hookHandler}
};
`;
}

function buildSandboxedManifest(params: {
  pluginId: string;
  slug: string;
  name: string;
  description: string;
}): Record<string, unknown> {
  const toolPrefix = params.slug.replace(/-/g, '_');
  return {
    id: params.pluginId,
    name: params.name,
    description: params.description,
    version: '0.1.0',
    apiVersion: 1,
    trustLevel: 'sandboxed',
    icon: 'sparkles',
    defaultEnabled: true,
    permissions: ['storage', 'mcp-tools'],
    uiEntry: 'ui/index.html',
    contributes: {
      storageTools: [
        {
          name: `${toolPrefix}_items`,
          description: `Read and manage saved items stored by ${params.name}.`,
          collection: 'items',
          operations: ['list', 'get', 'upsert', 'delete'],
        },
      ],
    },
  };
}

function buildSandboxedHtml(params: { name: string }): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${params.name}</title>
    <style>
      body {
        margin: 0;
        padding: 16px;
        font-family: system-ui, -apple-system, sans-serif;
        color: var(--ui-foreground, #1f241d);
        background: var(--ui-background, #f6f7f4);
      }
      .card {
        border: 1px solid var(--ui-border, #d8ddd3);
        background: var(--ui-card, #ffffff);
        border-radius: 10px;
        padding: 14px;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <h3>${params.name}</h3>
      <p id="status">Connecting to Atelier sandbox bridge...</p>
    </div>
    <script type="module" src="./app.mjs"></script>
  </body>
</html>
`;
}

function buildSandboxedAppMjs(params: { name: string }): string {
  return `const statusEl = document.getElementById('status');
if (statusEl) {
  statusEl.textContent = '${params.name} sandbox UI ready.';
}
`;
}

function buildReadme(params: {
  slug: string;
  pluginId: string;
  name: string;
  description: string;
  tier: ScaffoldPluginTier;
}): string {
  if (params.tier === 'sandboxed') {
    return `# ${params.name} (\`${params.pluginId}\`)

${params.description}

## Architecture
- **Trust Level**: Tier 1 (\`sandboxed\`)
- **UI Entry**: \`ui/index.html\`
- **Storage MCP Tools**: Declarative \`storageTools\` in \`atelier-plugin.json\`

## Install Locally in Atelier
1. Open **Settings → Plugins → Install External Plugin → Local Folder Scan**.
2. Select this directory (or its parent folder) and install.
`;
  }

  return `# ${params.name} (\`${params.pluginId}\`)

${params.description}

## Architecture (Plan B Modern TSX)
- **Trust Level**: Tier 2 (\`trusted-host\`)
- **Client Source**: \`src/client/index.tsx\` + \`src/client/styles.css\` (React 19 + TypeScript + JSX + \`lucide-react\` + \`sdk.ui.components\`)
- **Compiled Bundle**: \`dist/client/index.mjs\` (loaded directly by Atelier host import map)
- **Worker Entry**: \`server/index.mjs\`

## Development Workflow
\`\`\`bash
# Build once
npm run build:plugins -- ${params.slug}

# Watch mode during development
npm run build:plugins -- --watch ${params.slug}

# Type-check & verify bundle integrity
npm run check:plugins
\`\`\`

## Install Locally in Atelier
1. Open **Settings → Plugins → Install External Plugin → Local Folder Scan**.
2. Select this directory (or \`examples/plugins\`) and install.
`;
}

export async function scaffoldPlugin(
  options: ScaffoldPluginOptions,
): Promise<ScaffoldPluginResult> {
  const slug = normalizeSlug(options.slug);
  if (!slug) {
    throw new Error('Plugin slug is required (e.g. "my-awesome-plugin").');
  }

  const tier: ScaffoldPluginTier = options.tier ?? 'trusted-host';
  const pluginId = (options.pluginId?.trim() || `community.${slug}`).toLowerCase();
  validatePluginId(pluginId);

  const name = options.name?.trim() || slugToDisplayName(slug);
  const description =
    options.description?.trim() ||
    `${name} plugin for Atelier Workbench (${tier === 'trusted-host' ? 'Tier 2 Modern TSX' : 'Tier 1 Sandboxed'}).`;
  const targetDir = resolve(options.targetDir ?? join(DEFAULT_PLUGINS_ROOT, slug));

  if (existsSync(targetDir)) {
    if (!options.force) {
      throw new Error(`Target directory already exists: ${targetDir} (pass --force to overwrite)`);
    }
    await rm(targetDir, { recursive: true, force: true });
  }

  const createdFiles: string[] = [];
  const write = async (relPath: string, content: string) => {
    const abs = join(targetDir, relPath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
    createdFiles.push(relPath);
  };

  if (tier === 'trusted-host') {
    const cssPrefix = `at-${slug}`;
    const manifest = buildTrustedManifest({
      pluginId,
      slug,
      name,
      description,
      withHooks: Boolean(options.withHooks),
    });
    await write('atelier-plugin.json', `${JSON.stringify(manifest, null, 2)}\n`);
    await write('src/client/styles.css', buildTrustedStylesCss(cssPrefix));
    await write('src/client/index.tsx', buildTrustedClientTsx({ pluginId, name, cssPrefix }));
    await write(
      'server/index.mjs',
      buildTrustedServerMjs({ name, withHooks: Boolean(options.withHooks) }),
    );
    await write('README.md', buildReadme({ slug, pluginId, name, description, tier }));

    let builtBundlePath: string | null = null;
    if (options.buildBundle !== false) {
      const outFile = join(targetDir, 'dist', 'client', 'index.mjs');
      await mkdir(dirname(outFile), { recursive: true });
      await esbuild.build({
        entryPoints: [join(targetDir, 'src', 'client', 'index.tsx')],
        outfile: outFile,
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        jsx: 'automatic',
        external: EXTERNALS,
        nodePaths: [join(REPO_ROOT, 'node_modules')],
        loader: { '.css': 'text' },
        treeShaking: true,
        legalComments: 'none',
        banner: {
          js: `// Built by scripts/create-plugin.mts from src/client — run "npm run build:plugins" after edits.`,
        },
      });
      createdFiles.push('dist/client/index.mjs');
      builtBundlePath = outFile;
    }

    return {
      slug,
      pluginId,
      name,
      tier,
      targetDir,
      files: createdFiles,
      builtBundlePath,
    };
  }

  const manifest = buildSandboxedManifest({ pluginId, slug, name, description });
  await write('atelier-plugin.json', `${JSON.stringify(manifest, null, 2)}\n`);
  await write('ui/index.html', buildSandboxedHtml({ name }));
  await write('ui/app.mjs', buildSandboxedAppMjs({ name }));
  await write('README.md', buildReadme({ slug, pluginId, name, description, tier }));

  return {
    slug,
    pluginId,
    name,
    tier,
    targetDir,
    files: createdFiles,
    builtBundlePath: null,
  };
}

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
  --force                  Overwrite target directory if it already exists
  -h, --help               Show this help message
`);
}

interface ParsedCliArgs {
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

function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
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
      parsed.pluginId = argv[++i];
    } else if (arg === '--name') {
      parsed.name = argv[++i];
    } else if (arg === '--description') {
      parsed.description = argv[++i];
    } else if (arg === '--dir') {
      parsed.targetDir = argv[++i];
    } else if (arg === '--tier') {
      const value = argv[++i];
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
      const defaultName = slugToDisplayName(slug);
      name = (await rl.question(`Display name [${defaultName}]: `)).trim() || defaultName;
      const defaultId = `community.${slug}`;
      pluginId = (await rl.question(`Plugin ID [${defaultId}]: `)).trim() || defaultId;
      const tierAnswer = (
        await rl.question('Trust level [trusted-host / sandboxed] (default: trusted-host): ')
      )
        .trim()
        .toLowerCase();
      tier = tierAnswer === 'sandboxed' ? 'sandboxed' : 'trusted-host';
      description = (await rl.question('Short description (optional): ')).trim() || undefined;
      if (tier === 'trusted-host') {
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
    console.log(`  npm run build:plugins -- --watch ${result.slug}`);
    console.log(`  npm run check:plugins`);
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
