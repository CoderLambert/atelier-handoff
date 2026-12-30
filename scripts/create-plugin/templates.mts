/**
 * @file 插件脚手架清单、Worker IPC、沙箱界面及 README 模板生成器。
 * @implementation 负责生成 trusted-host 与 sandboxed 两种 trustLevel 的 atelier-plugin.json、符合宿主 IPC 契约的 server/index.mjs、转义安全的沙箱 HTML/JS 入口及对应 README 文档，并内置命令名/工具前缀规范化与 HTML/注释转义辅助函数。
 * @updated 2026-12-29T21:12:55-06:00
 */
import { ATELIER_HOST_VERSION } from '#shared/plugins/engine-compat.js';
import { BUILTIN_SLASH_COMMAND_NAMES } from '#shared/plugins/external-manifest.js';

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

export function buildTrustedManifest(params: {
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

export function buildTrustedServerMjs(params: { name: string; withHooks: boolean }): string {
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

export function buildSandboxedManifest(params: {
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

export function buildSandboxedHtml(params: { name: string }): string {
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

export function buildSandboxedAppMjs(params: { name: string }): string {
  const readyText = JSON.stringify(`${params.name} sandbox UI ready.`);
  return `const statusEl = document.getElementById('status');
if (statusEl) {
  statusEl.textContent = ${readyText};
}
`;
}

export function buildReadme(params: {
  slug: string;
  pluginId: string;
  name: string;
  description: string;
  tier: 'trusted-host' | 'sandboxed';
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
