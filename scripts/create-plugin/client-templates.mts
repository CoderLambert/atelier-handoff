/**
 * @file 插件脚手架 trusted-host 客户端模板生成器，生成按 [data-plugin-id] 隔离的语义 CSS 与 React 19 + TSX 入口代码。
 * @implementation 导出 buildTrustedStylesCss 与 buildTrustedClientTsx，产出包含侧栏挂件、状态栏徽章、主控制台 Surface 及宿主 Git 面板联动示例的开箱即用客户端源码。
 * @updated 2026-12-29T21:12:55-06:00
 */

export function buildTrustedStylesCss(pluginId: string, cssPrefix: string): string {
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

export function buildTrustedClientTsx(params: {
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
