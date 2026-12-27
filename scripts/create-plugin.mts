/**
 * @file 第三方开发者插件脚手架生成器，一键创建符合 Atelier Plan B 现代 TSX 架构或 Tier 1 沙箱架构的插件模板。
 * @implementation 支持命令行参数与交互式向导两种模式，生成通过 externalPluginManifestSchema 校验的清单、现代 React 19 + TypeScript JSX 源码、按 [data-plugin-id] 隔离的 Atelier 语义主题样式、符合宿主 Node IPC 契约的 Worker 入口及开发文档，并在 trusted-host 模式下自动调用与 build-plugins.mts 对齐的 esbuild 选项与路径规范化逻辑生成开箱即用的 dist/client/index.mjs。
 * @updated 2026-12-27T05:31:00-08:00
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse as parsePath, relative, resolve } from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { ATELIER_HOST_VERSION } from '#shared/plugins/engine-compat.js';
import {
  BUILTIN_SLASH_COMMAND_NAMES,
  externalPluginIdSchema,
  externalPluginManifestSchema,
} from '#shared/plugins/external-manifest.js';
import { canonicalizeBundleModuleComments } from './build-plugins-normalize.mjs';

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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeCommentText(text: string): string {
  return text.replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ');
}

function toSafeSlashCommandName(slug: string): string {
  let candidate = slug;
  if (!/^[a-z]/.test(candidate)) {
    candidate = `p-${candidate}`;
  }
  if (candidate.length < 2) {
    candidate = `${candidate}-cmd`;
  }
  if (candidate.length > 32) {
    candidate = candidate.slice(0, 32).replace(/-+$/g, '');
    if (candidate.length < 2) {
      candidate = 'plugin-cmd';
    }
  }
  if (BUILTIN_SLASH_COMMAND_NAMES.has(candidate)) {
    candidate = `${candidate}-plugin`;
  }
  return candidate;
}

function toSafeToolPrefix(slug: string): string {
  let prefix = slug.replace(/-/g, '_');
  if (!/^[a-z]/.test(prefix)) {
    prefix = `p_${prefix}`;
  }
  if (prefix.length > 56) {
    prefix = prefix.slice(0, 56).replace(/_+$/g, '');
  }
  return prefix || 'plugin';
}

function isSameOrAncestorPath(candidate: string, protectedTarget: string): boolean {
  const rel = relative(resolve(candidate), resolve(protectedTarget));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function isInsideDirectory(candidate: string, parentDir: string): boolean {
  const rel = relative(resolve(parentDir), resolve(candidate));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

async function assertSafeForceOverwrite(targetDir: string): Promise<void> {
  const resolvedTarget = resolve(targetDir);
  const rootDir = parsePath(resolvedTarget).root;
  const protectedPaths = [
    rootDir,
    resolve(homedir()),
    resolve(process.cwd()),
    REPO_ROOT,
    DEFAULT_PLUGINS_ROOT,
  ];

  for (const protectedPath of protectedPaths) {
    if (isSameOrAncestorPath(resolvedTarget, protectedPath)) {
      throw new Error(
        `Refusing to overwrite protected directory "${resolvedTarget}" with --force.`,
      );
    }
  }

  const targetStat = await stat(resolvedTarget);
  if (!targetStat.isDirectory()) {
    throw new Error(`Refusing to overwrite non-directory path "${resolvedTarget}" with --force.`);
  }

  const entries = await readdir(resolvedTarget);
  if (entries.length > 0 && !entries.includes('atelier-plugin.json')) {
    throw new Error(
      `Refusing to overwrite non-empty directory "${resolvedTarget}" without an existing atelier-plugin.json.`,
    );
  }
}

function validatePluginId(pluginId: string): void {
  const parsed = externalPluginIdSchema.safeParse(pluginId);
  if (!parsed.success) {
    const reason = parsed.error.issues[0]?.message ?? 'Invalid pluginId format.';
    throw new Error(`Invalid pluginId "${pluginId}": ${reason}`);
  }
}

function buildTrustedManifest(params: {
  pluginId: string;
  slug: string;
  name: string;
  description: string;
  withHooks: boolean;
}): Record<string, unknown> {
  const toolPrefix = toSafeToolPrefix(params.slug);
  const slashCommandName = toSafeSlashCommandName(params.slug);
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
        name: slashCommandName,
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
        // Read-only queries use 'read'; side-effectful tools default to 'approval' (enforced by host PermissionService).
        access: 'read',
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
    engines: {
      atelier: `>=${ATELIER_HOST_VERSION}`,
    },
    activationEvents: [
      'onSurface:main-console',
      'onSlot:sidebar-section',
      'onCommand:open-console',
    ],
    trustLevel: 'trusted-host',
    icon: 'sparkles',
    defaultEnabled: true,
    permissions: ['storage', 'backend-worker', 'mcp-tools'],
    uiBundle: 'dist/client/index.mjs',
    serverEntry: 'server/index.mjs',
    contributes,
  };
}

function buildTrustedStylesCss(pluginId: string, cssPrefix: string): string {
  const scope = `[data-plugin-id="${pluginId}"]`;
  return `${scope} .${cssPrefix}-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  color: var(--ui-foreground);
  font-family: var(--font-body);
  font-size: 13px;
}

${scope} .${cssPrefix}-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--radius-sm, 8px);
  border: 1px solid var(--ui-border);
  background: var(--ui-card);
}

${scope} .${cssPrefix}-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

${scope} .${cssPrefix}-muted {
  color: var(--ui-muted-foreground);
  font-size: 12px;
}

${scope} .${cssPrefix}-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-muted);
}

${scope} .${cssPrefix}-status-btn {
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

${scope} .${cssPrefix}-status-btn:hover {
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
  const serializedName = JSON.stringify(params.name);
  return `import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { ExternalLink, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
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
const PLUGIN_NAME = ${serializedName};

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
  const Button = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const Badge = sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>;
  const Input = sdk.ui.components.Input as ComponentType<AtelierHostInputProps>;

  function SidebarWidget({ projectId }: PluginSlotRenderProps) {
    const [count, setCount] = useState<number>(0);

    const refresh = useCallback(async () => {
      try {
        const res = await sdk.worker.call<PluginStatePayload>(
          'state.get',
          { projectId },
          { projectId },
        );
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
                title: PLUGIN_NAME,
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
        title={\`Open \${PLUGIN_NAME} (\${projectId ?? 'global'})\`}
        onClick={() =>
          sdk.ui.openSurface({
            surfaceId: 'main-console',
            resourceKey: 'default',
            title: PLUGIN_NAME,
          })
        }
      >
        <Sparkles size={12} />
        <span>{PLUGIN_NAME}</span>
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
        const res = await sdk.worker.call<PluginStatePayload>(
          'state.get',
          { projectId },
          { projectId },
        );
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
        const res = await sdk.worker.call<PluginStatePayload>(
          'state.add',
          { text, projectId },
          { projectId },
        );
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
        const res = await sdk.worker.call<PluginStatePayload>(
          'state.remove',
          { id, projectId },
          { projectId },
        );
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
            {sdk.workbench?.git?.isAvailable?.() ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void sdk.workbench.git
                    .openPanel?.({ tab: 'files' })
                    ?.then((res) => {
                      if (!res.ok) {
                        sdk.ui.toast({
                          tone: 'warning',
                          message: res.message || 'Unable to open host Git panel.',
                        });
                      }
                    })
                    .catch((error) => {
                      sdk.ui.toast({
                        tone: 'warning',
                        message:
                          error instanceof Error
                            ? error.message
                            : 'Unable to open host Git panel.',
                      });
                    });
                }}
              >
                <ExternalLink size={13} />
                Host Git
              </Button>
            ) : null}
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
      title: PLUGIN_NAME,
      order: 50,
      render: SidebarWidget,
    }),
    sdk.ui.registerSlot({
      id: 'status-badge',
      slot: 'status-bar',
      title: \`\${PLUGIN_NAME} Status\`,
      order: 50,
      render: StatusBarBadge,
    }),
    sdk.ui.registerSurface({
      id: 'main-console',
      title: PLUGIN_NAME,
      icon: 'sparkles',
      singleton: true,
      render: MainConsoleSurface,
    }),
    sdk.ui.registerCommand({
      id: 'open-console',
      title: \`\${PLUGIN_NAME}: Open Console\`,
      run: () => {
        sdk.ui.openSurface({
          surfaceId: 'main-console',
          resourceKey: 'default',
          title: PLUGIN_NAME,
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
  const safeCommentName = sanitizeCommentText(params.name);
  const serializedName = JSON.stringify(params.name);
  const hookCase = params.withHooks
    ? `
    case 'hooks.beforePromptAssemble': {
      const items = loadItems(scope);
      if (items.length === 0) return { context: '' };
      const lines = items
        .slice(0, 5)
        .map((item) => \`- \${item.text}\`)
        .join('\\n');
      return {
        context: \`[\${PLUGIN_NAME}] Active notes:\\n\${lines}\`,
      };
    }`
    : '';

  return `/**
 * Node.js ExtensionHost Worker IPC entry for ${safeCommentName}.
 * Speaks Atelier Worker IPC: receives { id, method, params } via process.on('message')
 * and replies via process.send({ id, ok, result | error }).
 */
import { randomUUID } from 'node:crypto';

const PLUGIN_NAME = ${serializedName};

/** @type {Map<string, Array<{ id: string; text: string; createdAt: string }>>} */
const itemsByScope = new Map();

function getScope(params) {
  return typeof params?.projectId === 'string' && params.projectId.trim()
    ? params.projectId.trim()
    : 'global';
}

function loadItems(scope) {
  const existing = itemsByScope.get(scope);
  return Array.isArray(existing) ? existing : [];
}

function saveItems(scope, items) {
  itemsByScope.set(scope, items);
  return { items, updatedAt: new Date().toISOString() };
}

async function handleRpc(method, params) {
  const scope = getScope(params);
  switch (method) {
    case 'state.get':
      return { items: loadItems(scope), updatedAt: new Date().toISOString() };

    case 'state.add': {
      const text = typeof params?.text === 'string' ? params.text.trim() : '';
      if (!text) throw new Error('text is required');
      const next = [
        { id: \`item-\${randomUUID()}\`, text, createdAt: new Date().toISOString() },
        ...loadItems(scope),
      ].slice(0, 100);
      return saveItems(scope, next);
    }

    case 'state.remove': {
      const id = typeof params?.id === 'string' ? params.id : '';
      const next = loadItems(scope).filter((item) => item.id !== id);
      return saveItems(scope, next);
    }

    case 'tools.status': {
      const items = loadItems(scope);
      return {
        plugin: PLUGIN_NAME,
        projectId: scope === 'global' ? null : scope,
        itemCount: items.length,
        note: typeof params?.note === 'string' ? params.note : undefined,
      };
    }

    case 'commands.summary': {
      const items = loadItems(scope);
      return {
        summary: \`\${PLUGIN_NAME} currently tracks \${items.length} item(s).\`,
      };
    }${hookCase}

    default:
      throw new Error(\`Unknown worker method: \${method}\`);
  }
}

process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: { code: 'WORKER_ERROR', message: String(error?.message || error) },
      });
    }
  }
});
`;
}

function buildSandboxedManifest(params: {
  pluginId: string;
  slug: string;
  name: string;
  description: string;
}): Record<string, unknown> {
  const toolPrefix = toSafeToolPrefix(params.slug);
  return {
    id: params.pluginId,
    name: params.name,
    description: params.description,
    version: '0.1.0',
    apiVersion: 1,
    engines: {
      atelier: `>=${ATELIER_HOST_VERSION}`,
    },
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
  const escapedName = escapeHtml(params.name);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapedName}</title>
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
      <h3>${escapedName}</h3>
      <p id="status">Connecting to Atelier sandbox bridge...</p>
    </div>
    <script type="module" src="./app.mjs"></script>
  </body>
</html>
`;
}

function buildSandboxedAppMjs(params: { name: string }): string {
  const readyText = JSON.stringify(`${params.name} sandbox UI ready.`);
  return `const statusEl = document.getElementById('status');
if (statusEl) {
  statusEl.textContent = ${readyText};
}
`;
}

function buildReadme(params: {
  slug: string;
  pluginId: string;
  name: string;
  description: string;
  tier: ScaffoldPluginTier;
  isInRepoExamples: boolean;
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

  const workflowCommands = params.isInRepoExamples
    ? `# Build once
npm run build:plugins -- ${params.slug}

# Watch mode during development
npm run build:plugins -- --watch ${params.slug}

# Type-check & verify bundle integrity
npm run check:plugins`
    : `# Rebuild standalone bundle with esbuild
npx esbuild src/client/index.tsx \\
  --bundle --format=esm --platform=browser --target=es2022 \\
  --jsx=automatic --loader:.css=text \\
  --external:react --external:react-dom --external:react/jsx-runtime --external:react/jsx-dev-runtime \\
  --outfile=dist/client/index.mjs`;

  return `# ${params.name} (\`${params.pluginId}\`)

${params.description}

## Architecture (Plan B Modern TSX)
- **Trust Level**: Tier 2 (\`trusted-host\`)
- **Client Source**: \`src/client/index.tsx\` + \`src/client/styles.css\` (React 19 + TypeScript + JSX + \`lucide-react\` + \`sdk.ui.components\`)
- **Compiled Bundle**: \`dist/client/index.mjs\` (loaded directly by Atelier host import map)
- **Worker Entry**: \`server/index.mjs\` (Atelier Node IPC protocol)

## Development Workflow
\`\`\`bash
${workflowCommands}
\`\`\`

## Install Locally in Atelier
1. Open **Settings → Plugins → Install External Plugin → Local Folder Scan**.
2. Select this directory${params.isInRepoExamples ? ' (or `examples/plugins`)' : ''} and install.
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
  const isInRepoExamples = isInsideDirectory(targetDir, DEFAULT_PLUGINS_ROOT);

  // Build and validate manifest fail-closed BEFORE touching the filesystem.
  const rawManifest =
    tier === 'trusted-host'
      ? buildTrustedManifest({
          pluginId,
          slug,
          name,
          description,
          withHooks: Boolean(options.withHooks),
        })
      : buildSandboxedManifest({ pluginId, slug, name, description });
  const validatedManifest = externalPluginManifestSchema.parse(rawManifest);

  if (existsSync(targetDir)) {
    if (!options.force) {
      throw new Error(`Target directory already exists: ${targetDir} (pass --force to overwrite)`);
    }
    await assertSafeForceOverwrite(targetDir);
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
    await write('atelier-plugin.json', `${JSON.stringify(validatedManifest, null, 2)}\n`);
    await write('src/client/styles.css', buildTrustedStylesCss(pluginId, cssPrefix));
    await write('src/client/index.tsx', buildTrustedClientTsx({ pluginId, name, cssPrefix }));
    await write(
      'server/index.mjs',
      buildTrustedServerMjs({ name, withHooks: Boolean(options.withHooks) }),
    );
    await write(
      'README.md',
      buildReadme({ slug, pluginId, name, description, tier, isInRepoExamples }),
    );

    let builtBundlePath: string | null = null;
    if (options.buildBundle !== false) {
      const outFile = join(targetDir, 'dist', 'client', 'index.mjs');
      await mkdir(dirname(outFile), { recursive: true });
      const bannerText = isInRepoExamples
        ? '// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.'
        : '// Built by scripts/create-plugin.mts from src/client — rebuild with esbuild after edits (see README.md).';
      const result = await esbuild.build({
        entryPoints: [join(targetDir, 'src', 'client', 'index.tsx')],
        outfile: outFile,
        ...(isInRepoExamples
          ? {
              absWorkingDir: REPO_ROOT,
              tsconfig: join(DEFAULT_PLUGINS_ROOT, 'tsconfig.json'),
            }
          : {}),
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        jsx: 'automatic',
        external: EXTERNALS,
        nodePaths: [join(REPO_ROOT, 'node_modules')],
        loader: { '.css': 'text' },
        treeShaking: true,
        minifySyntax: true,
        minifyWhitespace: true,
        legalComments: 'none',
        banner: {
          js: bannerText,
        },
        write: false,
      });
      const built = canonicalizeBundleModuleComments(result.outputFiles?.[0]?.text ?? '');
      await writeFile(outFile, built, 'utf8');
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

  await write('atelier-plugin.json', `${JSON.stringify(validatedManifest, null, 2)}\n`);
  await write('ui/index.html', buildSandboxedHtml({ name }));
  await write('ui/app.mjs', buildSandboxedAppMjs({ name }));
  await write(
    'README.md',
    buildReadme({ slug, pluginId, name, description, tier, isInRepoExamples }),
  );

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
