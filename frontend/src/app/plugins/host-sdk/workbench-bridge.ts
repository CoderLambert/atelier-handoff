/**
 * @file 维护工作台宿主能力桥接单例注册表与命令安全消毒函数，供 Tier 2 插件 sdk.workbench 零循环依赖调用。
 * @implementation 仅依赖 shared/plugins 纯类型与 terminal-run-bus，不静态引用 drafts/store/features，守住架构单向依赖与首屏打包预算。
 * @updated 2026-12-18T15:40:00+08:00
 */
import type { WorkbenchPanelId } from '@shared/actions';
import type {
  BuiltinPluginId,
  InsertToComposerRequest,
  RunInWorkbenchTerminalRequest,
  RunInWorkbenchTerminalResult,
  WorkbenchActionResult,
  WorkbenchModuleStatus,
} from '@shared/plugins';

const MAX_TERMINAL_COMMAND_LENGTH = 4096;

export interface WorkbenchPluginBridgeProvider {
  readonly getActiveSessionId: () => string | null;
  readonly getActiveProjectId: () => string | null;
  readonly getModuleStatus: (moduleId: BuiltinPluginId) => WorkbenchModuleStatus;
  readonly openPanel: (panelId: WorkbenchPanelId) => Promise<WorkbenchActionResult>;
  readonly insertToComposer: (request: InsertToComposerRequest) => Promise<WorkbenchActionResult>;
  readonly runInTerminal: (
    pluginId: string,
    request: RunInWorkbenchTerminalRequest,
    signal?: AbortSignal,
  ) => Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>>;
}

export function sanitizeWorkbenchTerminalCommand(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_TERMINAL_COMMAND_LENGTH) return null;
  // Disallow raw NUL or multi-line control injection.
  if (/[\0\r\n]/.test(trimmed)) return null;
  return trimmed;
}

class WorkbenchPluginBridgeRegistry {
  private provider: WorkbenchPluginBridgeProvider | null = null;

  register(provider: WorkbenchPluginBridgeProvider): () => void {
    this.provider = provider;
    return () => {
      if (this.provider === provider) {
        this.provider = null;
      }
    };
  }

  getActiveContext(): { readonly projectId: string | null; readonly sessionId: string | null } {
    return {
      projectId: this.provider?.getActiveProjectId() ?? null,
      sessionId: this.provider?.getActiveSessionId() ?? null,
    };
  }

  getModuleStatus(moduleId: BuiltinPluginId): WorkbenchModuleStatus {
    return (
      this.provider?.getModuleStatus(moduleId) ?? {
        enabled: false,
        availability: 'unavailable',
      }
    );
  }

  async openPanel(panelId: WorkbenchPanelId): Promise<WorkbenchActionResult> {
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.openPanel(panelId);
  }

  async insertToComposer(request: InsertToComposerRequest): Promise<WorkbenchActionResult> {
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.insertToComposer(request);
  }

  async runInTerminal(
    pluginId: string,
    request: RunInWorkbenchTerminalRequest,
    signal?: AbortSignal,
  ): Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>> {
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.runInTerminal(pluginId, request, signal);
  }
}

export const workbenchPluginBridge = new WorkbenchPluginBridgeRegistry();
